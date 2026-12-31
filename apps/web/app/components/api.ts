export class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
export async function api<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'same-origin'});
 const data=await r.json().catch(()=>({message:'Service unavailable'}));
 if(!r.ok)throw new ApiError(r.status,Array.isArray(data.message)?data.message.join(', '):data.message||'Request failed');return data as T;
}
