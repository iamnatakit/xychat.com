import { Body, Controller, Get, Post, Query, Req, UseGuards, BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Database } from './db';
import { AuthRequest, RequirePermission, SessionGuard } from './security';
import { BillingCheckoutDto, BillingOutcomeDto, BillingHistoryDto, IdDto, QuoteDto } from './dto';
import { freshActor } from './lifecycle';
import { enforceRate, memberLimits, subscriptionAllowed } from './hardening';
import { audit } from './session-service';
import { effectiveStatus, firstPaidTerm, priceMinor, purchaseTerms, sandboxEnabled } from './billing-policy';
import { plans } from './core';

const txOptions={isolationLevel:'ReadCommitted' as const};
const related={payment:true,invoice:true} as const;
const publicOrder=<T extends {status:string;expiresAt:Date}>(o:T,now=new Date())=>({...o,status:o.status==='PENDING'&&o.expiresAt<=now?'EXPIRED':o.status});
function requireSandbox(){if(!sandboxEnabled())throw new ServiceUnavailableException('Sandbox billing disabled; live payments are not implemented')}
function assertSeatLimit(count:number,plan:string){if(!Object.prototype.hasOwnProperty.call(memberLimits,plan)||count>memberLimits[plan])throw new ForbiddenException('Active seats exceed target plan limit')}

