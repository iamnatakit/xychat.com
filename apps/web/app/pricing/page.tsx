'use client';
import {useState} from 'react';
import Link from 'next/link';
import {PricingCards} from '../components/pricing';
export default function Pricing(){const [annual,setAnnual]=useState(false);return <><header className="pricing-header"><Link href="/" className="brand"><img src="/xychat-logo.png" width={1254} height={1254} alt="XYChat.com"/></Link><Link href="/login">เข้าสู่ระบบ</Link></header><main><h1>แพ็กเกจ XYCHAT.COM</h1><p>ทดลอง Core Platform 30 วัน • รายเดือนลด 20% • รายปีลด 30% สำหรับปีแรก</p><div className="billing-switch"><button aria-pressed={!annual} onClick={()=>setAnnual(false)}>รายเดือน −20%</button><button aria-pressed={annual} onClick={()=>setAnnual(true)}>รายปี −30%</button></div><PricingCards annual={annual}/><p>ราคาก่อน VAT 7% • ไม่ใช้ส่วนลดซ้อนกัน • ยังไม่เปิดการชำระเงินจริง</p></main></>}
