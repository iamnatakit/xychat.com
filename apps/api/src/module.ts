import { Module, Controller, Get, Post, Body, Req, Res, UseGuards, ConflictException, UnauthorizedException, ForbiddenException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { Database } from './db';
import { plans,modules,quote,hashPassword,verifyPassword,newToken,hashToken,trialStatus } from './core';
import { LoginDto, RegisterDto, QuoteDto, SwitchDto, MemberDto } from './dto';
import { AuthRequest, AllowPending, SessionGuard, RequirePermission, cookie, clearCookie } from './security';
import { SecurityController } from './security-controller';
import { enforceRate, lockUser, verifyMfa, SESSION_MAX_MS } from './hardening';
import { issue, audit, sessionExpiry } from './session-service';
// Constant-cost dummy hash for unknown account; no account lookup details in response.
const dummy='00000000000000000000000000000000:'+ '0'.repeat(128);
@Controller()
class PublicController{
 constructor(private db:Database){}
 @Get('health/live') live(){return {status:'ok'}}
 @Get('health/ready') async ready(){try{await this.db.$queryRaw`SELECT 1`;return {status:'ready'}}catch{throw new ServiceUnavailableException()}}
 @Get('health') health(){return this.live()}
 @Get('plans') list(){return plans}
 @Get('modules') moduleList(){return modules}
 @Post('billing/quote') quote(@Body() b:QuoteDto){return quote(b.plan,b.cycle)}
}
@Controller('auth')
class AuthController{
 constructor(private db:Database){}
 @Post('register') @Throttle({default:{limit:5,ttl:60000}})
 async register(@Body() b:RegisterDto,@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 const email=b.email.trim().toLowerCase(),name=b.tenantName.trim();if(name.length<2)throw new BadRequestException('Invalid workspace name');
 await enforceRate(this.db,'register-email',email,5,3600);
 const passwordHash=await hashPassword(b.password);
 try{
 const result=await this.db.$transaction(async tx=>{
 const user=await tx.user.create({data:{email,passwordHash}}),tenant=await tx.tenant.create({data:{name}});
 await tx.membership.create({data:{tenantId:tenant.id,userId:user.id,role:'OWNER'}});
 await tx.subscription.create({data:{tenantId:tenant.id,planCode:b.plan,cycle:b.cycle,trialEndsAt:new Date(Date.now()+30*86400000)}});
 await audit(tx,tenant.id,user.id,'tenant.register',req.requestId,tenant.id);return issue(tx,tenant.id,user.id)});
 cookie(res,result.token,result.expires);return {ok:true};
 }catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Unable to register this account');throw e}
 }
 @Post('login') @Throttle({default:{limit:10,ttl:60000}})
 async login(@Body() b:LoginDto,@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 await enforceRate(this.db,'login-email',b.email.trim().toLowerCase(),15,900);
 const user=await this.db.user.findUnique({where:{email:b.email.trim().toLowerCase()},include:{memberships:{orderBy:{id:'asc'},take:1}}});
 const valid=await verifyPassword(b.password,user?.passwordHash??dummy);
 if(!user||!valid||!user.memberships[0])throw new UnauthorizedException('Invalid credentials');
 const tenant=user.memberships[0].tenantId;
 const result=await this.db.$transaction(async tx=>{
 await lockUser(tx,user.id);
 const fresh=await tx.user.findUnique({where:{id:user.id},include:{mfa:true}});
 if(!fresh||fresh.passwordHash!==user.passwordHash)throw new UnauthorizedException('Invalid credentials');
 let mfaVerifiedAt:Date|null=null;
 if(fresh.mfa?.enabledAt){
  if(!b.mfaCode||!await verifyMfa(tx,user.id,b.mfaCode))throw new UnauthorizedException('MFA code required or invalid');
  mfaVerifiedAt=new Date();
 }
 await audit(tx,tenant,user.id,'auth.login',req.requestId);return issue(tx,tenant,user.id,sessionExpiry(),mfaVerifiedAt)
 });
 cookie(res,result.token,result.expires);return {ok:true};
 }
 @Get('me') @AllowPending() @UseGuards(SessionGuard) async me(@Req() req:AuthRequest){
 const {userId,tenantId,role}=req.identity;
 const user=await this.db.user.findUniqueOrThrow({where:{id:userId},select:{email:true,memberships:{select:{role:true,tenant:{select:{id:true,name:true}}}}}});
 return {email:user.email,tenantId,role,memberships:user.memberships};
 }
 @Post('switch') @UseGuards(SessionGuard) async switch(@Body() b:SwitchDto,@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 const {userId,sessionId,expiresAt,mfaVerifiedAt}=req.identity;
 const result=await this.db.$transaction(async tx=>{
 await lockUser(tx,userId);
 if(!await tx.membership.findUnique({where:{tenantId_userId:{tenantId:b.tenantId,userId}}}))throw new ForbiddenException();
 if((await tx.session.deleteMany({where:{id:sessionId,expiresAt:{gt:new Date()}}})).count!==1)throw new UnauthorizedException();await audit(tx,b.tenantId,userId,'auth.switch',req.requestId);return issue(tx,b.tenantId,userId,expiresAt,mfaVerifiedAt);
 });cookie(res,result.token,result.expires);return {ok:true}
 }
 @Post('logout') @AllowPending() @UseGuards(SessionGuard) async logout(@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 const {sessionId,tenantId,userId}=req.identity;
 await this.db.$transaction(async tx=>{await tx.session.deleteMany({where:{id:sessionId}});await audit(tx,tenantId,userId,'auth.logout',req.requestId)});
 clearCookie(res);return {ok:true}
 }
}
@Controller() @UseGuards(SessionGuard)
class WorkspaceController{
 constructor(private db:Database){}
 @Get('dashboard/overview') @RequirePermission('dashboard:read') async dashboard(@Req() req:AuthRequest){
 const {tenantId}=req.identity;
 const [tenant,memberCount,subscription]=await Promise.all([this.db.tenant.findUniqueOrThrow({where:{id:tenantId},select:{name:true,createdAt:true}}),this.db.membership.count({where:{tenantId}}),this.db.subscription.findUnique({where:{tenantId}})]);
 return {tenant,memberCount,subscription:subscription?{planCode:subscription.planCode,cycle:subscription.cycle,trialEndsAt:subscription.trialEndsAt,status:trialStatus(subscription.status,subscription.trialEndsAt)}:null};
 }
 @Get('teams') @RequirePermission('team:read') async teams(@Req() req:AuthRequest){return this.db.membership.findMany({where:{tenantId:req.identity.tenantId},select:{id:true,role:true,user:{select:{email:true}}},take:100,orderBy:{id:'asc'}})}
 @Post('teams') @RequirePermission('team:write') add(@Body() _b:MemberDto){throw new ForbiddenException('Use tenant invitation and acceptance flow')}
 @Get('audit-logs') @RequirePermission('audit:read') async logs(@Req() req:AuthRequest){return this.db.auditLog.findMany({where:{tenantId:req.identity.tenantId},take:100,orderBy:{createdAt:'desc'}})}
}
@Module({imports:[ThrottlerModule.forRoot([{ttl:60000,limit:120}])],controllers:[PublicController,AuthController,WorkspaceController,SecurityController],providers:[Database,SessionGuard,{provide:APP_GUARD,useClass:ThrottlerGuard}]})
export class AppModule{}
