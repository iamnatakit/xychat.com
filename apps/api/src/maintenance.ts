// Explicit scheduled CLI; dry-run by default. Point only at the intended database.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { SESSION_IDLE_MS } from './hardening';
const db=new PrismaClient();
async function main(){
 const days=Number(process.env.AUDIT_RETENTION_DAYS);
 if(!Number.isInteger(days)||days<90||days>3650)throw new Error('Explicit approved AUDIT_RETENTION_DAYS (90–3650) required');
 const now=new Date(),cutoff=new Date(now.getTime()-days*86400000),idle=new Date(now.getTime()-SESSION_IDLE_MS);
 const auditWhere={createdAt:{lt:cutoff}};
 const sessionWhere={OR:[{expiresAt:{lte:now}},{lastSeenAt:{lte:idle}}]};
 const challengeWhere={expiresAt:{lte:now}};
 const invitationWhere={expiresAt:{lte:now}};
 const rateWhere={expiresAt:{lte:now}};
 const pendingMfaWhere={enabledAt:null,createdAt:{lt:new Date(now.getTime()-10*60000)}};
 const pendingDeviceWhere={pendingExpiresAt:{lte:now}};
 const checkoutWhere={status:'PENDING' as const,expiresAt:{lte:now}};
 const counts={expiredCheckouts:await db.billingOrder.count({where:checkoutWhere}),pendingDevice:await db.mfaCredential.count({where:pendingDeviceWhere}),audit:await db.auditLog.count({where:auditWhere}),sessions:await db.session.count({where:sessionWhere}),challenges:await db.accountChallenge.count({where:challengeWhere}),invitations:await db.tenantInvitation.count({where:invitationWhere}),rate:await db.rateLimitBucket.count({where:rateWhere}),pendingMfa:await db.mfaCredential.count({where:pendingMfaWhere})};
 if(process.argv.includes('--apply')){
  const deleted=await db.$transaction([db.billingOrder.updateMany({where:checkoutWhere,data:{status:'EXPIRED'}}),db.auditLog.deleteMany({where:auditWhere}),db.session.deleteMany({where:sessionWhere}),db.accountChallenge.deleteMany({where:challengeWhere}),db.tenantInvitation.deleteMany({where:invitationWhere}),db.rateLimitBucket.deleteMany({where:rateWhere}),db.mfaCredential.deleteMany({where:pendingMfaWhere}),db.mfaCredential.updateMany({where:pendingDeviceWhere,data:{pendingCipher:null,pendingSessionId:null,pendingExpiresAt:null}})]);console.log(JSON.stringify({mode:'apply',cutoff,deleted:deleted.map(r=>r.count)}));
 }else console.log(JSON.stringify({mode:'dry-run',cutoff,counts}));
}
main().catch(()=>{console.error('Maintenance failed: check configuration and database');process.exitCode=1}).finally(()=>db.$disconnect());
