import 'dotenv/config';
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { Request,Response,NextFunction } from 'express';
import { AppModule } from './module';
import type { AuthRequest } from './security';
export function configure(app:INestApplication){
 const webOrigin=process.env.WEB_ORIGIN||'http://localhost:3000';
 app.use(helmet());app.use((req:Request,res:Response,next:NextFunction)=>{
 (req as AuthRequest).requestId=randomUUID();res.setHeader('X-Request-ID',(req as AuthRequest).requestId);res.setHeader('Cache-Control','no-store');
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==webOrigin)return res.status(403).json({message:'Invalid origin'});
 next();
 });
 app.setGlobalPrefix('api/v1');app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));app.enableShutdownHooks();
}
async function bootstrap(){if(process.env.NODE_ENV==='production'&&(!process.env.WEB_ORIGIN?.startsWith('https://')))throw Error('HTTPS WEB_ORIGIN required');const app=await NestFactory.create(AppModule);configure(app);await app.listen(Number(process.env.PORT||4000),process.env.BIND_HOST||'127.0.0.1')}
if(require.main===module)void bootstrap();
