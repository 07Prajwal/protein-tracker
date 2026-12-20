import {key,move,month,total,protein,validate} from './model.mjs?v=gate-2'
import * as config from './config.mjs?v=gate-2'
import {isConfigured,connect,plan,seal,restore,queueKey,SessionEnded,Retry,equal} from './sync.mjs?v=gate-2'
const configured=isConfigured(config)
const $=s=>document.querySelector(s), main=$('main'), dialog=$('dialog'), form=$('dialog form')
const storage='protein.tracker.v1'
let raw,state,cloud,encryption,salt,date=new Date(),library=false
let ready=false,busy=false,saving=false,blocked=false,again=false
function status(text){
 $('#status').textContent=text
 $('#status').dataset.kind=text.startsWith('Synced')?'ok':text.startsWith('Syncing')?'busy':'attention'
}
const pending=()=>state?.dirty?' · Pending on this device':''
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=n=>+n.toFixed(3)
const label=(d,options)=>d.toLocaleDateString('en-US',options)
const arrow=(action,dir,unit)=>`<button data-action="${action}" aria-label="${dir?'Next':'Previous'} ${unit}" class="arrow">${dir?'›':'‹'}</button>`
async function commit(next){
 saving=true
 dialog.inert=true
 main.inert=true
 $('#sync').disabled=true
 try{
  validate(next.data)
  const value=next.dirty?await seal(next,encryption,salt):null
  await navigator.locks.request(storage,()=>{
   if(localStorage.getItem(storage)!==raw){
    blocked=true
    throw Error('Another tab changed this tracker. Reload before editing.')
   }
   if(value===null)localStorage.removeItem(storage)
   else localStorage.setItem(storage,value)
   raw=value
   state=next
  })
 }finally{
  saving=false
  dialog.inert=false
  main.inert=blocked
  $('#sync').disabled=false
 }
}
async function change(fn){
 if(saving||blocked)return
 const data=structuredClone(state.data)
 fn(data)
 try{
  await commit({...state,data,dirty:true})
  dialog.close()
  render()
  status(conflict?'Conflict · Saved locally. Tap to review.':'Saved locally · Sync pending')
  sync()
 }catch{alert(blocked?'Another tab changed this tracker. Reload.':'Edit not saved. Check storage and input values.')}
}
function render(){
 const {data}=state
 $('#daily').classList.toggle('active',!library)
 $('#foods').classList.toggle('active',library)
 if(library){
  main.innerHTML=`<div class="bar"><h1>Food reference</h1><button class="blue" data-action="newFood">＋ Add food</button></div>
  <p>Editable estimates · Changes apply to new entries.</p><section>${data.foods.map((f,i)=>row(f,f.size,i,true)).join('')||'Add a food to start logging.'}</section>`
  return
 }
 const day=key(date), goal=data.target, sum=total(data,day), met=sum>=goal
 const pct=Math.min(100,Math.floor(sum/goal*100))
 const days=month(date), today=key(new Date())
 const entries=data.entries.map((e,i)=>e.date===day?row(e.food,e.qty,i,false):'').join('')
 main.innerHTML=`<div class="bar heading"><h1>${today===day?'Today':label(date,{weekday:'long'})}<small>${label(date,{month:'long',day:'numeric',year:'numeric'})}</small></h1>
 <div class="controls">${arrow('prev',0,'day')}<button data-action="today">Today</button>${arrow('next',1,'day')}</div></div>
 <div class="grid"><div>
 <section class="hero ${met?'met':''}"><div><b>Daily protein</b><div class="amount">${fmt(sum)} g <span>/ ${goal} g</span></div>
 <div>${met?'✓ Target reached · 0 g remaining':fmt(goal-sum)+' g remaining'}</div>
 <button data-action="target">Edit target</button></div>
 <div class="ring" style="--pct:${pct}%"><strong>${pct}%</strong></div></section>
 <section class="log"><div class="bar"><h2>Food log</h2><button class="blue" data-action="add">＋ Add entry</button></div>
 ${entries||'<div class="empty"><div class="bowl"></div><b>No entries yet</b><small>Add your first food to track protein.</small></div>'}</section></div>
 <section class="calendar"><div class="bar"><h2>${label(date,{month:'long',year:'numeric'})}</h2><div>${arrow('back',0,'month')}${arrow('forward',1,'month')}</div></div>
 <div class="days">${'SMTWTFS'.split('').map(c=>'<b>'+c+'</b>').join('')}${'<i></i>'.repeat(days[0].getDay())}
 ${days.map(d=>{
 const k=key(d),g=total(data,k)
 return `<button data-action="day" aria-label="${k}, ${fmt(g)} g" aria-pressed="${k===day}" class="${g>=goal?'done':g?'some':''} ${k===today?'now':''}">${d.getDate()}</button>`
 }).join('')}</div><footer><span class="some">In progress</span><span class="done">Target met</span></footer></section></div>`
}
function row(f,q,i,isFood){
 return `<div class="row"><div><b>${esc(f.name)}</b><small>${q} ${esc(f.unit)}</small></div><b>${fmt(protein(f,q))} g</b><button data-action="${isFood?'food':'entry'}" data-index="${i}">Edit</button></div>`
}
function modal(title,body,submit,handler,remove){
 form.innerHTML=`<div class="bar"><h2>${title}</h2><button type="button" aria-label="Close">×</button></div>${body}
 ${submit?'<button class="blue">'+submit+'</button>':''}${remove?'<button type="button" class="danger">Delete</button>':''}`
 form.querySelector('button').onclick=()=>dialog.close()
 if(remove)$('.danger').onclick=()=>{if(confirm('Delete this item? Saved food estimates in other entries will stay unchanged.'))remove()}
 form.onsubmit=e=>{e.preventDefault();handler?.(Object.fromEntries(new FormData(form)))}
 dialog.showModal()
}
const num=(name,title,value)=>`<label>${title}<input name="${name}" type="number" inputmode="decimal" step="any" min="0.000001" max="10000000" required value="${value}"></label>`
function editFood(i){
 const f=state.data.foods[i]
 modal(f?'Edit food':'Add food',`<p>Editable protein estimate</p>
 <label>Food name<input required pattern=".*\\S.*" maxlength="80" name="name" value="${esc(f?.name||'')}"></label>
 <label>Unit (eggs, ml, g, cup…)<input required pattern=".*\\S.*" maxlength="24" name="unit" value="${esc(f?.unit||'')}"></label>
 ${num('size','Reference quantity',f?.size??1)}${num('grams','Protein in that quantity (g)',f?.grams??'')}`,
 'Save food',v=>change(d=>{d.foods[i??d.foods.length]={id:f?.id??crypto.randomUUID(),name:v.name.trim(),unit:v.unit.trim(),size:+v.size,grams:+v.grams}}),
 f&&(()=>change(d=>d.foods.splice(i,1))))
}
function entry(i){
 const e=state.data.entries[i]
 const options=e?[e.food,...state.data.foods]:state.data.foods
 if(!options.length)return editFood()
 modal(e?'Edit entry':'Add entry',`<label>Food<select name="food">${options.map((f,j)=>`<option value="${j}">${esc(f.name)}${e&&!j?' (saved estimate)':''}</option>`).join('')}</select></label>
 ${num('qty','Quantity <span id="unit"></span>',e?.qty??options[0].size)}<output></output>`,
 'Save entry',v=>change(d=>{d.entries[i??d.entries.length]={id:e?.id??crypto.randomUUID(),date:key(date),food:options[v.food],qty:+v.qty}}),
 e&&(()=>change(d=>d.entries.splice(i,1))))
 const select=$('select'),qty=$('dialog input')
 function preview(){
  const f=options[select.value]
  $('#unit').textContent='('+f.unit+')'
  $('dialog output').textContent='Estimated protein · '+(qty.validity.valid?fmt(protein(f,+qty.value)):'—')+' g'
 }
 select.onchange=()=>{qty.value=options[select.value].size;preview()}
 qty.oninput=preview
 preview()
}
const actions={prev:()=>date=move(date,0,-1),next:()=>date=move(date,0,1),today:()=>date=new Date(),
 back:()=>date=move(date,-1),forward:()=>date=move(date,1),day:b=>date.setDate(+b.textContent),
 target:()=>modal('Daily target',num('goal','Protein for every day (g)',state.data.target),'Save target',v=>change(d=>d.target=+v.goal)),
 add:()=>entry(),entry:b=>entry(+b.dataset.index),newFood:()=>editFood(),food:b=>editFood(+b.dataset.index)}
