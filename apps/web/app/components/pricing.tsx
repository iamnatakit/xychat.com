'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {api} from './api';
type Plan={code:string;name:string;monthly:number};
type Quote={subtotal:number;beforeVat:number;vat:number;total:number;discountRate:number};
export function PricingCards({annual}:{annual:boolean}){
 const [data,setData]=useState<(Plan&Quote)[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(true);
 useEffect(()=>{let active=true;setBusy(true);setError('');api<Plan[]>('plans').then(plans=>Promise.all(plans.map(async p=>({...p,...await api<Quote>('billing/quote',{plan:p.code,cycle:annual?'annual':'monthly'})})))).then(rows=>{if(active)setData(rows)}).catch(()=>{if(active)setError('ไม่สามารถโหลดราคาได้ กรุณาลองใหม่อีกครั้ง')}).finally(()=>{if(active)setBusy(false)});return()=>{active=false}},[annual]);
 if(busy)return <p role="status">กำลังโหลดราคา…</p>;if(error)return <p role="alert">{error}</p>;
 return <div className="price-grid">{data.map(p=><article className={'price-card '+(p.code==='growth'?'featured':'')} key={p.code}><h3>{p.name}</h3><s>฿{p.subtotal.toLocaleString('th-TH')}</s><div className="price">฿{p.beforeVat.toLocaleString('th-TH')}</div><small>/{annual?'ปี':'เดือน'}</small><p>ลด {p.discountRate}% • รวม VAT ฿{p.total.toLocaleString('th-TH',{minimumFractionDigits:2})}</p><Link className="btn" href={'/register?plan='+p.code+'&cycle='+(annual?'annual':'monthly')}>เริ่มทดลองใช้ →</Link></article>)}</div>
}
