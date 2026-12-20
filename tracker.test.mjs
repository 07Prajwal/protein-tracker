import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,validate,key,month,move,total,protein} from './model.mjs'
import {connect,plan,queueKey,seal,restore,Retry,SessionEnded} from './sync.mjs'

test('all seven portions scale in their units',()=>{
 const d=initial()
 assert.equal(d.target,100)
 assert.deepEqual(d.foods.map(f=>f.unit),['eggs','ml','g','cup','g','cup','medium'])
 assert.deepEqual(d.foods.map((f,i)=>protein(f,[2,125,100,1.5,50,.5,1][i])),[12,4,22.5,6,1.75,8,3])
})
test('saved estimates survive reference changes, reload and deletion',()=>{
 let d=initial()
 const date='2026-12-31'
 d.entries=[2,3].map(qty=>({id:String(qty),date,qty,food:d.foods[0]}))
 d.foods.splice(0,1)
 d=validate(JSON.parse(JSON.stringify(d)))
 assert.equal(total(d,date),30)
 assert.equal(total(d,'2027-01-01'),0)
 d.entries.pop()
 d.entries[0].qty=1
 assert.equal(total(d,date),6)
 d.entries[0].qty=-1
 assert.throws(()=>validate(d))
})
test('December and date boundaries',()=>{
 const days=month(new Date(2026,11,20))
 assert.equal(days.length,31)
 assert.equal(key(days[30]),'2026-12-31')
 assert.equal(key(move(days[30],0,1)),'2027-01-01')
 assert.equal(key(move(days[30],2)),'2027-02-28')
 assert.equal(month(new Date(2024,1,1)).length,29)
})
test('Pages assets and module imports resolve under the project path',async()=>{
 const {readFile}=await import('node:fs/promises')
 const base=new URL('https://07prajwal.github.io/protein-tracker/')
 const seen=new Set()
 async function visit(url){
  assert.ok(url.href.startsWith(base.href),'Asset outside project')
  const file=url.pathname.slice(base.pathname.length)
  if(/\.(mjs|css)$/.test(file))assert.equal(url.search,'?v=gate-2','Stale asset URL: '+file)
  if(seen.has(file))return
  seen.add(file)
  if(file.endsWith('.png')){
   const png=await readFile(new URL(file,import.meta.url))
   const size=file==='apple-touch-icon.png'?180:Number(file.match(/\d+/)[0])
   assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[size,size])
   assert.equal(png[25],2,'Expected RGB without alpha')
   return
  }
  const source=await readFile(new URL(file,import.meta.url),'utf8')
  if(file==='site.webmanifest'){
   for(const icon of JSON.parse(source).icons){
    const size=icon.src.match(/\d+/)[0]
    assert.equal(icon.sizes,size+'x'+size)
    await visit(new URL(icon.src,url))
   }
   return
  }
  const links=file.endsWith('.html')?/\b(?:src|href)=["']([^"']+)["']/g:/\bfrom\s*["']([^"']+)["']/g
  for(const [,path] of source.matchAll(links))await visit(new URL(path,url))
 }
 await visit(new URL('index.html',base))
 assert.deepEqual([...seen].sort(),['app.mjs','apple-touch-icon.png','config.mjs','favicon-16.png',
  'favicon-192.png','favicon-32.png','favicon-512.png','favicon.svg','index.html','model.mjs',
  'site.webmanifest','style.css','sync.mjs'])
})

const config={url:'https://dummy.supabase.co',publishableKey:'sb_publishable_dummy'}
const session={expires_at:4102444800,user:{id:'fixture'},access_token:'mock',refresh_token:'mock'}
function mock(...responses){
 const calls=[]
 const request=async(path,options)=>{
  calls.push({path,method:options.method,body:options.body})
  const response=responses.shift()
  if(response instanceof Error)throw response
  return typeof response==='number'?new Response(null,{status:response}):Response.json(response)
 }
 return {calls,request}
}
const row=(payload=initial(),revision=1)=>({payload,revision})
const local=(data,base=initial())=>({data,revision:1,dirty:true,base})
const withTarget=target=>({...initial(),target})

