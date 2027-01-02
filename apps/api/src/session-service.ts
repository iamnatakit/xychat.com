import { Prisma } from '@prisma/client';
import { newToken, hashToken } from './core';
import { SESSION_MAX_MS } from './hardening';
export const sessionExpiry=()=>new Date(Date.now()+SESSION_MAX_MS);
export async function issue(db:Prisma.TransactionClient,tenantId:string,userId:string,expires=sessionExpiry(),mfaVerifiedAt:Date|null=null){const token=newToken();await db.session.create({data:{tokenHash:hashToken(token),tenantId,userId,expiresAt:expires,mfaVerifiedAt}});return {token,expires}}
export async function audit(db:Prisma.TransactionClient,tenantId:string,actorId:string,action:string,requestId:string,resourceId?:string){await db.auditLog.create({data:{tenantId,actorId,action,requestId,resourceId}})}
