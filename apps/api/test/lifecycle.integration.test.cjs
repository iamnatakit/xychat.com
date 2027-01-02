const {test}=require('node:test');
const assert=require('node:assert/strict');
if(!process.env.DATABASE_URL||!new URL(process.env.DATABASE_URL).pathname.endsWith('_test'))throw new Error('Dedicated *_test MySQL database required');
process.env.NODE_ENV='test';process.env.MAIL_MODE='mock';process.env.MFA_ENCRYPTION_KEY='ab'.repeat(32);
// Isolated test requests simulate a trusted proxy using documentation IP ranges only.
process.env.TRUST_PROXY_HOPS='1';
require('reflect-metadata');
const {NestFactory}=require('@nestjs/core'),request=require('supertest');
const {AppModule}=require('../dist/module'),{configure}=require('../dist/main'),{Database}=require('../dist/db');
const {totp,decryptSecret,POLICY_VERSION}=require('../dist/hardening');
test('MySQL tenant and account lifecycle: invite-only onboarding, RBAC, seats, offboarding, pause, owner transfer, reauthentication',async()=>{
 const app=await NestFactory.create(AppModule,{logger:false});configure(app);await app.init();
 const server=app.getHttpServer(),db=app.get(Database),origin=process.env.WEB_ORIGIN||'http://localhost:3000';
 const a=request.agent(server),b=request.agent(server),d=request.agent(server),e=request.agent(server),other=request.agent(server);
 const ips=new Map([[a,'192.0.2.10'],[b,'192.0.2.11'],[d,'192.0.2.12'],[e,'192.0.2.13'],[other,'192.0.2.14']]);
 const post=(agent,path,data)=>agent.post('/api/v1/'+path).set('Origin',origin).set('X-Forwarded-For',ips.get(agent)||'192.0.2.15').send(data);
 const get=(agent,path)=>agent.get('/api/v1/'+path).set('X-Forwarded-For',ips.get(agent)||'192.0.2.15');
 const unique='lifecycle-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 const emails=['a','b','d','e'].map(x=>x+'-'+unique+'@example.test');const password='testing-password-123',changed='changed-password-12345';
 const tenantIds=[],codes=[];
 const join=(agent,token,pwd=password,mfaCode)=>post(agent,'lifecycle/invitations/join',{token,password:pwd,version:POLICY_VERSION,acknowledged:true,...(mfaCode?{mfaCode}:{})});
 const invite=async(agent,email,role)=>(await post(agent,'security/invitations',{email,role}).expect(201)).body.testToken;
 const login=(agent,email,pwd,mfaCode)=>post(agent,'auth/login',{email,password:pwd,...(mfaCode?{mfaCode}:{})});
 const me=async(agent)=>(await get(agent,'auth/me').expect(200)).body;
 const switchTo=(agent,tenantId)=>post(agent,'auth/switch',{tenantId});
 const members=async(agent)=>(await get(agent,'teams').expect(200)).body;
 const byEmail=async(agent,email)=>(await members(agent)).find(m=>m.user.email===email);
 try{
  for(const [i,agent] of [a,b].entries()){
   await post(agent,'auth/register',{email:emails[i],password,tenantName:'Tenant '+unique+' '+i,plan:'starter',cycle:'monthly'}).expect(201);
   const token=(await post(agent,'security/email/request',{}).expect(201)).body.testToken;
   await post(agent,'security/email/confirm',{token}).expect(201);
   await post(agent,'security/consent',{purpose:'privacy_notice',granted:true,version:POLICY_VERSION}).expect(201);
   await post(agent,'security/mfa/setup',{password}).expect(201);
   const u=await db.user.findUnique({where:{email:emails[i]},include:{mfa:true}});
   codes[i]=(await post(agent,'security/mfa/confirm',{code:totp(decryptSecret(u.mfa.secretCipher),Math.floor(Date.now()/30000))}).expect(201)).body.recoveryCodes;
   tenantIds.push((await me(agent)).tenantId);
  }
  const [ta,tb]=tenantIds;
  await post(a,'lifecycle/workspace/name',{name:'Renamed workspace'}).expect(201);
  assert.equal((await get(a,'dashboard/overview')).body.tenant.name,'Renamed workspace');
  assert.equal((await get(b,'dashboard/overview')).body.tenant.name,'Tenant '+unique+' 1');
  const foreign=(await members(b))[0].id;
  await post(a,'lifecycle/members/status',{id:foreign,status:'SUSPENDED'}).expect(400);
  const owner=(await members(a))[0].id;
  await post(a,'lifecycle/members/status',{id:owner,status:'REMOVED'}).expect(403);
  await post(a,'lifecycle/members/leave',{}).expect(403);
  await post(a,'lifecycle/members/role',{id:owner,role:'ADMIN'}).expect(403);
  const bi=await invite(a,emails[1],'ADMIN');
  await post(b,'security/invitations/accept',{token:bi}).expect(201);
  await switchTo(b,ta).expect(201);assert.equal((await me(b)).role,'ADMIN');
  await post(b,'lifecycle/workspace/name',{name:'Unauthorized'}).expect(403);
  const di=await invite(a,emails[2],'VIEWER');
  await join(d,di).expect(201);await join(other,di).expect(400);
  assert.equal((await me(d)).tenantId,ta);
  assert.equal((await me(d)).memberships.length,1);
  assert.equal(await db.tenant.count({where:{id:{in:tenantIds}}}),2);
  const dMember=await byEmail(a,emails[2]),bMember=await byEmail(a,emails[1]);
  await post(d,'lifecycle/members/status',{id:bMember.id,status:'SUSPENDED'}).expect(403);
  await post(a,'lifecycle/members/status',{id:dMember.id,status:'SUSPENDED'}).expect(201);
  await get(d,'auth/me').expect(401);await login(d,emails[2],password).expect(401);
  const ei=await invite(a,emails[3],'VIEWER');await join(e,ei).expect(201);
  const eMember=await byEmail(a,emails[3]);
  await post(a,'lifecycle/members/status',{id:dMember.id,status:'ACTIVE'}).expect(403);
  await post(a,'lifecycle/members/status',{id:eMember.id,status:'REMOVED'}).expect(201);
  await get(e,'auth/me').expect(401);await login(e,emails[3],password).expect(401);
  await post(a,'lifecycle/members/status',{id:eMember.id,status:'ACTIVE'}).expect(403);
  const again=await invite(a,emails[3],'MEMBER');await join(e,again,'wrong-password-123').expect(401);
  await join(e,again).expect(201);assert.equal((await me(e)).role,'MEMBER');
  await post(e,'lifecycle/members/leave',{}).expect(201);await get(e,'auth/me').expect(401);
  await post(a,'lifecycle/members/status',{id:dMember.id,status:'ACTIVE'}).expect(201);
  await login(d,emails[2],password).expect(201);
  await post(a,'lifecycle/members/role',{id:dMember.id,role:'MEMBER'}).expect(201);
  await get(d,'auth/me').expect(401);await login(d,emails[2],password).expect(201);
  assert.equal((await me(d)).role,'MEMBER');
  await post(d,'lifecycle/profile',{displayName:'Test display name'}).expect(201);
  assert.equal((await me(d)).displayName,'Test display name');
  // Pausing the tenant revokes non-owner sessions and retains owner's ability to resume.
  await post(a,'lifecycle/workspace/status',{status:'PAUSED'}).expect(201);
  assert.equal((await get(a,'dashboard/overview')).body.tenant.status,'PAUSED');
  await get(a,'teams').expect(403);await get(d,'auth/me').expect(401);await get(b,'auth/me').expect(401);
  await login(b,emails[1],password,codes[1][0]).expect(201);
  assert.equal((await me(b)).tenantId,tb);await switchTo(b,ta).expect(403);
  await post(a,'lifecycle/workspace/status',{status:'ACTIVE'}).expect(201);
  await switchTo(b,ta).expect(201);
  // Ownership transfer to an MFA-enrolled active administrator only; explicit step-up.
  await post(a,'lifecycle/workspace/transfer',{id:dMember.id,password,mfaCode:codes[0][0]}).expect(403);
  await post(a,'lifecycle/workspace/transfer',{id:bMember.id,password,mfaCode:'00000000000000000000000000000000'}).expect(401);
  const results=await Promise.all([
   post(a,'lifecycle/workspace/transfer',{id:bMember.id,password,mfaCode:codes[0][0]}),
   post(a,'lifecycle/workspace/transfer',{id:bMember.id,password,mfaCode:codes[0][1]})
  ]);
  assert.equal(results.filter(r=>r.status===201).length,1);
  assert.ok(results.every(r=>[201,401,403].includes(r.status)));
  await get(a,'auth/me').expect(401);await get(b,'auth/me').expect(401);
  await login(b,emails[1],password,codes[1][1]).expect(201);
  if((await me(b)).tenantId!==ta)await switchTo(b,ta).expect(201);
  assert.equal((await me(b)).role,'OWNER');
  assert.equal(await db.membership.count({where:{tenantId:ta,status:'ACTIVE',role:'OWNER'}}),1);
  assert.equal((await byEmail(b,emails[0])).role,'ADMIN');
  await login(a,emails[0],password,codes[0][2]).expect(201);
  await post(a,'lifecycle/members/status',{id:dMember.id,status:'SUSPENDED'}).expect(403);
  // MFA recovery regeneration consumes a fresh factor and invalidates old codes.
  const rotated=(await post(b,'lifecycle/mfa/recovery-rotate',{password,mfaCode:codes[1][2]}).expect(201)).body.recoveryCodes;
  assert.equal(rotated.length,8);
  await login(other,emails[1],password,codes[1][3]).expect(401);
  await login(other,emails[1],password,rotated[0]).expect(201);
  await post(b,'lifecycle/password/change',{password,newPassword:changed,mfaCode:rotated[1]}).expect(201);
  await get(other,'auth/me').expect(401);await get(b,'auth/me').expect(200);
  await login(other,emails[1],password,rotated[2]).expect(401);
  await login(other,emails[1],changed,rotated[2]).expect(201);
  await post(b,'lifecycle/mfa/device/start',{password:changed,mfaCode:rotated[3]}).expect(201);
  const before=await db.user.findUnique({where:{email:emails[1]},include:{mfa:true}});
  assert.notEqual(before.mfa.secretCipher,before.mfa.pendingCipher);
  const newCode=totp(decryptSecret(before.mfa.pendingCipher),Math.floor(Date.now()/30000));
  await post(other,'lifecycle/mfa/device/confirm',{code:newCode}).expect(400);
  const replacement=(await post(b,'lifecycle/mfa/device/confirm',{code:newCode}).expect(201)).body.recoveryCodes;
  assert.equal(replacement.length,8);await get(other,'auth/me').expect(401);
  await login(other,emails[1],changed,rotated[4]).expect(401);
  await login(other,emails[1],changed,replacement[0]).expect(201);
  const logs=(await get(b,'audit-logs').expect(200)).body;
  assert.ok(logs.some(x=>x.action==='tenant.owner.transfer'));assert.ok(logs.every(x=>x.tenantId===ta));
 }finally{
  const users=await db.user.findMany({where:{email:{in:emails}},select:{id:true}});
  const ids=users.map(x=>x.id);
  const owned=await db.membership.findMany({where:{userId:{in:ids},role:'OWNER'},select:{tenantId:true}});
  const tids=[...new Set([...tenantIds,...owned.map(x=>x.tenantId)])];
  await db.auditLog.deleteMany({where:{tenantId:{in:tids}}});
  await db.session.deleteMany({where:{userId:{in:ids}}});
  await db.tenant.deleteMany({where:{id:{in:tids}}});
  await db.user.deleteMany({where:{id:{in:ids}}});
  await app.close();
 }
});