test('failed authentication cannot access data',async()=>{
 const {request,calls}=mock(400)
 await assert.rejects(connect('',config,request),SessionEnded)
 assert.equal(calls.length,1)
 assert.ok(calls[0].path.endsWith('/functions/v1/tracker-login'))
 assert.deepEqual(JSON.parse(calls[0].body),{password:''})
})
test('session refresh preserves identity and renews before reading',async()=>{
 const {request,calls}=mock({...session,expires_at:1},session,[row()])
 const client=await connect('',config,request)
 assert.deepEqual(await client.read(),row())
 assert.match(calls[1].path,/grant_type=refresh_token/)
 assert.match(calls[2].path,/user_id=eq.fixture/)
})
test('wrong refresh identity stops before data access',async()=>{
 const {request}=mock({...session,expires_at:1},{...session,user:{id:'other'}})
 await assert.rejects((await connect('',config,request)).read(),SessionEnded)
})
test('missing row, expired token and network failure never initialize or upsert',async()=>{
 const {request,calls}=mock(session,[],401,new Error())
 const client=await connect('',config,request)
 await assert.rejects(client.read(),/existing tracker/)
 await assert.rejects(client.read(),SessionEnded)
 await assert.rejects(client.read(),/Cannot reach/)
 assert.ok(calls.slice(1).every(c=>!c.method))
})
test('writes conditionally patch owner and revision and detect stale updates',async()=>{
 const {request,calls}=mock(session,[],[row(initial(),2)])
 const client=await connect('',config,request)
 await assert.rejects(client.write(initial(),1),Retry)
 assert.equal((await client.write(initial(),1)).revision,2)
 assert.equal(calls[1].method,'PATCH')
 assert.match(calls[1].path,/user_id=eq.fixture&revision=eq.1$/)
 assert.deepEqual(JSON.parse(calls[1].body),row(initial(),2))
})
test('first login and clean legacy cache use the cloud without writing',()=>{
 const remote=row(withTarget(90),2)
 for(const state of [null,{data:initial(),revision:1,dirty:false}]){
  const result=plan(state,remote)
  assert.equal(result.data.target,90)
  assert.equal(result.dirty,false)
 }
})
test('legacy pending edits only assume a base when the revision is unchanged',()=>{
 const state={data:withTarget(89),revision:1,dirty:true}
 assert.equal(plan(state,row()).data.target,89)
 assert.equal(plan(state,row(withTarget(90),2)).conflicts.length,1)
})
test('independent additions and changes merge without mutating either input',()=>{
 const mine=withTarget(120), remote=initial()
 const entry={food:mine.foods[0],qty:2,date:'2026-12-31'}
 mine.entries.push({...entry,id:'a'})
 remote.entries.push({...entry,id:'b'})
 remote.foods.pop()
 const result=plan(local(mine),row(remote,2))
 assert.equal(result.conflicts.length,0)
 assert.equal(result.data.target,120)
 assert.equal(result.data.foods.length,6)
 assert.deepEqual(result.data.entries.map(v=>v.id),['b','a'])
 assert.equal(mine.entries.length,1)
 assert.equal(remote.entries.length,1)
})
test('concurrent edits and edit versus deletion require explicit choices',()=>{
 const mine=withTarget(90),remote=withTarget(110)
 mine.foods.shift()
 remote.foods[0].grams=20
 const result=plan(local(mine),row(remote,2))
 assert.equal(result.conflicts.length,2)
 const selected=plan(local(mine),row(remote,2),new Map([['Daily target','remote'],['foods/0','local']]))
 assert.equal(selected.conflicts.length,0)
 assert.equal(selected.data.target,110)
 assert.equal(selected.data.foods.length,6)
})
test('lost reply, undo while saving and late requests are reconciled',()=>{
 const attempt=withTarget(110)
 const replay={...local(attempt),attempt}
 assert.equal(plan(replay,row(attempt,2)).dirty,false)
 const undo={...replay,data:initial()}
 assert.equal(plan(undo,row()).dirty,true)
 const next=plan(undo,row(attempt,2))
 assert.equal(next.data.target,100)
 assert.equal(next.dirty,true)
 assert.equal(plan(undo,row(withTarget(130),3)).conflicts.length,1)
})
test('offline queue survives reload, rejects different keys, owner and tampering',async()=>{
 const salt=Array(16).fill(1)
 const key=await queueKey('fixture',salt)
 const state={...local(withTarget(95)),owner:'fixture'}
 const text=await seal(state,key,salt)
 assert.doesNotMatch(text,/target|Whole eggs|fixture/)
 const record=JSON.parse(text)
 assert.deepEqual(await restore(record,await queueKey('fixture',salt),'fixture'),state)
 await assert.rejects(restore(record,key,'other'))
 await assert.rejects(restore(record,await queueKey('other',salt),'fixture'))
 record.iv[0]^=1
 await assert.rejects(restore(record,key,'fixture'))
})
test('duplicate IDs and rollback are rejected',()=>{
 const d=initial()
 d.foods.push(d.foods[0])
 assert.throws(()=>validate(d))
 assert.throws(()=>plan({...local(initial()),revision:2},row()),/backwards/)
})
