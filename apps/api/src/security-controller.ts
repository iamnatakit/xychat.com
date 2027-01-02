import { Body, Controller, Get, Post, Req, Res, UseGuards, BadRequestException, ForbiddenException, UnauthorizedException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { Database } from './db';
import { AuthRequest, AllowPending, SessionGuard, RequirePermission, cookie } from './security';
import { freshActor, admitMember } from './lifecycle';
import { audit, issue } from './session-service';
import { TokenDto, EmailDto, ResetDto, MfaCodeDto, MfaSetupDto, ConsentDto, MemberDto, IdDto } from './dto';
import { hashToken, newToken, hashPassword, verifyPassword } from './core';
import { POLICY_VERSION, POLICY_NOTICE, normalizeEmail, enforceRate, createChallenge, consumeChallenge, sendSecurityMail, testToken, lockUser, lockTenant, encryptSecret, decryptSecret, base32, matchingStep, hashRecovery, enforceTeamEntitlement, subscriptionAllowed, memberLimits } from './hardening';

@Controller('security')
export class SecurityController {
 constructor(private db:Database){}
 @Get('policy') policy(){return {version:POLICY_VERSION,notice:POLICY_NOTICE,draft:POLICY_VERSION.includes('draft')}}
 @Get('status') @AllowPending() @UseGuards(SessionGuard)
 async status(@Req() req:AuthRequest){
  const {userId,role,sessionId}=req.identity;
  const user=await this.db.user.findUniqueOrThrow({where:{id:userId},include:{mfa:true}});
  const consent=await Promise.all(['privacy_notice','marketing'].map(purpose=>this.db.consentRecord.findFirst({where:{userId,purpose,policyVersion:POLICY_VERSION},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{granted:true}})));
  const sessions=await this.db.session.findMany({where:{userId,expiresAt:{gt:new Date()}},select:{id:true,createdAt:true,lastSeenAt:true,expiresAt:true},orderBy:{createdAt:'desc'},take:100});
  return {email:user.email,displayName:user.displayName,emailVerified:!!user.emailVerifiedAt,mfaEnabled:!!user.mfa?.enabledAt,mfaRequired:['OWNER','ADMIN'].includes(role),noticeAccepted:!!consent[0]?.granted,marketingConsent:!!consent[1]?.granted,policyVersion:POLICY_VERSION,sessions:sessions.map(s=>({...s,current:s.id===sessionId}))};
 }
 @Post('email/request') @AllowPending() @UseGuards(SessionGuard)
 async requestEmail(@Req() req:AuthRequest){
  const {userId}=req.identity;await enforceRate(this.db,'verify-user',userId,5,3600);
  const user=await this.db.user.findUniqueOrThrow({where:{id:userId}});
  if(user.emailVerifiedAt)return {ok:true};
  const token=await this.db.$transaction(async tx=>{await lockUser(tx,userId);return createChallenge(tx,userId,'VERIFY_EMAIL',30)});
  await sendSecurityMail(user.email,'verify',token);return {ok:true,...testToken(token)};
 }
 @Post('email/confirm') @AllowPending() @UseGuards(SessionGuard)
 async confirmEmail(@Req() req:AuthRequest,@Body() b:TokenDto){
  await this.db.$transaction(async tx=>{
   const userId=await consumeChallenge(tx,b.token,'VERIFY_EMAIL');if(!userId||userId!==req.identity.userId)throw new BadRequestException('Invalid or expired token');
   await tx.user.update({where:{id:userId},data:{emailVerifiedAt:new Date()}});
   await audit(tx,req.identity.tenantId,userId,'security.email.verify',req.requestId);
  });return {ok:true};
 }
 @Post('password/request')
 async requestPassword(@Body() b:EmailDto){
  const email=normalizeEmail(b.email);await enforceRate(this.db,'reset-email',email,5,3600);
  const user=await this.db.user.findUnique({where:{email}});
  if(user?.emailVerifiedAt){
   const token=await this.db.$transaction(async tx=>{await lockUser(tx,user.id);return createChallenge(tx,user.id,'RESET_PASSWORD',20)});
   try{await sendSecurityMail(email,'reset',token);return {ok:true,...testToken(token)}}catch{ /* generic response; monitor transport separately */ }
  }
  return {ok:true};
 }
 @Post('password/reset')
 async resetPassword(@Req() req:AuthRequest,@Body() b:ResetDto){
  const passwordHash=await hashPassword(b.password);
  await this.db.$transaction(async tx=>{
   const userId=await consumeChallenge(tx,b.token,'RESET_PASSWORD');if(!userId)throw new BadRequestException('Invalid or expired token');
   await tx.user.update({where:{id:userId},data:{passwordHash}});
   await tx.session.deleteMany({where:{userId}});
   const memberships=await tx.membership.findMany({where:{userId},select:{tenantId:true}});
   for(const m of memberships)await audit(tx,m.tenantId,userId,'security.password.reset',req.requestId);
  });return {ok:true};
 }
 @Post('mfa/setup') @AllowPending() @UseGuards(SessionGuard)
 async setup(@Req() req:AuthRequest,@Body() b:MfaSetupDto){
  const {userId}=req.identity;await enforceRate(this.db,'mfa-setup',userId,5,3600);
  const secret=randomBytes(20);
  const email=await this.db.$transaction(async tx=>{
   await lockUser(tx,userId);const u=await tx.user.findUniqueOrThrow({where:{id:userId},include:{mfa:true}});
   if(!u.emailVerifiedAt||!await verifyPassword(b.password,u.passwordHash))throw new ForbiddenException('Verified email and current password required');
   if(u.mfa?.enabledAt)throw new ConflictException('MFA already enabled');
   const secretCipher=encryptSecret(secret);
   await tx.mfaCredential.upsert({where:{userId},create:{userId,secretCipher},update:{secretCipher,lastStep:-1,createdAt:new Date()}});
   return u.email;
  });
  const encoded=base32(secret);
  return {secret:encoded,uri:'otpauth://totp/XYCHAT.APP:'+encodeURIComponent(email)+'?secret='+encoded+'&issuer=XYCHAT.APP&algorithm=SHA1&digits=6&period=30'};
 }
 @Post('mfa/confirm') @AllowPending() @UseGuards(SessionGuard)
 async confirmMfa(@Req() req:AuthRequest,@Body() b:MfaCodeDto,@Res({passthrough:true}) res:Response){
  const {userId,tenantId,expiresAt}=req.identity;await enforceRate(this.db,'mfa-confirm',userId,10,900);
  const recoveryCodes=Array.from({length:8},()=>randomBytes(16).toString('hex'));
  const result=await this.db.$transaction(async tx=>{
   await lockUser(tx,userId);if(!await tx.session.findUnique({where:{id:req.identity.sessionId}}))throw new UnauthorizedException();const credential=await tx.mfaCredential.findUnique({where:{userId}});
   if(!credential||credential.enabledAt||credential.createdAt.getTime()+10*60000<=Date.now())throw new BadRequestException('No pending MFA setup');
   const step=matchingStep(decryptSecret(credential.secretCipher),b.code);if(step===null)throw new BadRequestException('Invalid MFA code');
   await tx.mfaCredential.update({where:{userId},data:{enabledAt:new Date(),lastStep:step}});
   await tx.mfaRecoveryCode.deleteMany({where:{userId}});
   await tx.mfaRecoveryCode.createMany({data:recoveryCodes.map(code=>({userId,codeHash:hashRecovery(userId,code)}))});
   await tx.session.deleteMany({where:{userId}});await audit(tx,tenantId,userId,'security.mfa.enable',req.requestId);
   return issue(tx,tenantId,userId,expiresAt,new Date());
  });cookie(res,result.token,result.expires);return {ok:true,recoveryCodes};
 }
 @Post('consent') @AllowPending() @UseGuards(SessionGuard)
 async consent(@Req() req:AuthRequest,@Body() b:ConsentDto){
  if(b.version!==POLICY_VERSION||b.purpose==='privacy_notice'&&!b.granted)throw new BadRequestException('Invalid policy acknowledgement');
  await this.db.$transaction(async tx=>{
   await lockUser(tx,req.identity.userId);
   const user=await tx.user.findUniqueOrThrow({where:{id:req.identity.userId}});
   if(!user.emailVerifiedAt)throw new ForbiddenException('Email verification required');
   await tx.consentRecord.create({data:{userId:user.id,policyVersion:b.version,purpose:b.purpose,granted:b.granted}});
   await audit(tx,req.identity.tenantId,user.id,'security.consent.'+b.purpose,req.requestId);
  });return {ok:true};
 }
 @Post('sessions/revoke-others') @AllowPending() @UseGuards(SessionGuard)
 async revokeOthers(@Req() req:AuthRequest){
  const {userId,tenantId,sessionId}=req.identity;
  await this.db.$transaction(async tx=>{await lockUser(tx,userId);await tx.session.deleteMany({where:{userId,id:{not:sessionId}}});await audit(tx,tenantId,userId,'security.sessions.revoke',req.requestId)});
  return {ok:true};
 }
 @Post('sessions/revoke') @AllowPending() @UseGuards(SessionGuard)
 async revoke(@Req() req:AuthRequest,@Body() b:IdDto){
  const {userId,tenantId,sessionId}=req.identity;
  if(b.id===sessionId)throw new BadRequestException('Use logout for current session');
  await this.db.$transaction(async tx=>{await lockUser(tx,userId);
   const deleted=await tx.session.deleteMany({where:{id:b.id,userId}});
   if(deleted.count!==1)throw new BadRequestException('Session unavailable');
   await audit(tx,tenantId,userId,'security.session.revoke',req.requestId);
  });return {ok:true};
 }
 @Get('invitations') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async invitations(@Req() req:AuthRequest){
  return this.db.tenantInvitation.findMany({where:{tenantId:req.identity.tenantId},select:{id:true,email:true,role:true,expiresAt:true,acceptedAt:true,revokedAt:true},orderBy:{createdAt:'desc'},take:100});
 }
 @Post('invitations') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async invite(@Req() req:AuthRequest,@Body() b:MemberDto){
  const {tenantId,userId}=req.identity,email=normalizeEmail(b.email);await enforceRate(this.db,'invite-tenant',tenantId,20,3600);
  const token=newToken();
  await this.db.$transaction(async tx=>{
   await freshActor(tx,req,true);await enforceTeamEntitlement(tx,tenantId);
   if(await tx.membership.findFirst({where:{tenantId,status:{not:'REMOVED'},user:{email}}}))throw new ConflictException('Already a member');
   await tx.tenantInvitation.updateMany({where:{tenantId,email,acceptedAt:null,revokedAt:null},data:{revokedAt:new Date()}});
   const inv=await tx.tenantInvitation.create({data:{tenantId,email,inviterId:userId,role:b.role,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+48*3600000)}});
   await audit(tx,tenantId,userId,'team.invite',req.requestId,inv.id);
  },{isolationLevel:'ReadCommitted'});
  await sendSecurityMail(email,'invite',token);return {ok:true,...testToken(token)};
 }
 @Post('invitations/revoke') @RequirePermission('team:write') @UseGuards(SessionGuard)
 async revokeInvitation(@Req() req:AuthRequest,@Body() b:IdDto){
  const {tenantId,userId}=req.identity;
  await this.db.$transaction(async tx=>{await freshActor(tx,req,true);
   const changed=await tx.tenantInvitation.updateMany({where:{id:b.id,tenantId,acceptedAt:null,revokedAt:null},data:{revokedAt:new Date()}});
   if(changed.count!==1)throw new BadRequestException('Invitation unavailable');
   await audit(tx,tenantId,userId,'team.invitation.revoke',req.requestId,b.id);
  },{isolationLevel:'ReadCommitted'});return {ok:true};
 }
 @Post('invitations/accept') @AllowPending() @UseGuards(SessionGuard)
 async accept(@Req() req:AuthRequest,@Body() b:TokenDto){
  const {userId}=req.identity;const id=await this.db.$transaction(async tx=>{
   await lockUser(tx,userId);
   const activeSession=await tx.session.findUnique({where:{id:req.identity.sessionId},include:{membership:true}});
   if(!activeSession||activeSession.membership.status!=='ACTIVE'||activeSession.expiresAt<=new Date())throw new UnauthorizedException();
   const user=await tx.user.findUniqueOrThrow({where:{id:userId}});
   if(!user.emailVerifiedAt)throw new ForbiddenException('Email verification required');
   const consent=await tx.consentRecord.findFirst({where:{userId,purpose:'privacy_notice',policyVersion:POLICY_VERSION},orderBy:[{createdAt:'desc'},{id:'desc'}]});
   if(!consent?.granted)throw new ForbiddenException('Privacy notice acknowledgement required');
   const invitation=await tx.tenantInvitation.findUnique({where:{tokenHash:hashToken(b.token)}});
   if(!invitation||invitation.email!==user.email||invitation.role==='OWNER')throw new BadRequestException('Invalid invitation');
   await lockTenant(tx,invitation.tenantId);await enforceTeamEntitlement(tx,invitation.tenantId);
   const owner=await tx.membership.findUnique({where:{tenantId_userId:{tenantId:invitation.tenantId,userId:invitation.inviterId}}});
   if(owner?.role!=='OWNER'||owner.status!=='ACTIVE')throw new ForbiddenException('Invitation no longer authorized');
   const accepted=await tx.tenantInvitation.updateMany({where:{id:invitation.id,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}},data:{acceptedAt:new Date()}});
   if(accepted.count!==1)throw new BadRequestException('Invalid or expired invitation');
   await admitMember(tx,invitation.tenantId,userId,invitation.role);
   await audit(tx,invitation.tenantId,userId,'team.accept',req.requestId,invitation.id);return invitation.tenantId;
  },{isolationLevel:'ReadCommitted'});return {ok:true,tenantId:id};
 }
 @Get('entitlements') @UseGuards(SessionGuard)
 async entitlements(@Req() req:AuthRequest){
  const sub=await this.db.subscription.findUnique({where:{tenantId:req.identity.tenantId}});
  return {active:subscriptionAllowed(sub),memberLimit:sub?memberLimits[sub.planCode]??0:0,memberCount:await this.db.membership.count({where:{tenantId:req.identity.tenantId,status:'ACTIVE'}})};
 }
}
