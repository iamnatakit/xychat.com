import 'dotenv/config';
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { Request,Response,NextFunction } from 'express';
import { AppModule } from './module';
import { Database } from './db';
import { enforceRate } from './hardening';
import type { AuthRequest } from './security';
export function configure(app:INestApplication){
 const webOrigin=process.env.WEB_ORIGIN||'http://localhost:3000';
 app.use(helmet());
 // Do not trust arbitrary forwarded headers. Set only a validated proxy hop count.
 const hops=process.env.TRUST_PROXY_HOPS;
 if(hops!==undefined){if(!/^[1-3]$/.test(hops))throw Error('Invalid TRUST_PROXY_HOPS');app.getHttpAdapter().getInstance().set('trust proxy',Number(hops));}
app.use((req:Request,res:Response,next:NextFunction)=>{
 (req as AuthRequest).requestId=randomUUID();res.setHeader('X-Request-ID',(req as AuthRequest).requestId);res.setHeader('Cache-Control','no-store');
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==webOrigin)return res.status(403).json({message:'Invalid origin'});
 next();
 });
 app.use(async (req:Request,res:Response,next:NextFunction)=>{
  if(req.method==='POST'&&/^\/api\/v1\/(auth|security|lifecycle|billing)(\/|$)/.test(req.path)){
   try{await enforceRate(app.get(Database),'sensitive-ip',req.ip||'unknown',80,60)}catch(e){return res.status(e instanceof Error&&'getStatus' in e&&typeof e.getStatus==='function'?e.getStatus():503).json({message:'Request limited or security service unavailable'})}
  }
  next();
 });
 app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.enableShutdownHooks();
}
async function bootstrap(){if(process.env.NODE_ENV==='production'&&process.env.BILLING_SANDBOX_ENABLED==='true')throw Error('Sandbox billing cannot be enabled in production');if(process.env.NODE_ENV==='production'&&(!process.env.WEB_ORIGIN?.startsWith('https://')))throw Error('HTTPS WEB_ORIGIN required');if(process.env.NODE_ENV==='production'&&(!/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY||'')||!process.env.SECURITY_MAIL_URL?.startsWith('https://')||!process.env.SECURITY_MAIL_KEY||process.env.MAIL_MODE==='mock'||process.env.SECURITY_POLICY_APPROVED!=='true'||!process.env.SECURITY_POLICY_VERSION||process.env.SECURITY_POLICY_VERSION.includes('draft')||!process.env.SECURITY_POLICY_NOTICE))throw Error('Security configuration and approved policy required');const app=await NestFactory.create(AppModule);configure(app);await app.listen(Number(process.env.PORT||4000),process.env.BIND_HOST||'127.0.0.1')}
if(require.main===module)void bootstrap();
