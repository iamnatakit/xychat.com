'use client';
import { useEffect,useState,FormEvent } from 'react';
import Link from 'next/link';
import { api } from '../components/api';
type Status={email:string;emailVerified:boolean;mfaEnabled:boolean;mfaRequired:boolean;noticeAccepted:boolean;marketingConsent:boolean;policyVersion:string;sessions:{id:string;current:boolean;lastSeenAt:string;expiresAt:string}[]};
type Policy={version:string;notice:string;draft:boolean};
export default function SecurityPage(){
 const [status,setStatus]=useState<Status|null>(null),[policy,setPolicy]=useState<Policy|null>(null),[token,setToken]=useState(''),[kind,setKind]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[secret,setSecret]=useState(''),[recovery,setRecovery]=useState<string[]>([]);
 async function refresh(){try{setStatus(await api<Status>('security/status'))}catch{setStatus(null)}}
 useEffect(()=>{const q=new URLSearchParams(location.search);setKind(q.get('kind')||'');setToken(new URLSearchParams(location.hash.slice(1)).get('token')||'');if(location.hash)history.replaceState(null,'',location.pathname+location.search);void refresh();void api<Policy>('security/policy').then(setPolicy).catch(()=>setMessage('โหลดนโยบายไม่ได้'))},[]);
 async function action<T>(path:string,body:unknown,onResult?:(v:T)=>void){
  setBusy(true);setMessage('');try{const result=await api<T>('security/'+path,body);onResult?.(result);setMessage('ดำเนินการสำเร็จ');await refresh()}catch(e){setMessage(e instanceof Error?e.message:'ไม่สามารถดำเนินการได้')}finally{setBusy(false)}
 }
 function submit(path:string,make:(f:FormData)=>unknown,onResult?:(v:any)=>void){return (e:FormEvent<HTMLFormElement>)=>{e.preventDefault();void action(path,make(new FormData(e.currentTarget)),onResult)}}
 const tokenInput=<label>รหัสจากอีเมล<input value={token} onChange={e=>setToken(e.target.value)} required minLength={64} maxLength={64} autoComplete="off"/></label>;
 return <main className="auth-screen"><div className="auth-card">
 <Link href="/" className="brand"><img src="/xychat-logo.png" alt="XYCHAT.APP" width={1254} height={1254}/></Link>
 <h1>Security settings</h1>{message&&<p role="status">{message}</p>}
 {!status&&<p>เข้าสู่ระบบก่อนยืนยันอีเมลหรือตอบรับคำเชิญ <Link href="/login">เข้าสู่ระบบ</Link> · <Link href="/register">สมัครสมาชิก</Link></p>}
 {(!status||kind==='reset')&&<><h2>กู้คืนรหัสผ่าน</h2><form onSubmit={submit('password/request',f=>({email:f.get('email')}))}><label>อีเมล<input name="email" type="email" required/></label><button className="btn" disabled={busy}>ขอลิงก์ตั้งรหัสผ่านใหม่</button></form><form onSubmit={submit('password/reset',f=>({token,password:f.get('password')}),()=>setToken(''))}>{tokenInput}<label>รหัสผ่านใหม่<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label><button disabled={busy} className="btn">ตั้งรหัสผ่านใหม่</button></form></>}
 {status&&<>
 <p>{status.email}</p><h2>ยืนยันอีเมล</h2>{status.emailVerified?<p>ยืนยันแล้ว</p>:<><button disabled={busy} onClick={()=>action('email/request',{})} className="btn">ส่งลิงก์ยืนยันอีเมล</button><form onSubmit={submit('email/confirm',()=>({token}),()=>setToken(''))}>{tokenInput}<button disabled={busy} className="btn">ยืนยันอีเมล</button></form></>}
 {status.emailVerified&&<><h2>Privacy notice & marketing consent</h2>{policy&&<><p>{policy.notice}</p><p>Version: {policy.version}</p>{!status.noticeAccepted?<button disabled={busy} className="btn" onClick={()=>action('consent',{purpose:'privacy_notice',granted:true,version:policy.version})}>รับทราบประกาศความเป็นส่วนตัว</button>:<p>รับทราบแล้ว</p>}<label><input type="checkbox" checked={status.marketingConsent} disabled={busy} onChange={e=>action('consent',{purpose:'marketing',granted:e.target.checked,version:policy.version})}/> ยินยอมรับข่าวสารการตลาด (ไม่บังคับ)</label></>}
 <h2>MFA {status.mfaRequired?'(จำเป็นสำหรับ Owner/Admin)':''}</h2>{status.mfaEnabled?<p>เปิดใช้งานแล้ว</p>:<><form onSubmit={submit('mfa/setup',f=>({password:f.get('password')}),(v:{secret:string})=>setSecret(v.secret))}><label>รหัสผ่านปัจจุบัน<input name="password" type="password" minLength={12} required autoComplete="current-password"/></label><button disabled={busy} className="btn">สร้างคีย์ Authenticator</button></form>{secret&&<><p>เพิ่มบัญชี XYCHAT.APP ในแอป Authenticator ด้วยคีย์นี้ (TOTP 6 หลัก, 30 วินาที)</p><code style={{overflowWrap:'anywhere'}}>{secret}</code><form onSubmit={submit('mfa/confirm',f=>({code:f.get('code')}),(v:{recoveryCodes:string[]})=>{setSecret('');setRecovery(v.recoveryCodes)})}><label>รหัส 6 หลัก<input name="code" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code"/></label><button disabled={busy} className="btn">เปิด MFA</button></form></>}</>}
 {recovery.length>0&&<div><h3>Recovery codes (แสดงครั้งเดียว)</h3><p>บันทึกไว้ในที่ปลอดภัย แต่ละรหัสใช้ได้ครั้งเดียว</p><ul>{recovery.map(c=><li key={c}><code>{c}</code></li>)}</ul><button onClick={()=>setRecovery([])}>ซ่อนรหัส</button></div>}
 <h2>ตอบรับ Workspace Invitation</h2><form onSubmit={submit('invitations/accept',()=>({token}),()=>setToken(''))}>{tokenInput}<button disabled={busy} className="btn">ตอบรับคำเชิญ</button></form>
 </>}
 <h2>Sessions</h2><p>{status.sessions.length} เซสชัน</p>{status.sessions.map(s=><p key={s.id}>{s.current?'เครื่องปัจจุบัน':'เซสชันอื่น'} · {new Date(s.lastSeenAt).toLocaleString('th-TH')}{!s.current&&<button disabled={busy} onClick={()=>action('sessions/revoke',{id:s.id})}> ยกเลิก</button>}</p>)}<button className="btn" disabled={busy} onClick={()=>action('sessions/revoke-others',{})}>ออกจากระบบเครื่องอื่นทั้งหมด</button>
 <p><Link href="/dashboard">ไปที่ Dashboard</Link></p><button disabled={busy} onClick={async()=>{try{await api('auth/logout',{});setStatus(null);setSecret('');setRecovery([])}catch{setMessage('ออกจากระบบไม่สำเร็จ')}}}>ออกจากระบบ</button>
 </>}
 </div></main>
}
