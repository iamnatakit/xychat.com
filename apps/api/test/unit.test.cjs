const {test}=require('node:test');
const assert=require('node:assert/strict');
const {allowed,quote,plans,modules,hashPassword,verifyPassword,hashToken,newToken,trialStatus}=require('../dist/core');
test('all four plans have exact first-term discounts, VAT and totals',()=>{
 const monthly=[392,792,1992,6392],annual=[4116,8316,20916,67116];
 plans.forEach((p,i)=>{const m=quote(p.code,'monthly'),y=quote(p.code,'annual');assert.equal(m.beforeVat,monthly[i]);assert.equal(y.beforeVat,annual[i]);assert.equal(m.total,Math.round(monthly[i]*107)/100);assert.equal(y.total,Math.round(annual[i]*107)/100)});
 assert.throws(()=>quote('fake','annual'));assert.throws(()=>quote('starter','weekly'));assert.equal(modules.length,24)
});
test('least privilege matrix',()=>{assert.equal(allowed('OWNER','team:write'),true);for(const role of ['ADMIN','MEMBER','VIEWER'])assert.equal(allowed(role,'team:write'),false);assert.equal(allowed('VIEWER','audit:read'),false);assert.equal(allowed('ADMIN','audit:read'),true);assert.equal(allowed('MEMBER','dashboard:read'),true);assert.equal(allowed('OWNER','unknown'),false)});
test('salted password hashing and verification',async()=>{const p='test-long-password';const a=await hashPassword(p),b=await hashPassword(p);assert.notEqual(a,b);assert.equal(await verifyPassword(p,a),true);assert.equal(await verifyPassword('wrong-password',a),false);assert.equal(await verifyPassword(p,'invalid'),false)});
test('opaque tokens hashed and unique',()=>{const a=newToken(),b=newToken();assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,b);assert.notEqual(hashToken(a),a);assert.equal(hashToken(a),hashToken(a))});
test('trial boundary',()=>{const end=new Date('2027-01-01T00:00:00Z');assert.equal(trialStatus('trialing',end,new Date(end.getTime()-1)),'trialing');assert.equal(trialStatus('trialing',end,end),'expired');assert.equal(trialStatus('active',end,end),'active')});

const {base32,totp,matchingStep,encryptSecret,decryptSecret,subscriptionAllowed,hashRecovery}=require('../dist/hardening');
test('RFC 6238 SHA1 test vector and replay rejection',()=>{
 const key=Buffer.from('12345678901234567890');assert.equal(totp(key,1),'287082');
 assert.equal(matchingStep(key,'287082',59000),1);assert.equal(matchingStep(key,'287082',59000,1),null);
 assert.equal(matchingStep(key,'invalid',59000),null);assert.equal(base32(Buffer.from('foo')),'MZXW6');
});
test('MFA secret encryption authenticates ciphertext',()=>{
 process.env.MFA_ENCRYPTION_KEY='af'.repeat(32);const secret=Buffer.from('hello-secret');
 const encrypted=encryptSecret(secret);assert.ok(!encrypted.includes(secret.toString('hex')));assert.deepEqual(decryptSecret(encrypted),secret);
 const parts=encrypted.split(':');parts[3]='00'.repeat(16);assert.throws(()=>decryptSecret(parts.join(':')));
 assert.notEqual(hashRecovery('a','abc'),hashRecovery('b','abc'));
});
test('subscription fails closed, including paid-through and unknown plans',()=>{
 const now=new Date('2027-01-01'),future=new Date('2027-02-01'),past=new Date('2026-12-01');
 assert.equal(subscriptionAllowed(null,now),false);
 assert.equal(subscriptionAllowed({planCode:'starter',status:'trialing',trialEndsAt:future,paidThrough:null},now),true);
 assert.equal(subscriptionAllowed({planCode:'starter',status:'trialing',trialEndsAt:now,paidThrough:null},now),false);
 assert.equal(subscriptionAllowed({planCode:'starter',status:'active',trialEndsAt:past,paidThrough:null},now),false);
 assert.equal(subscriptionAllowed({planCode:'starter',status:'active',trialEndsAt:past,paidThrough:future},now),true);
 assert.equal(subscriptionAllowed({planCode:'unknown',status:'trialing',trialEndsAt:future,paidThrough:null},now),false);
});

