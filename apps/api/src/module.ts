import { Module, Controller, Get, Post, Body, Req, Res, UseGuards, ConflictException, UnauthorizedException, ForbiddenException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { Database } from './db';
import { plans,modules,quote,hashPassword,verifyPassword,newToken,hashToken,trialStatus } from './core';
import { LoginDto, RegisterDto, QuoteDto, SwitchDto, MemberDto } from './dto';
import { AuthRequest, SessionGuard, RequirePermission, cookie, clearCookie } from './security';
const sessionExpiry=()=>new Date(Date.now()+8*3600000);
async function issue(db:Prisma.TransactionClient,tenantId:string,userId:string){const token=newToken(),expires=sessionExpiry();await db.session.create({data:{tokenHash:hashToken(token),tenantId,userId,expiresAt:expires}});return {token,expires}}
async function audit(db:Prisma.TransactionClient,tenantId:string,actorId:string,action:string,requestId:string,resourceId?:string){await db.auditLog.create({data:{tenantId,actorId,action,requestId,resourceId}})}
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
 const user=await this.db.user.findUnique({where:{email:b.email.trim().toLowerCase()},include:{memberships:{orderBy:{id:'asc'},take:1}}});
 const valid=await verifyPassword(b.password,user?.passwordHash??dummy);
 if(!user||!valid||!user.memberships[0])throw new UnauthorizedException('Invalid credentials');
 const tenant=user.memberships[0].tenantId;
 const result=await this.db.$transaction(async tx=>{await audit(tx,tenant,user.id,'auth.login',req.requestId);return issue(tx,tenant,user.id)});
 cookie(res,result.token,result.expires);return {ok:true};
 }
 @Get('me') @UseGuards(SessionGuard) async me(@Req() req:AuthRequest){
 const {userId,tenantId,role}=req.identity;
 const user=await this.db.user.findUniqueOrThrow({where:{id:userId},select:{email:true,memberships:{select:{role:true,tenant:{select:{id:true,name:true}}}}}});
 return {email:user.email,tenantId,role,memberships:user.memberships};
 }
 @Post('switch') @UseGuards(SessionGuard) async switch(@Body() b:SwitchDto,@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 const {userId,sessionId}=req.identity;
 const result=await this.db.$transaction(async tx=>{
 if(!await tx.membership.findUnique({where:{tenantId_userId:{tenantId:b.tenantId,userId}}}))throw new ForbiddenException();
 await tx.session.delete({where:{id:sessionId}});await audit(tx,b.tenantId,userId,'auth.switch',req.requestId);return issue(tx,b.tenantId,userId);
 });cookie(res,result.token,result.expires);return {ok:true}
 }
 @Post('logout') @UseGuards(SessionGuard) async logout(@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
 const {sessionId,tenantId,userId}=req.identity;
 await this.db.$transaction(async tx=>{await tx.session.delete({where:{id:sessionId}});await audit(tx,tenantId,userId,'auth.logout',req.requestId)});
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
 @Post('teams') @RequirePermission('team:write') async add(@Req() req:AuthRequest,@Body() b:MemberDto){
 const {tenantId,userId}=req.identity;
 const user=await this.db.user.findUnique({where:{email:b.email.trim().toLowerCase()},select:{id:true}});if(!user)throw new BadRequestException('Account unavailable');
 try{return await this.db.$transaction(async tx=>{const member=await tx.membership.create({data:{tenantId,userId:user.id,role:b.role}});await audit(tx,tenantId,userId,'team.add',req.requestId,member.id);return {id:member.id,role:member.role}})}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Already a member');throw e}
 }
 @Get('audit-logs') @RequirePermission('audit:read') async logs(@Req() req:AuthRequest){return this.db.auditLog.findMany({where:{tenantId:req.identity.tenantId},take:100,orderBy:{createdAt:'desc'}})}
}
@Module({imports:[ThrottlerModule.forRoot([{ttl:60000,limit:120}])],controllers:[PublicController,AuthController,WorkspaceController],providers:[Database,SessionGuard,{provide:APP_GUARD,useClass:ThrottlerGuard}]})
export class AppModule{}
