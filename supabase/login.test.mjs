import test from 'node:test'
import assert from 'node:assert/strict'
import {login} from './functions/tracker-login/index.ts'
import {connect} from '../sync.mjs'
import {initial} from '../model.mjs'
const origin='https://example.invalid'
const env={
 SUPABASE_URL:'https://dummy.supabase.co',TRACKER_PUBLISHABLE_KEY:'sb_publishable_dummy',
 TRACKER_ORIGIN:origin,TRACKER_EMAIL:'fixture@example.invalid',
 TRACKER_USER_ID:'00000000-0000-4000-8000-000000000001'
}
const auth={token_type:'bearer',access_token:'dummy-access',refresh_token:'dummy-refresh',
 expires_at:4102444800,expires_in:3600,user:{id:env.TRACKER_USER_ID,email:env.TRACKER_EMAIL}}
const password='dummy-input'
const endpoint=env.SUPABASE_URL+'/functions/v1/tracker-login'
const headers={origin,apikey:env.TRACKER_PUBLISHABLE_KEY,'content-type':'application/json'}
async function run({values={},opts={},path='',responses=[true,auth]}={}){
 const calls=[]
 const request=new Request(endpoint+path,{method:'POST',headers,body:JSON.stringify({password}),...opts})
 const response=await login(request,k=>({...env,...values})[k],async(url,o)=>{
  calls.push({url,...o})
  const reply=responses.shift()
  if(reply instanceof Error)throw reply
  return reply instanceof Response?reply:Response.json(reply)
 })
 assert.match(response.headers.get('cache-control'),/no-store/)
 assert.equal(response.headers.get('set-cookie'),null)
 if(!response.ok){
  assert.deepEqual(await response.json(),{error:'Sign-in unavailable'})
  for(const v of Object.values(Object.fromEntries(response.headers))) {
   assert.ok(![password,env.TRACKER_EMAIL,env.TRACKER_USER_ID,auth.access_token,auth.refresh_token].some(x=>v.includes(x)))
  }
 }
 return {response,calls}
}
test('owner receives a normal session only after an atomic admission and Auth',async()=>{
 const {response,calls}=await run({opts:{headers:{...headers,Authorization:'untrusted','Sb-Forwarded-For':'invalid'}}})
 assert.deepEqual(await response.json(),auth)
 assert.equal(response.headers.get('access-control-allow-origin'),origin)
 assert.equal(response.headers.get('access-control-allow-credentials'),null)
 assert.equal(calls.length,2)
 assert.equal(calls[0].url,env.SUPABASE_URL+'/rest/v1/rpc/tracker_login_slot')
 assert.equal(calls[0].body,'{}')
 assert.equal(calls[1].url,env.SUPABASE_URL+'/auth/v1/token?grant_type=password')
 assert.deepEqual(JSON.parse(calls[1].body),{email:env.TRACKER_EMAIL,password})
 for(const c of calls){
  assert.deepEqual(c.headers,{apikey:env.TRACKER_PUBLISHABLE_KEY,'Content-Type':'application/json'})
  assert.equal(c.redirect,'error')
 }
})
test('CORS allows preflight only for exact configured origin',async()=>{
 const opts={method:'OPTIONS',headers:{origin,'access-control-request-method':'POST'},body:null}
 const result=await run({opts})
 assert.equal(result.response.status,204)
 assert.equal(result.calls.length,0)
 for(const o of ['',origin+'.invalid','null','http://example.invalid']){
  const {calls,response}=await run({opts:{headers:{...headers,origin:o}}})
  assert.equal(calls.length,0)
  assert.equal(response.status,403)
  assert.equal(response.headers.get('access-control-allow-origin'),null)
 }
})
test('missing or unsafe config never forwards credentials',async()=>{
 for(const values of [...Object.keys(env).map(k=>({[k]:''})),{TRACKER_PUBLISHABLE_KEY:'not-publishable'},
   {SUPABASE_URL:'https://untrusted.invalid'},{TRACKER_ORIGIN:'*'},{TRACKER_USER_ID:'wrong'}]){
  const {response,calls}=await run({values})
  assert.equal(response.ok,false)
  assert.equal(calls.length,0)
 }
})
test('rejects identity overrides, oversize input, invalid methods and content type',async()=>{
 for(const opts of [{method:'GET',body:null},{headers:{...headers,apikey:'different'}},
  {headers:{...headers,'content-type':'text/plain'}},...['{','null','{}','{"password":1}',
   JSON.stringify({password,email:env.TRACKER_EMAIL}),JSON.stringify({password:'x'.repeat(5000)})].map(body=>({body}))]){
  const {response,calls}=await run({opts})
  assert.equal(response.ok,false)
  assert.equal(calls.length,0)
 }
 assert.equal((await run({path:'?x=1'})).calls.length,0)
})
test('denied, failed or malformed admission never reaches Auth',async()=>{
 for(const gate of [false,null,1,'true',{},new Response('bad'),new Response('',{status:403}),new Error(password)]){
  const {response,calls}=await run({responses:[gate]})
  assert.equal(response.status,gate===false?429:503)
  assert.equal(calls.length,1)
 }
})
test('upstream errors and malformed or mismatched sessions disclose nothing',async()=>{
 for(const reply of [new Error(env.TRACKER_EMAIL),new Response('bad'),{...auth,error:password},
  {...auth,user:{...auth.user,id:'wrong'}},{...auth,user:{...auth.user,email:'different@example.invalid'}},
  {...auth,user:{...auth.user,factors:[{status:'verified'}]}},{...auth,expires_at:1},{...auth,refresh_token:null},
  ...[400,401,429,500].map(status=>Response.json(auth,{status,headers:{'set-cookie':password}}))]){
  const {response}=await run({responses:[true,reply]})
  assert.equal(response.ok,false)
  if(reply.status===429)assert.equal(response.status,429)
 }
})
test('client signs in via function then sends user JWT directly to RLS and logout',async()=>{
 const config={url:env.SUPABASE_URL,publishableKey:env.TRACKER_PUBLISHABLE_KEY}
 const routes=[]
 const client=await connect(password,config,async(url,options)=>{
  routes.push(url)
  if(url===endpoint){
   assert.deepEqual(JSON.parse(options.body),{password})
   return (await run({opts:{...options,headers:{...options.headers,origin}}})).response
  }
  assert.equal(options.headers.Authorization,'Bearer '+auth.access_token)
  return Response.json([{revision:1,payload:initial()}])
 })
 assert.equal((await client.read()).revision,1)
 await client.close()
 assert.deepEqual(routes,[endpoint,config.url+'/rest/v1/protein_logs?user_id=eq.'+auth.user.id,config.url+'/auth/v1/logout?scope=local'])
})
