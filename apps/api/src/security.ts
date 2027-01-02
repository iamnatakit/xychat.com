import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Database } from './db';
import { allowed, hashToken } from './core';
import { POLICY_VERSION, SESSION_IDLE_MS } from './hardening';
import type { Role } from '@prisma/client';
export type Context={userId:string;tenantId:string;role:Role;sessionId:string;expiresAt:Date;mfaVerifiedAt:Date|null};
export type AuthRequest=Request & {identity:Context;requestId:string};
export const cookieName='xychat_session';
export function readToken(req:Request){const match=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='));const value=match?.slice(cookieName.length+1);return value&&/^[a-f0-9]{64}$/.test(value)?value:null}
export function cookie(res:Response,token:string,expires:Date){res.cookie(cookieName,token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires})}
export function clearCookie(res:Response){res.clearCookie(cookieName,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/'})}
export const AllowPending=()=>SetMetadata('allowPending',true);
export const AllowPaused=()=>SetMetadata('allowPaused',true);
export const RequirePermission=(permission:string)=>SetMetadata('permission',permission);
@Injectable()
export class SessionGuard implements CanActivate{
 constructor(private db:Database,private reflector:Reflector){}
 async canActivate(ctx:ExecutionContext){
 const req=ctx.switchToHttp().getRequest<AuthRequest>(),token=readToken(req);
 if(!token)throw new UnauthorizedException();
 const session=await this.db.session.findUnique({where:{tokenHash:hashToken(token)},include:{membership:{include:{tenant:true}},user:{include:{mfa:true}}}});
 const now=new Date(),idle=new Date(now.getTime()-SESSION_IDLE_MS);
 if(!session||session.membership.status!=='ACTIVE'||session.expiresAt<=now||session.lastSeenAt<=idle)throw new UnauthorizedException();
 const pending=this.reflector.get<boolean>('allowPending',ctx.getHandler());
 if(session.membership.tenant.status==='PAUSED'&&(session.membership.role!=='OWNER'||!pending&&!this.reflector.get<boolean>('allowPaused',ctx.getHandler())))throw new ForbiddenException('Workspace paused');
 if(session.user.mfa?.enabledAt&&!session.mfaVerifiedAt)throw new UnauthorizedException('MFA required');
 const touched=await this.db.session.updateMany({where:{id:session.id,expiresAt:{gt:now},lastSeenAt:{gt:idle}},data:{lastSeenAt:now}});
 if(touched.count!==1)throw new UnauthorizedException();
 if(!pending){
  if(!session.user.emailVerifiedAt)throw new ForbiddenException('Email verification required');
  const accepted=await this.db.consentRecord.findFirst({where:{userId:session.userId,purpose:'privacy_notice',policyVersion:POLICY_VERSION},orderBy:[{createdAt:'desc'},{id:'desc'}]});
  if(!accepted?.granted)throw new ForbiddenException('Privacy notice acknowledgement required');
  if(['OWNER','ADMIN'].includes(session.membership.role)&&(!session.user.mfa?.enabledAt||!session.mfaVerifiedAt))throw new ForbiddenException('Privileged MFA enrollment required');
 }
 req.identity={tenantId:session.tenantId,userId:session.userId,role:session.membership.role,sessionId:session.id,expiresAt:session.expiresAt,mfaVerifiedAt:session.mfaVerifiedAt};
 const p=this.reflector.getAllAndOverride<string>('permission',[ctx.getHandler(),ctx.getClass()]);if(p&&!allowed(req.identity.role,p))throw new ForbiddenException();
 return true;
 }
}
