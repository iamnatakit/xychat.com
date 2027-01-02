import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hashToken, newToken } from './core';
import { sandboxEnabled } from './billing-policy';

export const POLICY_VERSION=process.env.SECURITY_POLICY_VERSION||'2027-01-draft-v1';
export const POLICY_NOTICE=process.env.SECURITY_POLICY_NOTICE||'XYCHAT.APP stores account, workspace, session and security audit data to provide and protect the service. Optional marketing consent is separate and may be withdrawn. Draft notice: controller contact, retention, legal basis, rights and transfer details must be approved before public release.';
export const SESSION_IDLE_MS=30*60*1000;
export const SESSION_MAX_MS=8*60*60*1000;
export const normalizeEmail=(email:string)=>email.trim().toLowerCase();
export const hashRecovery=(userId:string,code:string)=>hashToken('recovery:'+userId+':'+code.toLowerCase());

function encryptionKey(){
 const key=process.env.MFA_ENCRYPTION_KEY||'';
 if(!/^[a-f0-9]{64}$/i.test(key))throw new ServiceUnavailableException('MFA encryption not configured');
 return Buffer.from(key,'hex');
}
export function encryptSecret(secret:Buffer){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
 return [iv.toString('hex'),cipher.update(secret).toString('hex'),cipher.final().toString('hex'),cipher.getAuthTag().toString('hex')].join(':');
}
export function decryptSecret(value:string){
 const [iv,data,final,tag]=value.split(':');
 const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'hex'));
 cipher.setAuthTag(Buffer.from(tag,'hex'));
 return Buffer.concat([cipher.update(Buffer.from(data+final,'hex')),cipher.final()]);
}
export function base32(buf:Buffer){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,acc=0,out='';
 for(const b of buf){acc=(acc<<8)|b;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(acc>>bits)&31]}}
 if(bits)out+=alphabet[(acc<<(5-bits))&31];return out;
}
export function totp(secret:Buffer,step:number){
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const h=createHmac('sha1',secret).update(counter).digest(),offset=h[h.length-1]&15;
 return String((h.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export function matchingStep(secret:Buffer,code:string,now=Date.now(),lastStep=-1){
 if(!/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000);
 for(const i of [step,step-1,step+1])if(i>=0&&i>lastStep&&timingSafeEqual(Buffer.from(totp(secret,i)),Buffer.from(code)))return i;
 return null;
}
export async function verifyMfa(tx:Prisma.TransactionClient,userId:string,code:string){
 const credential=await tx.mfaCredential.findUnique({where:{userId}});
 if(!credential?.enabledAt)return false;
 if(/^[a-f0-9]{32}$/i.test(code)){
  return (await tx.mfaRecoveryCode.updateMany({where:{userId,codeHash:hashRecovery(userId,code),usedAt:null},data:{usedAt:new Date()}})).count===1;
 }
 const step=matchingStep(decryptSecret(credential.secretCipher),code,Date.now(),credential.lastStep);
 if(step===null)return false;
 return (await tx.mfaCredential.updateMany({where:{userId,lastStep:{lt:step},enabledAt:{not:null}},data:{lastStep:step}})).count===1;
}
// Serialize identity and tenant lifecycle mutations (MySQL row locks).
export async function lockUser(tx:Prisma.TransactionClient,id:string){await tx.$queryRaw`SELECT id FROM User WHERE id=${id} FOR UPDATE`}
export async function lockTenant(tx:Prisma.TransactionClient,id:string){await tx.$queryRaw`SELECT id FROM Tenant WHERE id=${id} FOR UPDATE`}
export const memberLimits:Readonly<Record<string,number>>={starter:3,growth:10,business:30,enterprise:100};
export function subscriptionAllowed(s:{status:string;planCode:string;trialEndsAt:Date;paidThrough:Date|null;paymentMode?:string|null;cycle?:string}|null,now=new Date()){
 return !!s&&!(s.paymentMode==='sandbox'&&!sandboxEnabled())&&(!s.cycle||['monthly','annual'].includes(s.cycle))&&Object.prototype.hasOwnProperty.call(memberLimits,s.planCode)&&((s.status==='trialing'&&s.trialEndsAt>now)||(s.status==='active'&&s.paidThrough!==null&&s.paidThrough>now));
}
export async function enforceTeamEntitlement(tx:Prisma.TransactionClient,tenantId:string){
 if((await tx.tenant.findUnique({where:{id:tenantId},select:{status:true}}))?.status!=='ACTIVE')throw new ForbiddenException('Workspace paused');
 const sub=await tx.subscription.findUnique({where:{tenantId}});
 if(!sub||!subscriptionAllowed(sub))throw new ForbiddenException('Subscription inactive');
 const count=await tx.membership.count({where:{tenantId,status:'ACTIVE'}});
 if(count>=memberLimits[sub.planCode])throw new ForbiddenException('Plan member limit reached');
}
// Atomic per-bucket increment; count read within same transaction.
export async function rateLimit(tx:Prisma.TransactionClient,scope:string,subject:string,max:number,seconds:number,now=Date.now()){
 const window=Math.floor(now/(seconds*1000)),key=hashToken(scope+':'+subject+':'+window),expires=new Date((window+1)*seconds*1000);
 await tx.$executeRaw`INSERT INTO RateLimitBucket (\`key\`, count, expiresAt) VALUES (${key},1,${expires}) ON DUPLICATE KEY UPDATE count=count+1`;
 const bucket=await tx.rateLimitBucket.findUniqueOrThrow({where:{key}});
 return bucket.count<=max;
}
export async function enforceRate(db:{ $transaction: <T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>)=>Promise<T> },scope:string,subject:string,max:number,seconds:number){
 if(!await db.$transaction(tx=>rateLimit(tx,scope,subject,max,seconds)))throw new HttpException('Too many requests',429);
}
export async function sendSecurityMail(email:string,kind:'verify'|'reset'|'invite',token:string){
 // Test-only mock handoff. Never expose token to public production responses.
 if(process.env.NODE_ENV==='test'&&process.env.MAIL_MODE==='mock')return;
 const endpoint=process.env.SECURITY_MAIL_URL, apiKey=process.env.SECURITY_MAIL_KEY;
 if(!endpoint||!apiKey||!endpoint.startsWith('https://'))throw new ServiceUnavailableException('Security mail not configured');
 const origin=process.env.WEB_ORIGIN||'http://localhost:3000';
 const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Authorization':'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({to:email,kind,link:origin+'/security?kind='+kind+'#token='+token})});
 if(!response.ok)throw new ServiceUnavailableException('Security mail unavailable');
}
export function testToken(token:string){return process.env.NODE_ENV==='test'&&process.env.MAIL_MODE==='mock'?{testToken:token}:{}}
export async function createChallenge(tx:Prisma.TransactionClient,userId:string,purpose:'VERIFY_EMAIL'|'RESET_PASSWORD',minutes:number){
 const token=newToken(),now=new Date();
 await tx.accountChallenge.create({data:{userId,purpose,tokenHash:hashToken(token),expiresAt:new Date(now.getTime()+minutes*60000)}});
 return token;
}
export async function consumeChallenge(tx:Prisma.TransactionClient,token:string,purpose:'VERIFY_EMAIL'|'RESET_PASSWORD'){
 const candidate=await tx.accountChallenge.findUnique({where:{tokenHash:hashToken(token)}});
 if(!candidate||candidate.purpose!==purpose)return null;
 await lockUser(tx,candidate.userId);
 const now=new Date(),updated=await tx.accountChallenge.updateMany({where:{id:candidate.id,purpose,consumedAt:null,expiresAt:{gt:now}},data:{consumedAt:now}});
 if(updated.count!==1)return null;
 await tx.accountChallenge.updateMany({where:{userId:candidate.userId,purpose,consumedAt:null},data:{consumedAt:now}});
 return candidate.userId;
}