const {memberTransition}=require('../dist/lifecycle');
test('membership lifecycle never changes an owner or directly restores a removed membership',()=>{
 assert.equal(memberTransition('ACTIVE','SUSPENDED','MEMBER'),true);
 assert.equal(memberTransition('SUSPENDED','ACTIVE','ADMIN'),true);
 assert.equal(memberTransition('SUSPENDED','REMOVED','VIEWER'),true);
 for(const status of ['ACTIVE','SUSPENDED','REMOVED'])assert.equal(memberTransition('ACTIVE',status,'OWNER'),false);
 assert.equal(memberTransition('REMOVED','ACTIVE','MEMBER'),false);
 assert.equal(memberTransition('ACTIVE','ACTIVE','MEMBER'),false);
});

const {sandboxEnabled,priceMinor,termEnd,firstPaidTerm,purchaseTerms,effectiveStatus}=require('../dist/billing-policy');
test('billing amounts use exact satang, first-paid discount only, all plan cycles',()=>{
 for(const p of plans)for(const cycle of ['monthly','annual']){
  const a=priceMinor(p.code,cycle,true),b=priceMinor(p.code,cycle,false),q=quote(p.code,cycle);
  assert.equal(a.totalMinor,Math.round(q.total*100));assert.equal(a.discountRate,cycle==='monthly'?20:30);
  assert.equal(b.discountRate,0);assert.equal(b.totalMinor,b.subtotalMinor+Math.round(b.subtotalMinor*7/100));
 }
 assert.throws(()=>priceMinor('invalid','monthly',true));assert.throws(()=>priceMinor('starter','weekly',true));
});
test('billing term calendar boundaries and renewal policy',()=>{
 assert.equal(termEnd(new Date('2028-01-31T12:00:00Z'),'monthly').toISOString(),'2028-02-29T12:00:00.000Z');
 assert.equal(termEnd(new Date('2028-02-29T12:00:00Z'),'annual').toISOString(),'2029-02-28T12:00:00.000Z');
 const now=new Date('2027-01-01T00:00:00Z'),sub={planCode:'starter',cycle:'monthly',status:'active',trialEndsAt:now,paidThrough:new Date('2027-01-20T00:00:00Z'),firstPaidAt:now,cancelAtPeriodEnd:false};
 assert.equal(firstPaidTerm(sub),false);assert.equal(purchaseTerms(sub,'starter','monthly',now).start.toISOString(),sub.paidThrough.toISOString());
 assert.equal(purchaseTerms(sub,'growth','monthly',now).allowed,false);
 assert.equal(purchaseTerms({...sub,cancelAtPeriodEnd:true},'starter','monthly',now).allowed,false);
 assert.equal(purchaseTerms({...sub,paidThrough:new Date('2027-03-01')},'starter','monthly',now).allowed,false);
 assert.equal(effectiveStatus({...sub,paidThrough:now},now),'expired');
 assert.equal(purchaseTerms({...sub,paidThrough:now},'growth','annual',now).allowed,true);
 assert.equal(firstPaidTerm({...sub,status:'trialing',paidThrough:null,firstPaidAt:null}),true);
 assert.equal(firstPaidTerm({...sub,firstPaidAt:null}),false);
});
test('sandbox is explicit, non-production, and isolated; billing RBAC owner only',()=>{
 const base={NODE_ENV:'test',BILLING_SANDBOX_ENABLED:'true',DATABASE_URL:'mysql://user:pass@localhost/xychat_test'};
 assert.equal(sandboxEnabled(base),true);assert.equal(sandboxEnabled({...base,DATABASE_URL:'mysql://user:pass@localhost/xychat_sandbox'}),true);
 assert.equal(sandboxEnabled({...base,NODE_ENV:'production'}),false);assert.equal(sandboxEnabled({...base,DATABASE_URL:'mysql://user:pass@localhost/xychat'}),false);
 assert.equal(sandboxEnabled({...base,BILLING_SANDBOX_ENABLED:'false'}),false);
 assert.equal(allowed('OWNER','billing:manage'),true);
 for(const role of ['ADMIN','MEMBER','VIEWER'])assert.equal(allowed(role,'billing:manage'),false);
 const saved=process.env.BILLING_SANDBOX_ENABLED;process.env.BILLING_SANDBOX_ENABLED='false';
 try{assert.equal(subscriptionAllowed({status:'active',planCode:'starter',trialEndsAt:new Date(0),paidThrough:new Date(Date.now()+86400000),paymentMode:'sandbox'}),false)}
 finally{if(saved===undefined)delete process.env.BILLING_SANDBOX_ENABLED;else process.env.BILLING_SANDBOX_ENABLED=saved}
});
