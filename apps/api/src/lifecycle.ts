import { BadRequestException, ForbiddenException, UnauthorizedException, ConflictException } from '@nestjs/common';
import { Prisma, Role, MembershipStatus } from '@prisma/client';
import { AuthRequest } from './security';
import { lockUser, lockTenant, SESSION_IDLE_MS, verifyMfa, enforceTeamEntitlement } from './hardening';
import { verifyPassword } from './core';

export function memberTransition(current:MembershipStatus,next:MembershipStatus,role:Role){
 if(role==='OWNER'||current==='REMOVED'||current===next)return false;
 return current==='ACTIVE'&&(next==='SUSPENDED'||next==='REMOVED')||current==='SUSPENDED'&&(next==='ACTIVE'||next==='REMOVED');
}
export async function freshActor(tx:Prisma.TransactionClient,req:AuthRequest,owner=false,allowPaused=false){
 const {userId,tenantId,sessionId}=req.identity;
 await lockUser(tx,userId);await lockTenant(tx,tenantId);
 const now=new Date();
 const session=await tx.session.findUnique({where:{id:sessionId},include:{membership:{include:{tenant:true}},user:{include:{mfa:true}}}});
 if(!session||session.userId!==userId||session.tenantId!==tenantId||session.membership.status!=='ACTIVE'||session.expiresAt<=now||session.lastSeenAt.getTime()+SESSION_IDLE_MS<=now.getTime()||session.user.mfa?.enabledAt&&!session.mfaVerifiedAt)throw new UnauthorizedException();
 if(owner&&(session.membership.role!=='OWNER'||!session.user.emailVerifiedAt||!session.user.mfa?.enabledAt||!session.mfaVerifiedAt))throw new ForbiddenException('Owner authorization required');
 if(session.membership.tenant.status==='PAUSED'&&(!allowPaused||session.membership.role!=='OWNER'))throw new ForbiddenException('Workspace paused');
 return session;
}
export async function stepUp(tx:Prisma.TransactionClient,user:{id:string;passwordHash:string;mfa:{enabledAt:Date|null}|null},password:string,code?:string,requireMfa=false){
 if(!await verifyPassword(password,user.passwordHash))throw new UnauthorizedException('Invalid credentials');
 if(requireMfa||user.mfa?.enabledAt){if(!code||!await verifyMfa(tx,user.id,code))throw new UnauthorizedException('Fresh MFA code required');}
}
export async function targetMember(tx:Prisma.TransactionClient,tenantId:string,id:string){
 const target=await tx.membership.findFirst({where:{id,tenantId},include:{user:{include:{mfa:true}}}});
 if(!target)throw new BadRequestException('Member unavailable');
 return target;
}
// Caller holds tenant row lock and, for existing accounts, recipient user row lock.
export async function admitMember(tx:Prisma.TransactionClient,tenantId:string,userId:string,role:Role){
 if(role==='OWNER')throw new ForbiddenException('Owner role requires transfer');
 await enforceTeamEntitlement(tx,tenantId);
 const member=await tx.membership.findUnique({where:{tenantId_userId:{tenantId,userId}}});
 if(member&&member.status!=='REMOVED')throw new ConflictException('Membership already exists');
 return member
  ?tx.membership.update({where:{id:member.id},data:{status:'ACTIVE',role,joinedAt:new Date()}})
  :tx.membership.create({data:{tenantId,userId,role}});
}
