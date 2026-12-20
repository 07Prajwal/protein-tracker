import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,validate,key,month,move,total,protein} from './model.mjs'
import {connect} from './sync.mjs'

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
test('failed authentication prevents data access',async()=>{
 await assert.rejects(connect('','',async()=>({ok:false})),/Sign-in failed/)
})
test('upload inserts once and uses conditional updates',async()=>{
 const calls=[]
 const replies=[{user:{id:'test'},access_token:'mock'},[],[{}],[]]
 const client=await connect('','',async(path,options)=>{
  calls.push([path,options])
  return {ok:true,json:async()=>replies.shift()}
 })
 assert.equal(await client.read(),undefined)
 await client.write(initial(),0)
 assert.equal(calls[2][1].method,'POST')
 await assert.rejects(client.write(initial(),1),/unconfirmed/)
 assert.match(calls[3][0],/user_id=eq.test&revision=eq.1/)
 assert.equal(calls[3][1].method,'PATCH')
 assert.equal(JSON.parse(calls[3][1].body).revision,2)
})

test('Pages assets and module imports resolve under the project path',async()=>{
 const {readFile}=await import('node:fs/promises')
 const base=new URL('https://07prajwal.github.io/protein-tracker/')
 const seen=new Set()
 async function visit(url){
  assert.ok(url.href.startsWith(base.href),'Asset outside project')
  const file=url.pathname.slice(base.pathname.length)
  if(seen.has(file))return
  seen.add(file)
  const source=await readFile(new URL(file,import.meta.url),'utf8')
  const links=file.endsWith('.html')?/\b(?:src|href)=["']([^"']+)["']/g:/\bfrom\s*["']([^"']+)["']/g
  for(const [,path] of source.matchAll(links))await visit(new URL(path,url))
 }
 await visit(new URL('index.html',base))
 assert.deepEqual([...seen].sort(),['app.mjs','config.mjs','index.html','model.mjs','style.css','sync.mjs'])
})