@Controller('billing') @UseGuards(SessionGuard)
@RequirePermission('billing:manage')
export class BillingController{
 constructor(private db:Database){}
 @Get('summary')
 async summary(@Req() req:AuthRequest){
  const tenantId=req.identity.tenantId,now=new Date();
  const [sub,seats,pending]=await Promise.all([
   this.db.subscription.findUnique({where:{tenantId}}),
   this.db.membership.count({where:{tenantId,status:'ACTIVE'}}),
   this.db.billingOrder.findFirst({where:{tenantId,status:'PENDING',expiresAt:{gt:now}},include:related,orderBy:{id:'desc'}})
  ]);
  return {sandboxEnabled:sandboxEnabled(),livePayments:false,autoCharge:false,subscription:sub?{...sub,status:effectiveStatus(sub,now),entitled:subscriptionAllowed(sub,now),promotionAvailable:firstPaidTerm(sub)}:null,seats,plans:plans.map(p=>({...p,memberLimit:memberLimits[p.code]})),pending:pending?publicOrder(pending,now):null};
 }
 @Get('history')
 async history(@Req() req:AuthRequest,@Query() q:BillingHistoryDto){
  const rows=await this.db.billingOrder.findMany({where:{tenantId:req.identity.tenantId,...(q.after?{id:{lt:q.after}}:{})},include:related,take:50,orderBy:{id:'desc'}});
  return {items:rows.map(o=>publicOrder(o)),next:rows.length===50?rows[49].id:null};
 }
 @Post('estimate')
 async quote(@Req() req:AuthRequest,@Body() b:QuoteDto){
  const tenantId=req.identity.tenantId,sub=await this.db.subscription.findUnique({where:{tenantId}});
  if(!sub)throw new ConflictException('Subscription missing');
  const seats=await this.db.membership.count({where:{tenantId,status:'ACTIVE'}});
  const terms=purchaseTerms(sub,b.plan,b.cycle,new Date());
  return {price:priceMinor(b.plan,b.cycle,firstPaidTerm(sub)),allowed:terms.allowed&&seats<=memberLimits[b.plan],reason:seats>memberLimits[b.plan]?'Active seats exceed target plan limit':terms.allowed?null:terms.reason,periodStart:terms.allowed?terms.start:null,periodEnd:terms.allowed?terms.end:null,sandboxEnabled:sandboxEnabled()};
 }
 @Post('checkout')
 async checkout(@Req() req:AuthRequest,@Body() b:BillingCheckoutDto){
  requireSandbox();await enforceRate(this.db,'billing-checkout',req.identity.tenantId,30,3600);
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),tenantId=s.tenantId,now=new Date();
   const old=await tx.billingOrder.findUnique({where:{tenantId_idempotencyKey:{tenantId,idempotencyKey:b.idempotencyKey}},include:related});
   if(old){if(old.planCode!==b.plan||old.cycle!==b.cycle)throw new ConflictException('Idempotency key already used with different inputs');return publicOrder(old,now)}
   await tx.billingOrder.updateMany({where:{tenantId,status:'PENDING',expiresAt:{lte:now}},data:{status:'EXPIRED'}});
   if(await tx.billingOrder.findFirst({where:{tenantId,status:'PENDING'}}))throw new ConflictException('Finish or cancel the pending checkout first');
   const sub=await tx.subscription.findUnique({where:{tenantId}});if(!sub)throw new ConflictException('Subscription missing');
   const terms=purchaseTerms(sub,b.plan,b.cycle,now);if(!terms.allowed)throw new ForbiddenException(terms.reason);
   assertSeatLimit(await tx.membership.count({where:{tenantId,status:'ACTIVE'}}),b.plan);
   const order=await tx.billingOrder.create({data:{tenantId,createdBy:s.userId,idempotencyKey:b.idempotencyKey,planCode:b.plan,cycle:b.cycle,...terms.price,expiresAt:new Date(now.getTime()+30*60000)},include:related});
   await audit(tx,tenantId,s.userId,'billing.checkout.create',req.requestId,order.id);
   return publicOrder(order,now);
  },txOptions);
 }
 @Post('sandbox/settle')
 async settle(@Req() req:AuthRequest,@Body() b:BillingOutcomeDto){
  requireSandbox();await enforceRate(this.db,'billing-settlement',req.identity.tenantId,60,3600);
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),tenantId=s.tenantId,now=new Date();
   const order=await tx.billingOrder.findFirst({where:{id:b.id,tenantId,provider:'SANDBOX'},include:related});
   if(!order)throw new BadRequestException('Checkout unavailable');
   const expected=b.outcome==='success'?'PAID':'FAILED';
   if(order.status===expected&&order.payment?.outcome===b.outcome)return publicOrder(order,now);
   if(order.status!=='PENDING'||order.expiresAt<=now)throw new ConflictException('Checkout is no longer pending');
   if(b.outcome==='failure'){
    await tx.billingPayment.create({data:{orderId:order.id,provider:'SANDBOX',providerReference:'sandbox-'+order.id,outcome:'failure',amountMinor:order.totalMinor,currency:order.currency}});
    const failed=await tx.billingOrder.update({where:{id:order.id},data:{status:'FAILED'},include:related});
    await audit(tx,tenantId,s.userId,'billing.payment.failed',req.requestId,order.id);return failed;
   }
   const sub=await tx.subscription.findUnique({where:{tenantId}});if(!sub)throw new ConflictException('Subscription missing');
   const terms=purchaseTerms(sub,order.planCode,order.cycle,now);if(!terms.allowed)throw new ForbiddenException(terms.reason);
   assertSeatLimit(await tx.membership.count({where:{tenantId,status:'ACTIVE'}}),order.planCode);
   // Revalidate immutable server-computed amount; never accept amount, currency, account or tenant from the request.
   if(Object.entries(terms.price).some(([key,value])=>order[key as keyof typeof terms.price]!==value))throw new ConflictException('Price changed; cancel and create a new checkout');
   await tx.billingPayment.create({data:{orderId:order.id,provider:'SANDBOX',providerReference:'sandbox-'+order.id,outcome:'success',amountMinor:order.totalMinor,currency:order.currency}});
   await tx.billingInvoice.create({data:{orderId:order.id,number:'SBX-'+order.id,issuedAt:now}});
   await tx.subscription.update({where:{tenantId},data:{planCode:order.planCode,cycle:order.cycle,status:'active',paidThrough:terms.end,firstPaidAt:sub.firstPaidAt??now,paymentMode:'sandbox',cancelAtPeriodEnd:false}});
   const paid=await tx.billingOrder.update({where:{id:order.id},data:{status:'PAID',paidAt:now,periodStart:terms.start,periodEnd:terms.end},include:related});
   await audit(tx,tenantId,s.userId,'billing.payment.sandbox.paid',req.requestId,order.id);
   return paid;
  },txOptions);
 }
 @Post('checkout/cancel')
 async cancelCheckout(@Req() req:AuthRequest,@Body() b:IdDto){
  requireSandbox();
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),now=new Date();
   const order=await tx.billingOrder.findFirst({where:{id:b.id,tenantId:s.tenantId,provider:'SANDBOX'},include:related});
   if(!order)throw new BadRequestException('Checkout unavailable');
   if(order.status==='CANCELED')return order;
   if(order.status!=='PENDING'||order.expiresAt<=now)throw new ConflictException('Checkout is no longer pending');
   const canceled=await tx.billingOrder.update({where:{id:order.id},data:{status:'CANCELED'},include:related});
   await audit(tx,s.tenantId,s.userId,'billing.checkout.cancel',req.requestId,order.id);return canceled;
  },txOptions);
 }
 @Post('subscription/cancel')
 async cancelSubscription(@Req() req:AuthRequest){return this.renewalPreference(req,true)}
 @Post('subscription/resume')
 async resumeSubscription(@Req() req:AuthRequest){return this.renewalPreference(req,false)}
 private async renewalPreference(req:AuthRequest,cancel:boolean){
  requireSandbox();await enforceRate(this.db,'billing-renewal-preference',req.identity.tenantId,30,3600);
  return this.db.$transaction(async tx=>{
   const s=await freshActor(tx,req,true),tenantId=s.tenantId,sub=await tx.subscription.findUnique({where:{tenantId}});
   if(!sub||!sub.paidThrough||sub.paymentMode!=='sandbox')throw new ConflictException('A paid sandbox subscription is required');
   if(sub.cancelAtPeriodEnd===cancel)return {ok:true,cancelAtPeriodEnd:cancel};
   if(cancel&&effectiveStatus(sub)!=='active')throw new ConflictException('No active paid term to cancel');
   await tx.subscription.update({where:{tenantId},data:{cancelAtPeriodEnd:cancel}});
   if(cancel)await tx.billingOrder.updateMany({where:{tenantId,status:'PENDING'},data:{status:'CANCELED'}});
   await audit(tx,tenantId,s.userId,cancel?'billing.subscription.cancel':'billing.subscription.resume',req.requestId,sub.id);
   return {ok:true,cancelAtPeriodEnd:cancel};
  },txOptions);
 }
}
