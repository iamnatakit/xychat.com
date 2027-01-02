const {test}=require('node:test');
const assert=require('node:assert/strict');
if(!process.env.DATABASE_URL||!new URL(process.env.DATABASE_URL).pathname.endsWith('_test'))throw new Error('Dedicated *_test MySQL database required');
process.env.NODE_ENV='test';process.env.MAIL_MODE='mock';process.env.MFA_ENCRYPTION_KEY='ab'.repeat(32);
require('reflect-metadata');
const {NestFactory}=require('@nestjs/core');
const request=require('supertest');
const {AppModule}=require('../dist/module');
const {configure}=require('../dist/main');
const {Database}=require('../dist/db');
const {totp,decryptSecret,POLICY_VERSION,rateLimit}=require('../dist/hardening');

test('MySQL end-to-end: hardened identities, sessions, invitations, isolation, entitlement and rate limit',async()=>{
 const app=await NestFactory.create(AppModule,{logger:false});configure(app);await app.init();
 const server=app.getHttpServer(),db=app.get(Database),origin=process.env.WEB_ORIGIN||'http://localhost:3000';
 const a=request.agent(server),b=request.agent(server),c=request.agent(server);
 const post=(agent,path,data)=>agent.post('/api/v1/'+path).set('Origin',origin).send(data);
 const unique=Date.now()+'-'+Math.random().toString(36).slice(2);
 const emails=['a-'+unique+'@example.test','b-'+unique+'@example.test','c-'+unique+'@example.test'];
 const password='testing-password-123';const recovery=[];
 const get=(agent,path)=>agent.get('/api/v1/'+path);
 try{
  // Explicitly require a dedicated test database.
  assert.equal(process.env.NODE_ENV,'test');
  await request(server).get('/api/v1/health/ready').expect(200);
  await get(a,'dashboard/overview').expect(401);
  await a.post('/api/v1/auth/register').send({}).expect(403);
  for(const [i,agent] of [a,b,c].entries()){
   const r=await post(agent,'auth/register',{email:emails[i],password,tenantName:'Tenant '+i,plan:'starter',cycle:'monthly'}).expect(201);
   assert.match(r.headers['set-cookie'][0],/HttpOnly/);assert.match(r.headers['set-cookie'][0],/SameSite=Lax/);
   await get(agent,'dashboard/overview').expect(403);
   const email=(await post(agent,'security/email/request',{}).expect(201)).body.testToken;
   if(i===0)await post(b,'security/email/confirm',{token:email}).expect(401);
   await post(agent,'security/email/confirm',{token:email}).expect(201);
   await post(agent,'security/email/confirm',{token:email}).expect(400);
   await get(agent,'dashboard/overview').expect(403);
   await post(agent,'security/consent',{purpose:'privacy_notice',granted:true,version:POLICY_VERSION}).expect(201);
   await get(agent,'dashboard/overview').expect(403); // privileged MFA mandatory
   await post(agent,'security/mfa/setup',{password}).expect(201);
   const u=await db.user.findUnique({where:{email:emails[i]},include:{mfa:true}});
   const code=totp(decryptSecret(u.mfa.secretCipher),Math.floor(Date.now()/30000));
   const mfa=await post(agent,'security/mfa/confirm',{code}).expect(201);
   recovery[i]=mfa.body.recoveryCodes;assert.equal(recovery[i].length,8);
   await post(agent,'security/mfa/confirm',{code}).expect(400);
   await get(agent,'dashboard/overview').expect(200);
  }
  const am=(await get(a,'auth/me')).body,bm=(await get(b,'auth/me')).body;
  assert.notEqual(am.tenantId,bm.tenantId);
  assert.equal((await get(a,'dashboard/overview')).body.tenant.name,'Tenant 0');
  assert.equal((await get(b,'dashboard/overview')).body.tenant.name,'Tenant 1');
  await post(a,'auth/switch',{tenantId:bm.tenantId}).expect(403);
  await post(a,'teams',{email:emails[1],role:'VIEWER'}).expect(403);
  await post(a,'security/invitations',{email:emails[1],role:'VIEWER',tenantId:bm.tenantId}).expect(400);
  const inv=(await post(a,'security/invitations',{email:emails[1],role:'VIEWER'}).expect(201)).body.testToken;
  await post(c,'security/invitations/accept',{token:inv}).expect(400);
  await post(b,'security/invitations/accept',{token:inv}).expect(201);
  await post(b,'security/invitations/accept',{token:inv}).expect(400);
  assert.equal((await get(a,'teams').expect(200)).body.length,2);
  assert.equal((await get(b,'teams').expect(200)).body.length,1);
  await get(b,'auth/me').expect(200);
  await post(b,'auth/switch',{tenantId:am.tenantId}).expect(201);
  assert.equal((await get(b,'auth/me')).body.role,'VIEWER');
  await get(b,'audit-logs').expect(403);await get(b,'teams').expect(403);
  await post(b,'security/invitations',{email:emails[0],role:'ADMIN'}).expect(403);
  const inv2=(await post(a,'security/invitations',{email:emails[2],role:'MEMBER'}).expect(201)).body.testToken;
  await post(c,'security/invitations/accept',{token:inv2}).expect(201);
  await post(a,'security/invitations',{email:'extra-'+unique+'@example.test',role:'MEMBER'}).expect(403);
  await db.subscription.update({where:{tenantId:am.tenantId},data:{trialEndsAt:new Date(0)}});
  assert.equal((await get(a,'security/entitlements').expect(200)).body.active,false);
  await post(a,'security/invitations',{email:'expired-'+unique+'@example.test',role:'MEMBER'}).expect(403);
  const audit=(await get(a,'audit-logs').expect(200)).body;assert.ok(audit.some(x=>x.action==='team.accept'));assert.ok(audit.every(x=>x.tenantId===am.tenantId));
  await post(a,'security/consent',{purpose:'marketing',granted:true,version:POLICY_VERSION}).expect(201);
  await post(a,'security/consent',{purpose:'marketing',granted:false,version:POLICY_VERSION}).expect(201);
  assert.equal((await get(a,'security/status').expect(200)).body.marketingConsent,false);
  const second=request.agent(server);
  await post(second,'auth/login',{email:emails[0],password}).expect(401);
  await post(second,'auth/login',{email:emails[0],password,mfaCode:recovery[0][0]}).expect(201);
  await post(request.agent(server),'auth/login',{email:emails[0],password,mfaCode:recovery[0][0]}).expect(401);
  await post(a,'security/sessions/revoke-others',{}).expect(201);await get(second,'auth/me').expect(401);
  const reset=(await post(request(server),'security/password/request',{email:emails[0]}).expect(201)).body.testToken;
  const resets=await Promise.all([post(request(server),'security/password/reset',{token:reset,password:'new-password-12345'}),post(request(server),'security/password/reset',{token:reset,password:'new-password-12345'})]);
  assert.deepEqual(resets.map(r=>r.status).sort(),[201,400]);
  await get(a,'auth/me').expect(401);
  await post(a,'auth/login',{email:emails[0],password,mfaCode:recovery[0][1]}).expect(401);
  await post(a,'auth/login',{email:emails[0],password:'new-password-12345',mfaCode:recovery[0][1]}).expect(201);
  await post(a,'auth/logout',{}).expect(201);await get(a,'auth/me').expect(401);
  // idle timeout
  const u=await db.user.findUnique({where:{email:emails[1]}});
  await db.session.updateMany({where:{userId:u.id},data:{lastSeenAt:new Date(0)}});
  await get(b,'auth/me').expect(401);
  const scope='test-'+unique,subject='same';
  const decisions=await Promise.all(Array.from({length:8},()=>db.$transaction(tx=>rateLimit(tx,scope,subject,3,600))));
  assert.equal(decisions.filter(Boolean).length,3);
 }finally{
  const users=await db.user.findMany({where:{email:{in:emails}},select:{id:true}});
  const ids=users.map(x=>x.id);
  const memberships=await db.membership.findMany({where:{userId:{in:ids},role:'OWNER'},select:{tenantId:true}});
  const tenantIds=memberships.map(x=>x.tenantId);
  await db.auditLog.deleteMany({where:{tenantId:{in:tenantIds}}});
  await db.session.deleteMany({where:{userId:{in:ids}}});
  await db.tenant.deleteMany({where:{id:{in:tenantIds}}});
  await db.user.deleteMany({where:{id:{in:ids}}});
  await app.close();
 }
});
