import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Database } from './db';
import { allowed, hashToken } from './core';
import type { Role } from '@prisma/client';
export type Context={userId:string;tenantId:string;role:Role;sessionId:string};
export type AuthRequest=Request & {identity:Context;requestId:string};
export const cookieName='xychat_session';
export function readToken(req:Request){const match=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='));const value=match?.slice(cookieName.length+1);return value&&/^[a-f0-9]{64}$/.test(value)?value:null}
export function cookie(res:Response,token:string,expires:Date){res.cookie(cookieName,token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires})}
export function clearCookie(res:Response){res.clearCookie(cookieName,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/'})}
export const RequirePermission=(permission:string)=>SetMetadata('permission',permission);
@Injectable()
export class SessionGuard implements CanActivate{
 constructor(private db:Database,private reflector:Reflector){}
 async canActivate(ctx:ExecutionContext){
 const req=ctx.switchToHttp().getRequest<AuthRequest>(),token=readToken(req);
 if(!token)throw new UnauthorizedException();
 const session=await this.db.session.findUnique({where:{tokenHash:hashToken(token)},include:{membership:true}});
 if(!session||session.expiresAt<=new Date())throw new UnauthorizedException();
 req.identity={tenantId:session.tenantId,userId:session.userId,role:session.membership.role,sessionId:session.id};
 const p=this.reflector.get<string>('permission',ctx.getHandler());if(p&&!allowed(req.identity.role,p))throw new ForbiddenException();
 return true;
 }
}
