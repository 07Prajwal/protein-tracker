import {validate,initial} from './model.mjs?v=gate-2'

export const isConfigured=({url,publishableKey})=>/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)
 && publishableKey.startsWith('sb_publishable_')

export class SessionEnded extends Error {}
export class Retry extends Error {}
export async function connect(password,config,request=fetch){
 if(!isConfigured(config))throw Error("Missing tracker configuration.")
 const {url,publishableKey}=config
 const headers={apikey:publishableKey,'Content-Type':'application/json'}
 async function call(path,options){
  try{
   return await request(url+path,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000),...options})
  }catch{throw new Error('Cannot reach Supabase. Check your connection.')}
 }
 async function token(grant,body){
  const login=grant==='password'
  const result=await call(login?'/functions/v1/tracker-login':'/auth/v1/token?grant_type=refresh_token',{
   method:'POST',headers,body:JSON.stringify(body)})
  if(result.status===429)throw Error('Too many attempts. Wait before retrying.')
  if(result.status>=500)throw Error('Authentication temporarily unavailable. Try again later.')
  if(!result.ok)throw new SessionEnded('Sign-in failed. Check password or account setup.')
  const session=await result.json().catch(()=>null)
  if(!session?.user?.id||session.error||typeof session.access_token!=='string'||!session.access_token||
     typeof session.refresh_token!=='string'||!session.refresh_token||!Number.isSafeInteger(session.expires_at))throw new SessionEnded('Invalid session.')
  return session
 }
 let session=await token('password',{password})
 password=null
 const id=session.user.id
 const path='/rest/v1/protein_logs?user_id=eq.'+encodeURIComponent(id)
 const auth=()=>({...headers,Authorization:'Bearer '+session.access_token})
 async function data(suffix='',options={}){
  if(!session)throw new SessionEnded()
  if(session.expires_at<=Date.now()/1000+60){
   const next=await token('refresh_token',{refresh_token:session.refresh_token})
   if(!session||next.user.id!==id)throw new SessionEnded()
   session=next
  }
  const response=await call(path+suffix,{...options,headers:{...auth(),Prefer:'return=representation'}})
  if(response.status===401)throw new SessionEnded()
  if(!response.ok)throw Error('Sync failed ('+response.status+'). Check permissions or network.')
  return response.json()
 }
 return {
  owner:url+'/'+id,
  async read(){
   const rows=await data()
   if(rows.length!==1||!Number.isSafeInteger(rows[0].revision)||rows[0].revision<1)
    throw Error('Expected one existing tracker row. Check the account and RLS.')
   validate(rows[0].payload)
   return rows[0]
  },
  async write(payload,revision){
   const rows=await data('&revision=eq.'+revision,{method:'PATCH',
    body:JSON.stringify({payload:validate(payload),revision:revision+1})})
   if(!rows.length)throw new Retry()
   if(rows.length!==1||rows[0].revision!==revision+1||!equal(rows[0].payload,payload))
    throw Error('Save unconfirmed. Checking again shortly.')
   return rows[0]
  },
  close(){
   if(!session)return
   const options={method:'POST',headers:auth(),keepalive:true}
   session=null
   return call('/auth/v1/logout?scope=local',options).catch(()=>{})
  }
 }
}

// Postgres jsonb can reorder object keys. Array order is preserved.
export function equal(a,b){
 if(a===b)return true
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
 return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]))
}
export function plan(local,row,choices=new Map()){
 const {revision,payload:remote}=row
 validate(remote)
 if(!local)return {data:remote,conflicts:[],dirty:false}
 if(revision<local.revision)throw Error('Cloud version moved backwards. Local copy retained.')
 const conflicts=[]
 // A timed-out PATCH might actually have committed. Retain subsequent
 // edits, even when the user changed a value back to its original state.
 const attempted=local.attempt
 const confirmed=attempted&&revision===local.revision+1&&equal(remote,attempted)
 const uncertain=attempted&&!confirmed&&revision>local.revision
 function pick(key,base,mine,theirs,unknown=false){
  if(equal(mine,theirs))return mine
  if(!unknown&&equal(mine,base))return theirs
  if(!unknown&&equal(theirs,base))return mine
  if(choices.has(key))return choices.get(key)==='local'?mine:theirs
  conflicts.push({key,mine,theirs})
  return mine
 }
 const mine=local.data
 let base=confirmed?attempted:local.base
 // Legacy v1 clients retained only the revision after editing.
 if(!base&&local.dirty&&local.revision===revision)base=remote
 if(!base&&!local.dirty&&local.revision>0)base=mine
 if(!base&&!local.revision&&equal(mine,initial()))base=initial()
 let data
 if(!base){
  data=pick('Entire tracker',null,mine,remote,true)
 }else{
  data={target:pick('Daily target',base.target,mine.target,remote.target,uncertain&&mine.target!==attempted.target&&remote.target!==base.target)}
  for(const field of ['foods','entries']){
   const [b,l,r,a]=[base,mine,remote,attempted??base].map(d=>new Map(d[field].map(v=>[v.id,v])))
   data[field]=[...new Set([...r.keys(),...l.keys()])].map(id=>
    pick(field+'/'+id,b.get(id),l.get(id),r.get(id),
     uncertain&&!equal(l.get(id),a.get(id))&&!equal(r.get(id),b.get(id)))).filter(Boolean)
  }
 }
 // Fence off a late request with a conditional write even on a full undo.
 const fence=Boolean(attempted&&revision===local.revision&&!equal(attempted,data))
 return {data:validate(data),conflicts,dirty:fence||!equal(data,remote)}
}

// Only unsent edits need durable storage. Never persist tokens or a password.
const bytes=new TextEncoder()
export async function queueKey(password,salt){
 const material=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array(salt),iterations:600000,hash:'SHA-256'},
  material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function seal(state,key,salt){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode(JSON.stringify(state)))
 let binary=''
 for(const byte of new Uint8Array(encrypted))binary+=String.fromCharCode(byte)
 return JSON.stringify({salt,iv:[...iv],encrypted:btoa(binary)})
}
export async function restore(record,key,owner){
 const bytes=Uint8Array.from(atob(record.encrypted),c=>c.charCodeAt(0))
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(record.iv)},key,bytes)
 const state=JSON.parse(new TextDecoder().decode(plain))
 if(state.owner&&state.owner!==owner)throw Error('Account mismatch')
 validate(state.data)
 if(state.base)validate(state.base)
 if(state.attempt)validate(state.attempt)
 return state
}
