const {test}=require('node:test');
const assert=require('node:assert/strict');
require('reflect-metadata');
const {NestFactory}=require('@nestjs/core');
const request=require('supertest');
const {AppModule}=require('../dist/module');
const {configure}=require('../dist/main');
const {Database}=require('../dist/db');
test('MySQL end-to-end: isolated workspaces, auth, RBAC, audit, CSRF, session revocation',async()=>{
 const app=await NestFactory.create(AppModule,{logger:false});configure(app);await app.init();
 const server=app.getHttpServer(),db=app.get(Database),origin=process.env.WEB_ORIGIN||'http://localhost:3000';
 const a=request.agent(server),b=request.agent(server);
 const post=(agent,path,data)=>agent.post('/api/v1/'+path).set('Origin',origin).send(data);
 const unique=Date.now()+'-'+Math.random().toString(36).slice(2);
 const emails=['a-'+unique+'@example.test','b-'+unique+'@example.test'];
 try{
 await request(server).get('/api/v1/health/ready').expect(200);
 await request(server).get('/api/v1/dashboard/overview').expect(401);
 await request(server).post('/api/v1/auth/register').send({}).expect(403);
 for(const [i,agent] of [a,b].entries()){
 const r=await post(agent,'auth/register',{email:emails[i],password:'testing-password-123',tenantName:'Tenant '+i,plan:'starter',cycle:'monthly'}).expect(201);
 assert.match(r.headers['set-cookie'][0],/HttpOnly/);assert.match(r.headers['set-cookie'][0],/SameSite=Lax/);
 }
 const am=(await a.get('/api/v1/auth/me').expect(200)).body,bm=(await b.get('/api/v1/auth/me').expect(200)).body;
 assert.notEqual(am.tenantId,bm.tenantId);
 assert.equal((await a.get('/api/v1/dashboard/overview').expect(200)).body.tenant.name,'Tenant 0');
 assert.equal((await b.get('/api/v1/dashboard/overview').expect(200)).body.tenant.name,'Tenant 1');
 await post(a,'auth/switch',{tenantId:bm.tenantId}).expect(403);
 await post(a,'teams',{email:emails[1],role:'VIEWER',tenantId:bm.tenantId}).expect(400);
 await post(a,'teams',{email:emails[1],role:'VIEWER'}).expect(201);
 assert.equal((await a.get('/api/v1/teams').expect(200)).body.length,2);
 assert.equal((await b.get('/api/v1/teams').expect(200)).body.length,1);
 await post(b,'auth/switch',{tenantId:am.tenantId}).expect(201);
 assert.equal((await b.get('/api/v1/auth/me').expect(200)).body.role,'VIEWER');
 await b.get('/api/v1/audit-logs').expect(403);
 await b.get('/api/v1/teams').expect(403);
 await post(b,'teams',{email:emails[0],role:'ADMIN'}).expect(403);
 const audit=(await a.get('/api/v1/audit-logs').expect(200)).body;assert.ok(audit.some(x=>x.action==='team.add'));assert.ok(audit.every(x=>x.tenantId===am.tenantId));
 await post(b,'auth/logout',{}).expect(201);await b.get('/api/v1/auth/me').expect(401);
 await post(b,'auth/login',{email:emails[1],password:'invalid-password-123'}).expect(401);
 await post(b,'auth/login',{email:emails[1],password:'testing-password-123'}).expect(201);
 await post(b,'auth/logout',{}).expect(201);
 }finally{
 // Remove only test-owned rows; independent of other data.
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