main.onclick=e=>{
 const b=e.target.closest('[data-action]')
 if(b){actions[b.dataset.action](b);render()}
}
$('#daily').onclick=()=>{if(ready&&!blocked){library=false;render()}}
$('#foods').onclick=()=>{if(ready&&!blocked){library=true;render()}}
function lock(reason=''){
 if(saving)return
 blocked=true
 ready=false
 cloud?.close()
 cloud=null
 state=encryption=raw=null
 dialog.close()
 form.replaceChildren()
 form.onsubmit=null
 library=false
 main.replaceChildren()
 document.body.classList.add('locked')
 $('#notice').textContent=reason
 loginButton.textContent='Unlock'
 loginButton.disabled=false
 $('#secret').disabled=false
 status('')
}
$('#sync').onclick=()=>lock()
window.addEventListener('pagehide',()=>{if(!saving)lock()})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
window.addEventListener('storage',event=>{
 if(ready&&cloud&&(event.key===storage||!event.key)&&localStorage.getItem(storage)!==raw){
  blocked=true
  main.inert=true
  status('Another tab changed the local copy. Reload to continue.')
 }
})

function reveal(){
 document.body.classList.remove('locked')
 main.inert=false
 render()
}
function resolve(row,result){
 const choices=new Map()
 function detail(value){
  if(value===undefined)return 'Deleted'
  if(typeof value==='number')return value+' g'
  if(value.food)return value.date+' · '+value.food.name+' · '+value.qty+' '+value.food.unit+' · '+fmt(protein(value.food,value.qty))+' g protein'
  if(value.name)return value.name+' · '+value.size+' '+value.unit+' · '+value.grams+' g protein'
  return JSON.stringify(value,null,2)
 }
 const fields=result.conflicts.map(({key,mine,theirs},i)=>
  `<fieldset><legend>${esc(key.split('/')[0])}</legend>
   <label><input type="radio" name="c${i}" value="local" required> This device</label><pre>${esc(detail(mine))}</pre>
   <label><input type="radio" name="c${i}" value="remote"> Cloud</label><pre>${esc(detail(theirs))}</pre></fieldset>`).join('')
 status('Conflict · Both copies kept. Tap to review.')
 modal('Resolve changes','<p>Choose which version to keep for each conflict. Other changes merge automatically. Closing keeps both copies pending.</p>'+fields,
 'Apply choices and sync',async values=>{
  if(blocked||saving)return
  result.conflicts.forEach(({key},i)=>choices.set(key,values['c'+i]))
  const selected=plan(state,row,choices)
  try{
   await commit({owner:cloud.owner,revision:row.revision,base:row.payload,data:selected.data,dirty:selected.dirty})
   conflict=false
   dialog.close()
   render()
   sync()
  }catch{alert('Could not save choices. Check storage or reload.')}
 })
}
let conflict=false
$('#status').onclick=()=>{if(!dialog.open){conflict=false;sync()}}
async function sync(){
 if(!ready||!cloud||blocked||conflict)return
 if(busy||saving){again=true;return}
 if(dialog.open){again=true;return}
 const active=cloud
 busy=true
 again=false
 if(!navigator.onLine)status('Offline'+pending())
 else if(state?.dirty)status('Syncing…'+pending())
 const stale=()=>active!==cloud||blocked||saving||dialog.open
 try{
  const row=await active.read()
  if(stale()){again=true;return}
  const result=plan(state,row)
  if(result.conflicts.length){
   // Migrate a pending legacy record before displaying a conflict.
   if(raw&&!JSON.parse(raw).encrypted)await commit({...state,owner:active.owner,dirty:true})
   conflict=true
   reveal()
   resolve(row,result)
   return
  }
  const next={owner:active.owner,revision:row.revision,base:row.payload,data:result.data,dirty:result.dirty}
  if(result.dirty)next.attempt=result.data
  if(!equal(next,state)||(!result.dirty&&raw)||document.body.classList.contains('locked')){
   await commit(next)
   reveal()
  }
  if(result.dirty){
   status('Syncing… · Pending on this device')
   const sent=state
   const saved=await active.write(result.data,row.revision)
   if(stale()||state!==sent){again=true;return}
   await commit({owner:active.owner,data:saved.payload,base:saved.payload,revision:saved.revision,dirty:false})
  }
  status('Synced · v'+state.revision)
 }catch(e){
  if(active!==cloud)return
  if(blocked){lock('Tracker changed in another tab. Reload to continue.');return}
  if(e instanceof SessionEnded){if(saving){again=true;return}lock('Session ended. Unlock again to resume sync.');return}
  if(e instanceof Retry){status('Cloud changed · Rechecking…');setTimeout(sync,500);return}
  const message=!navigator.onLine?'Offline':e.name==='QuotaExceededError'?'Storage full':e.name==='Error'?e.message:'Cannot process cloud data.'
  if(document.body.classList.contains('locked'))lock(message+' Unlock again to retry.')
  else status(message+pending()+(blocked?'':' · Retrying automatically'))
 }finally{
  busy=false
  if(again&&!saving&&!dialog.open&&!blocked&&!conflict)queueMicrotask(sync)
 }
}
const login=$('#login')
const loginButton=$('#login button')
login.onsubmit=async event=>{
 event.preventDefault()
 if(busy){$('#notice').textContent='Finishing previous session. Try again shortly.';return}
 if(!configured||cloud||loginButton.disabled)return
 loginButton.disabled=true
 loginButton.textContent='Verifying…'
 $('#secret').disabled=true
 $('#notice').textContent='Verifying…'
 let password=$('#secret').value
 $('#secret').value=''
 try{
  cloud=await connect(password,config)
  blocked=conflict=false
  raw=localStorage.getItem(storage)
  const record=raw?JSON.parse(raw):null
  salt=record?.salt??[...crypto.getRandomValues(new Uint8Array(16))]
  encryption=await queueKey(password,salt)
  password=null
  if(record){
   try{
    state=record.encrypted?await restore(record,encryption,cloud.owner):record
    validate(state.data)
    if(state.owner&&state.owner!==cloud.owner)throw Error()
    if(!Number.isSafeInteger(state.revision)||state.revision<0)throw Error()
   }catch{throw Error('Cannot open the previous copy. Check account or password changes. Local data retained.')}
   if(!record.encrypted){
    // Keep the legacy copy until we have successfully read the matching row.
    state.dirty=Boolean(state.dirty||!state.owner)
   }else{
    reveal()
    status('Resuming pending changes…')
   }
  }
  ready=true
  $('#notice').textContent='Loading tracker…'
  await sync()
 }catch(e){lock(e instanceof SyntaxError?'Cannot read local data. Existing copy retained.':e.message)}
 finally{password=null}
}
setInterval(sync,20000)
window.addEventListener('online',sync)
window.addEventListener('offline',()=>{if(cloud&&!conflict)status('Offline'+pending())})
window.addEventListener('focus',sync)
dialog.addEventListener('close',()=>{if(again&&!busy)sync()})

// Keep the HTML gate inert until the complete module graph and handlers are ready.
if(!configured||!navigator.locks?.request||!crypto.subtle||!globalThis.AbortSignal?.timeout){
 loginButton.textContent='Unavailable'
 $('#notice').textContent=!configured?'Check the Supabase project URL and publishable key. See README.':'Use a current browser over HTTPS with Web Locks and Web Crypto enabled.'
}else{
 $('#notice').textContent=''
 $('#secret').disabled=false
 loginButton.textContent='Unlock'
 loginButton.disabled=false
}
