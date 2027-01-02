'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {api,ApiError} from '../components/api';

type Price={currency:string;subtotalMinor:number;discountRate:number;discountMinor:number;beforeVatMinor:number;vatMinor:number;totalMinor:number};
type Order=Price&{id:string;planCode:string;cycle:string;status:string;expiresAt:string;paidAt:string|null;periodStart:string|null;periodEnd:string|null;payment:{providerReference:string;outcome:string}|null;invoice:{number:string;issuedAt:string}|null};
type Summary={sandboxEnabled:boolean;livePayments:boolean;autoCharge:boolean;subscription:{planCode:string;cycle:string;status:string;trialEndsAt:string;paidThrough:string|null;cancelAtPeriodEnd:boolean;entitled:boolean;promotionAvailable:boolean}|null;seats:number;plans:{code:string;name:string;monthly:number;memberLimit:number}[];pending:Order|null};
type Quote={price:Price;allowed:boolean;reason:string|null;periodStart:string|null;periodEnd:string|null;sandboxEnabled:boolean};
type History={items:Order[];next:string|null};
const money=(minor:number)=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(minor/100);
const date=(s:string|null|undefined)=>s?new Date(s).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'—';
function PriceDetails({p}:{p:Price}){return <dl className="billing-price"><dt>ราคาเต็ม</dt><dd>{money(p.subtotalMinor)}</dd><dt>ส่วนลด ({p.discountRate}%)</dt><dd>−{money(p.discountMinor)}</dd><dt>ก่อน VAT</dt><dd>{money(p.beforeVatMinor)}</dd><dt>VAT (อัตราทดสอบ 7%)</dt><dd>{money(p.vatMinor)}</dd><dt><b>รวม</b></dt><dd><b>{money(p.totalMinor)}</b></dd></dl>}
export default function Billing(){
 const router=useRouter();
 const [summary,setSummary]=useState<Summary|null>(null),[history,setHistory]=useState<History>({items:[],next:null}),[plan,setPlan]=useState('starter'),[cycle,setCycle]=useState('monthly'),[quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const retry=useRef<{plan:string;cycle:string;key:string}|null>(null);
 function fail(e:unknown){if(e instanceof ApiError&&e.status===401){router.replace('/login');return}if(e instanceof ApiError&&e.status===403&&/verification|acknowledgement|MFA enrollment/i.test(e.message)){router.replace('/security');return}setError(e instanceof Error?e.message:'เกิดข้อผิดพลาด')}
 async function refresh(initial=false){
  const [s,h]=await Promise.all([api<Summary>('billing/summary'),api<History>('billing/history')]);setSummary(s);setHistory(h);setQuote(null);
  if(initial&&s.subscription){setPlan(s.subscription.planCode);setCycle(s.subscription.cycle)}
 }
 useEffect(()=>{refresh(true).catch(fail)},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await fn()}catch(e){fail(e)}finally{setBusy(false)}}
 function choose(p:string,c:string){setPlan(p);setCycle(c);setQuote(null);retry.current=null}
 function getQuote(){void run(async()=>{setQuote(await api<Quote>('billing/estimate',{plan,cycle}))})}
 function create(){void run(async()=>{
  const old=retry.current;if(!old||old.plan!==plan||old.cycle!==cycle)retry.current={plan,cycle,key:crypto.randomUUID()};
  await api<Order>('billing/checkout',{plan,cycle,idempotencyKey:retry.current!.key});retry.current=null;
  await refresh();setNotice('สร้าง Checkout Sandbox แล้ว');
 })}
 function action(path:string,body:unknown,message:string){void run(async()=>{await api(path,body);await refresh();setNotice(message)})}
 if(!summary)return <main className="billing-page"><h1>Subscription & Billing</h1>{error?<p role="alert" className="error">{error}</p>:<p>กำลังโหลดข้อมูล...</p>}<Link href="/dashboard">กลับ Dashboard</Link></main>;
 const sub=summary.subscription,pending=summary.pending;
 return <main className="billing-page">
  <header className="billing-header"><div><Link href="/dashboard">← Dashboard</Link><h1>Subscription & Billing</h1><p>จัดการแพ็กเกจ รอบสมาชิก และประวัติการชำระเงินของ Workspace</p></div><span className="billing-mode">{summary.sandboxEnabled?'SANDBOX ENABLED':'PAYMENT DISABLED'}</span></header>
  <p className="billing-warning" role="status">พื้นที่ทดสอบเท่านั้น • ไม่มีการเรียกเก็บเงินจริง • เอกสาร Sandbox ไม่ใช่ใบกำกับภาษี • ไม่มีการตัดบัตรอัตโนมัติ</p>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <section className="billing-panel"><h2>แพ็กเกจปัจจุบัน</h2>
   {sub?<><div className="grid four"><article><p>แพ็กเกจ</p><h3>{sub.planCode}</h3></article><article><p>สถานะ</p><h3>{sub.status}</h3><p>{sub.entitled?'มีสิทธิ์ตามแผน':'สิทธิ์ไม่ทำงาน'}</p></article><article><p>สมาชิก Active</p><h3>{summary.seats} / {summary.plans.find(p=>p.code===sub.planCode)?.memberLimit??'—'}</h3></article><article><p>{sub.paidThrough?'สิ้นสุดระยะชำระเงิน':'สิ้นสุดทดลองใช้'}</p><b>{date(sub.paidThrough||sub.trialEndsAt)}</b></article></div>
   <p>{sub.promotionAvailable?'สิทธิ์ส่วนลดรอบชำระเงินแรกยังใช้ได้':'รอบต่อไปเป็นราคาเต็ม'} · {sub.cancelAtPeriodEnd?'ระงับการต่ออายุเมื่อสิ้นรอบ':'ต่ออายุด้วยตนเอง'}</p>
   {sub.paidThrough&&<button className="btn" disabled={busy||!summary.sandboxEnabled||(!sub.cancelAtPeriodEnd&&sub.status!=='active')} onClick={()=>{if(confirm(sub.cancelAtPeriodEnd?'เปิดการต่ออายุด้วยตนเอง?':'ยกเลิกการต่ออายุ? สิทธิ์เดิมยังอยู่จนสิ้นรอบ'))action('billing/subscription/'+(sub.cancelAtPeriodEnd?'resume':'cancel'),{},'บันทึกการตั้งค่าต่ออายุแล้ว')}}>{sub.cancelAtPeriodEnd?'เปิดการต่ออายุอีกครั้ง':'ยกเลิกเมื่อสิ้นรอบ'}</button>}</>:<p>ไม่พบ Subscription โปรดติดต่อผู้ดูแล</p>}
  </section>
  <section className="billing-panel"><h2>เลือกแพ็กเกจ / ต่ออายุ</h2><p>เปลี่ยนแพ็กเกจเมื่อหมดรอบชำระเงิน และต่ออายุแผนเดิมได้ใน 30 วันสุดท้าย</p>
   <div className="grid four">{summary.plans.map(p=><button className={'billing-plan '+(plan===p.code?'billing-selected':'')} key={p.code} disabled={busy||!!pending||!summary.sandboxEnabled} aria-pressed={plan===p.code} onClick={()=>choose(p.code,cycle)}><b>{p.name}</b><span>{money(p.monthly*100)} / เดือน</span><small>{p.memberLimit} Active seats</small></button>)}</div>
   <label>รอบชำระเงิน<select value={cycle} disabled={busy||!!pending||!summary.sandboxEnabled} onChange={e=>choose(plan,e.target.value)}><option value="monthly">รายเดือน</option><option value="annual">รายปี</option></select></label>
   <button className="btn" disabled={busy||!!pending||!summary.sandboxEnabled} onClick={getQuote}>คำนวณราคา</button>
   {quote&&<div className="billing-quote"><h3>รายละเอียดราคา</h3><PriceDetails p={quote.price}/>{quote.allowed?<p>ระยะเวลาโดยประมาณ: {date(quote.periodStart)} – {date(quote.periodEnd)}</p>:<p role="alert">{quote.reason}</p>}<button className="btn" disabled={busy||!quote.allowed||!summary.sandboxEnabled||!!pending} onClick={create}>สร้าง Checkout Sandbox</button></div>}
  </section>
  {pending&&<section className="billing-panel"><h2>Checkout ที่รอผล</h2><p>{pending.planCode} · {pending.cycle} · หมดอายุ {date(pending.expiresAt)}</p><PriceDetails p={pending}/>
   <div className="billing-actions"><button className="btn" disabled={busy||!summary.sandboxEnabled} onClick={()=>{if(confirm('จำลองชำระเงินสำเร็จ? ไม่มีการเรียกเก็บเงินจริง'))action('billing/sandbox/settle',{id:pending.id,outcome:'success'},'จำลองชำระเงินสำเร็จและออกเอกสาร Sandbox แล้ว')}}>จำลองสำเร็จ</button>
   <button disabled={busy||!summary.sandboxEnabled} onClick={()=>action('billing/sandbox/settle',{id:pending.id,outcome:'failure'},'จำลองชำระเงินไม่สำเร็จ')}>จำลองไม่สำเร็จ</button>
   <button disabled={busy||!summary.sandboxEnabled} onClick={()=>action('billing/checkout/cancel',{id:pending.id},'ยกเลิก Checkout แล้ว')}>ยกเลิก</button></div>
  </section>}
  <section className="billing-panel"><h2>ประวัติ Billing</h2>{history.items.length===0?<p>ยังไม่มีรายการ</p>:<div className="table-scroll"><table><thead><tr><th>แพ็กเกจ</th><th>ยอดรวม</th><th>สถานะ</th><th>เอกสาร Sandbox</th></tr></thead><tbody>{history.items.map(o=><tr key={o.id}><td>{o.planCode} · {o.cycle}</td><td>{money(o.totalMinor)}</td><td>{o.status}</td><td>{o.invoice?<details><summary>{o.invoice.number}</summary><p>เอกสารทดสอบ ไม่ใช่ใบกำกับภาษี</p><p>วันที่ {date(o.invoice.issuedAt)}</p><p>อ้างอิง {o.payment?.providerReference}</p><p>รอบ {date(o.periodStart)} – {date(o.periodEnd)}</p><PriceDetails p={o}/></details>:'—'}</td></tr>)}</tbody></table></div>}
   {history.next&&<button disabled={busy} onClick={()=>void run(async()=>{const h=await api<History>('billing/history?after='+encodeURIComponent(history.next!));setHistory(old=>({items:[...old.items,...h.items],next:h.next}))})}>โหลดประวัติเพิ่ม</button>}
  </section>
 </main>
}
