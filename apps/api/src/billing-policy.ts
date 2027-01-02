import { plans } from './core';

export type BillingCycle='monthly'|'annual';
export type Price={currency:'THB';subtotalMinor:number;discountRate:number;discountMinor:number;beforeVatMinor:number;vatMinor:number;totalMinor:number};
export type BillingSubscription={planCode:string;cycle:string;status:string;trialEndsAt:Date;paidThrough:Date|null;firstPaidAt:Date|null;cancelAtPeriodEnd:boolean;paymentMode?:string|null};
export function sandboxEnabled(env:NodeJS.ProcessEnv=process.env){
 if(env.NODE_ENV==='production'||env.BILLING_SANDBOX_ENABLED!=='true')return false;
 try{const url=new URL(env.DATABASE_URL||'');return url.protocol==='mysql:'&&/^[a-zA-Z0-9_]+_(test|sandbox)$/.test(url.pathname.slice(1))}catch{return false}
}
// All arithmetic uses integer satang; positive amounts only. The existing public promotion applies to the first successful paid term.
export function priceMinor(planCode:string,cycle:string,firstPaidTerm:boolean):Price{
 const plan=plans.find(p=>p.code===planCode);
 if(!plan||!['monthly','annual'].includes(cycle))throw Error('Invalid plan or cycle');
 const subtotalMinor=plan.monthly*100*(cycle==='annual'?12:1),discountRate=firstPaidTerm?(cycle==='annual'?30:20):0;
 const discountMinor=Math.round(subtotalMinor*discountRate/100),beforeVatMinor=subtotalMinor-discountMinor,vatMinor=Math.round(beforeVatMinor*7/100);
 return {currency:'THB',subtotalMinor,discountRate,discountMinor,beforeVatMinor,vatMinor,totalMinor:beforeVatMinor+vatMinor};
}
export function firstPaidTerm(sub:BillingSubscription){return !sub.firstPaidAt&&!sub.paidThrough}
export function effectiveStatus(sub:BillingSubscription,now=new Date()){
 if(!plans.some(p=>p.code===sub.planCode)||!['monthly','annual'].includes(sub.cycle))return 'unavailable';
 if(sub.paymentMode==='sandbox'&&!sandboxEnabled())return 'unavailable';
 if(sub.status==='trialing')return sub.trialEndsAt>now?'trialing':'expired';
 if(sub.status==='active')return sub.paidThrough&&sub.paidThrough>now?'active':'expired';
 return sub.status==='expired'?'expired':'unavailable';
}
// UTC calendar terms, clamped to the target month's last day (Jan 31 -> Feb 28/29).
export function termEnd(start:Date,cycle:BillingCycle){
 const end=new Date(start),day=end.getUTCDate();
 end.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+(cycle==='annual'?12:1));
 const last=new Date(end);last.setUTCMonth(last.getUTCMonth()+1,0);
 end.setUTCDate(Math.min(day,last.getUTCDate()));return end;
}
export function purchaseTerms(sub:BillingSubscription,planCode:string,cycle:string,now:Date){
 const state=effectiveStatus(sub,now);
 if(state==='unavailable')return {allowed:false as const,reason:'Subscription requires review'};
 if(sub.cancelAtPeriodEnd)return {allowed:false as const,reason:'Resume renewal first'};
 if(state==='active'){
  if(sub.planCode!==planCode||sub.cycle!==cycle)return {allowed:false as const,reason:'Plan or cycle change available after the paid term ends'};
  if(sub.paidThrough!.getTime()-now.getTime()>30*86400000)return {allowed:false as const,reason:'Renewal opens 30 days before the paid term ends'};
 }
 const start=state==='active'?sub.paidThrough!:now;
 return {allowed:true as const,start,end:termEnd(start,cycle as BillingCycle),price:priceMinor(planCode,cycle,firstPaidTerm(sub))};
}
