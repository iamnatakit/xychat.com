import { randomBytes, scrypt as rawScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(rawScrypt);
export const plans=[{code:'starter',name:'Starter',monthly:490},{code:'growth',name:'Growth',monthly:990},{code:'business',name:'Business',monthly:2490},{code:'enterprise',name:'Enterprise',monthly:7990}] as const;
export const modules=['Dashboard','AI Agent','Omnichannel Inbox','CRM','Lead Management','Knowledge Base (RAG)','Products','E-Commerce','Orders','Payments','Appointments','Marketing Automation','Campaigns','Broadcast','AI Content Studio','Website & Landing Page','Workflow Builder','Analytics & Reports','Integrations','Organization & Teams','RBAC & Audit','Subscription & Billing','System Settings','Platform Administration'];
export function quote(code:string,cycle:string){
 const plan=plans.find(p=>p.code===code); if(!plan||!['monthly','annual'].includes(cycle)) throw Error('Invalid plan or cycle');
 const annual=cycle==='annual', subtotal=plan.monthly*100*(annual?12:1), discount=Math.round(subtotal*(annual?30:20)/100), beforeVat=subtotal-discount, vat=Math.round(beforeVat*7/100);
 return {currency:'THB',plan:code,cycle,subtotal:subtotal/100,discountRate:annual?30:20,discount:discount/100,beforeVat:beforeVat/100,vat:vat/100,total:(beforeVat+vat)/100,notice:'First paid term only; quote, not a charge'};
}
export async function hashPassword(password:string){const salt=randomBytes(16).toString('hex');return salt+':'+(await scrypt(password,salt,64) as Buffer).toString('hex')}
export async function verifyPassword(password:string,hash:string){const [salt,key]=hash.split(':');if(!salt||!/^[a-f0-9]{128}$/.test(key||''))return false;return timingSafeEqual(Buffer.from(key,'hex'),await scrypt(password,salt,64) as Buffer)}
export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');
export const newToken=()=>randomBytes(32).toString('hex');
export type CoreRole='OWNER'|'ADMIN'|'MEMBER'|'VIEWER';
export const permissions={OWNER:['dashboard:read','team:read','team:write','audit:read','billing:manage'],ADMIN:['dashboard:read','team:read','audit:read'],MEMBER:['dashboard:read','team:read'],VIEWER:['dashboard:read']} as const;
export function allowed(role:CoreRole,permission:string){return (permissions[role] as readonly string[]).includes(permission)}
export function trialStatus(status:string,ends:Date,now=new Date()){return status==='trialing'&&ends<=now?'expired':status}
