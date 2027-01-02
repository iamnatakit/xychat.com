import { Body, Controller, Post, Req, Res, UseGuards, BadRequestException, ForbiddenException, UnauthorizedException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { Database } from './db';
import { AuthRequest, AllowPending, AllowPaused, SessionGuard, RequirePermission, cookie, clearCookie } from './security';
import { WorkspaceNameDto, WorkspaceStatusDto, MemberRoleDto, MemberStatusDto, ProfileDto, TransferDto, PasswordChangeDto, StepUpDto, JoinDto, MfaCodeDto } from './dto';
import { audit, issue } from './session-service';
import { freshActor, stepUp, memberTransition, targetMember, admitMember } from './lifecycle';
import { lockTenant, lockUser, enforceRate, hashRecovery, POLICY_VERSION, enforceTeamEntitlement, encryptSecret, decryptSecret, base32, matchingStep } from './hardening';
import { hashPassword, hashToken, verifyPassword } from './core';

const transactionOptions={isolationLevel:'ReadCommitted' as const};
@Controller('lifecycle')
export class LifecycleController{
 constructor(private db:Database){}
 @Post('workspace/name') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async name(@Req() req:AuthRequest,@Body() b:WorkspaceNameDto){
  const name=b.name.trim();if(name.length<2)throw new BadRequestException('Invalid workspace name');
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true);
   await tx.tenant.update({where:{id:s.tenantId},data:{name}});await audit(tx,s.tenantId,s.userId,'tenant.rename',req.requestId,s.tenantId);return {ok:true};
  },transactionOptions);
 }
 @Post('workspace/status') @AllowPaused() @RequirePermission('team:write') @UseGuards(SessionGuard)
 async status(@Req() req:AuthRequest,@Body() b:WorkspaceStatusDto){
  await enforceRate(this.db,'workspace-status',req.identity.userId,8,900);
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true,true);
   if(s.membership.tenant.status===b.status)return {ok:true};
   await tx.tenant.update({where:{id:s.tenantId},data:{status:b.status}});
   if(b.status==='PAUSED'){
    await tx.session.deleteMany({where:{tenantId:s.tenantId,id:{not:s.id}}});
    await tx.tenantInvitation.updateMany({where:{tenantId:s.tenantId,acceptedAt:null,revokedAt:null},data:{revokedAt:new Date()}});
   }
   await audit(tx,s.tenantId,s.userId,b.status==='PAUSED'?'tenant.pause':'tenant.resume',req.requestId,s.tenantId);
   return {ok:true};
  },transactionOptions);
 }
 @Post('members/role') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async role(@Req() req:AuthRequest,@Body() b:MemberRoleDto){
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),target=await targetMember(tx,s.tenantId,b.id);
   if(target.role==='OWNER'||target.status!=='ACTIVE')throw new ForbiddenException('Active non-owner member required');
   if(target.role===b.role)return {ok:true};
   await tx.membership.update({where:{id:target.id},data:{role:b.role}});
   await tx.session.deleteMany({where:{tenantId:s.tenantId,userId:target.userId}});
   await audit(tx,s.tenantId,s.userId,'team.role.'+b.role.toLowerCase(),req.requestId,target.id);return {ok:true};
  },transactionOptions);
 }
 @Post('members/status') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async memberStatus(@Req() req:AuthRequest,@Body() b:MemberStatusDto){
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),target=await targetMember(tx,s.tenantId,b.id);
   if(!memberTransition(target.status,b.status,target.role))throw new ForbiddenException('Invalid membership transition');
   if(b.status==='ACTIVE'){
    await enforceTeamEntitlement(tx,s.tenantId);
   }
   await tx.membership.update({where:{id:target.id},data:{status:b.status}});
   await tx.session.deleteMany({where:{tenantId:s.tenantId,userId:target.userId}});
   await audit(tx,s.tenantId,s.userId,'team.status.'+b.status.toLowerCase(),req.requestId,target.id);return {ok:true};
  },transactionOptions);
 }
 @Post('members/leave') @UseGuards(SessionGuard)
 async leave(@Req() req:AuthRequest,@Res({passthrough:true}) res:Response){
  await this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req);
   if(s.membership.role==='OWNER')throw new ForbiddenException('Transfer ownership before leaving');
   await tx.membership.update({where:{id:s.membership.id},data:{status:'REMOVED'}});
   await tx.session.deleteMany({where:{tenantId:s.tenantId,userId:s.userId}});
   await audit(tx,s.tenantId,s.userId,'team.leave',req.requestId,s.membership.id);
  },transactionOptions);clearCookie(res);return {ok:true};
 }
 @Post('workspace/transfer') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async transfer(@Req() req:AuthRequest,@Body() b:TransferDto,@Res({passthrough:true}) res:Response){
  await enforceRate(this.db,'transfer-owner',req.identity.userId,5,3600);
  await this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),target=await targetMember(tx,s.tenantId,b.id);
   if(target.role!=='ADMIN'||target.status!=='ACTIVE'||!target.user.emailVerifiedAt||!target.user.mfa?.enabledAt)throw new ForbiddenException('Target must be active, verified MFA-enabled admin');
   if(await tx.membership.count({where:{tenantId:s.tenantId,role:'OWNER',status:'ACTIVE'}})!==1)throw new ConflictException('Ownership invariant requires review');
   await stepUp(tx,s.user,b.password,b.mfaCode,true);
   await tx.membership.update({where:{id:target.id},data:{role:'OWNER'}});
   await tx.membership.update({where:{id:s.membership.id},data:{role:'ADMIN'}});
   await tx.tenantInvitation.updateMany({where:{tenantId:s.tenantId,inviterId:s.userId,acceptedAt:null,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.session.deleteMany({where:{tenantId:s.tenantId,userId:{in:[s.userId,target.userId]}}});
   await audit(tx,s.tenantId,s.userId,'tenant.owner.transfer',req.requestId,target.id);
  },transactionOptions);clearCookie(res);return {ok:true};
 }
 @Post('profile') @AllowPending() @UseGuards(SessionGuard)
 async profile(@Req() req:AuthRequest,@Body() b:ProfileDto){
  const displayName=b.displayName.trim();if(!displayName)throw new BadRequestException('Invalid display name');
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,false,true);
   await tx.user.update({where:{id:s.userId},data:{displayName}});await audit(tx,s.tenantId,s.userId,'profile.update',req.requestId);return {ok:true};
  },transactionOptions);
 }
 @Post('password/change') @AllowPending() @UseGuards(SessionGuard)
 async changePassword(@Req() req:AuthRequest,@Body() b:PasswordChangeDto,@Res({passthrough:true}) res:Response){
  await enforceRate(this.db,'password-change',req.identity.userId,6,900);
  if(b.password===b.newPassword)throw new BadRequestException('Choose a different password');
  const passwordHash=await hashPassword(b.newPassword);
  const result=await this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,false,true);
   if(!s.user.emailVerifiedAt)throw new ForbiddenException('Email verification required');
   await stepUp(tx,s.user,b.password,b.mfaCode);
   await tx.user.update({where:{id:s.userId},data:{passwordHash}});
   await tx.accountChallenge.updateMany({where:{userId:s.userId,purpose:'RESET_PASSWORD',consumedAt:null},data:{consumedAt:new Date()}});
   await tx.session.deleteMany({where:{userId:s.userId}});
   await audit(tx,s.tenantId,s.userId,'security.password.change',req.requestId);
   return issue(tx,s.tenantId,s.userId,s.expiresAt,s.user.mfa?.enabledAt?new Date():null);
  },transactionOptions);cookie(res,result.token,result.expires);return {ok:true};
 }
 @Post('mfa/recovery-rotate') @AllowPending() @UseGuards(SessionGuard)
 async rotateRecovery(@Req() req:AuthRequest,@Body() b:StepUpDto){
  await enforceRate(this.db,'recovery-rotate',req.identity.userId,5,3600);
  const codes=Array.from({length:8},()=>randomBytes(16).toString('hex'));
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,false,true);
   if(!s.user.emailVerifiedAt||!s.user.mfa?.enabledAt)throw new ForbiddenException('Enabled MFA required');
   await stepUp(tx,s.user,b.password,b.mfaCode,true);
   await tx.mfaRecoveryCode.deleteMany({where:{userId:s.userId}});
   await tx.mfaRecoveryCode.createMany({data:codes.map(code=>({userId:s.userId,codeHash:hashRecovery(s.userId,code)}))});
   await tx.session.deleteMany({where:{userId:s.userId,id:{not:s.id}}});
   await audit(tx,s.tenantId,s.userId,'security.mfa.recovery.rotate',req.requestId);
   return {ok:true,recoveryCodes:codes};
  },transactionOptions);
 }
 @Post('mfa/device/start') @AllowPending() @UseGuards(SessionGuard)
 async startDevice(@Req() req:AuthRequest,@Body() b:StepUpDto){
  await enforceRate(this.db,'mfa-device-start',req.identity.userId,5,3600);
  const secret=randomBytes(20);
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,false,true);
   if(!s.user.emailVerifiedAt||!s.user.mfa?.enabledAt)throw new ForbiddenException('Enabled MFA required');
   await stepUp(tx,s.user,b.password,b.mfaCode,true);
   await tx.mfaCredential.update({where:{userId:s.userId},data:{pendingCipher:encryptSecret(secret),pendingExpiresAt:new Date(Date.now()+10*60000),pendingSessionId:s.id}});
   await audit(tx,s.tenantId,s.userId,'security.mfa.device.start',req.requestId);
   const encoded=base32(secret);
   return {secret:encoded,uri:'otpauth://totp/XYCHAT.APP:'+encodeURIComponent(s.user.email)+'?secret='+encoded+'&issuer=XYCHAT.APP&algorithm=SHA1&digits=6&period=30'};
  },transactionOptions);
 }
 @Post('mfa/device/confirm') @AllowPending() @UseGuards(SessionGuard)
 async confirmDevice(@Req() req:AuthRequest,@Body() b:MfaCodeDto,@Res({passthrough:true}) res:Response){
  await enforceRate(this.db,'mfa-device-confirm',req.identity.userId,10,900);
  const codes=Array.from({length:8},()=>randomBytes(16).toString('hex'));
  const result=await this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,false,true),mfa=s.user.mfa;
   if(!mfa?.enabledAt||!mfa.pendingCipher||!mfa.pendingExpiresAt||mfa.pendingExpiresAt<=new Date()||mfa.pendingSessionId!==s.id)throw new BadRequestException('No valid pending device replacement');
   const step=matchingStep(decryptSecret(mfa.pendingCipher),b.code);
   if(step===null)throw new BadRequestException('Invalid new authenticator code');
   await tx.mfaCredential.update({where:{userId:s.userId},data:{secretCipher:mfa.pendingCipher,enabledAt:new Date(),lastStep:step,pendingCipher:null,pendingExpiresAt:null,pendingSessionId:null}});
   await tx.mfaRecoveryCode.deleteMany({where:{userId:s.userId}});
   await tx.mfaRecoveryCode.createMany({data:codes.map(code=>({userId:s.userId,codeHash:hashRecovery(s.userId,code)}))});
   await tx.session.deleteMany({where:{userId:s.userId}});
   await audit(tx,s.tenantId,s.userId,'security.mfa.device.replace',req.requestId);
   return issue(tx,s.tenantId,s.userId,s.expiresAt,new Date());
  },transactionOptions);
  cookie(res,result.token,result.expires);return {ok:true,recoveryCodes:codes};
 }
 // Invite-only onboarding for new or existing accounts, including offboarded users without any session.
 @Post('invitations/join')
 async join(@Req() req:AuthRequest,@Body() b:JoinDto,@Res({passthrough:true}) res:Response){
  if(b.version!==POLICY_VERSION||!b.acknowledged)throw new BadRequestException('Current privacy notice required');
  await enforceRate(this.db,'join-token',hashToken(b.token),10,3600);
  const result=await this.db.$transaction(async tx=>{
   const inv=await tx.tenantInvitation.findUnique({where:{tokenHash:hashToken(b.token)}});
   if(!inv||inv.revokedAt||inv.acceptedAt||inv.expiresAt<=new Date()||inv.role==='OWNER')throw new BadRequestException('Invalid or expired invitation');
   let user=await tx.user.findUnique({where:{email:inv.email},include:{mfa:true}});
   let mfaVerifiedAt:Date|null=null;
   if(user){
    await lockUser(tx,user.id);
    user=await tx.user.findUniqueOrThrow({where:{id:user.id},include:{mfa:true}});
    await stepUp(tx,user,b.password,b.mfaCode);
    if(user.mfa?.enabledAt)mfaVerifiedAt=new Date();
   }
   await lockTenant(tx,inv.tenantId);
   const owner=await tx.membership.findUnique({where:{tenantId_userId:{tenantId:inv.tenantId,userId:inv.inviterId}}});
   if(owner?.role!=='OWNER'||owner.status!=='ACTIVE')throw new ForbiddenException('Invitation no longer authorized');
   const consumed=await tx.tenantInvitation.updateMany({where:{id:inv.id,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}},data:{acceptedAt:new Date()}});
   if(consumed.count!==1)throw new BadRequestException('Invalid or expired invitation');
   const account=user??await tx.user.create({data:{email:inv.email,passwordHash:await hashPassword(b.password),emailVerifiedAt:new Date()},include:{mfa:true}});
   if(!account.emailVerifiedAt)await tx.user.update({where:{id:account.id},data:{emailVerifiedAt:new Date()}});
   await admitMember(tx,inv.tenantId,account.id,inv.role);
   await tx.consentRecord.create({data:{userId:account.id,purpose:'privacy_notice',policyVersion:b.version,granted:true}});
   await audit(tx,inv.tenantId,account.id,'team.join',req.requestId,inv.id);
   return issue(tx,inv.tenantId,account.id,undefined,mfaVerifiedAt);
  },transactionOptions).catch(e=>{if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Invitation or account unavailable; retry with existing account credentials');throw e});
  cookie(res,result.token,result.expires);return {ok:true};
 }
}
