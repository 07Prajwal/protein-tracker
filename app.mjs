import {initial,key,move,month,total,protein,validate} from './model.mjs'
import {configured,connect} from './sync.mjs'
const $=s=>document.querySelector(s), main=$('main'), dialog=$('dialog'), form=$('form')
const storage='protein.tracker.v1'
let raw, state, date=new Date(), library=false
try{
 raw=localStorage.getItem(storage)
 state=raw?JSON.parse(raw):{data:initial(),revision:0}
 validate(state.data)
}catch{
 main.textContent='Cannot load local data. Check browser storage before reloading.'
 throw Error('Storage unavailable')
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=n=>+n.toFixed(3)
const label=(d,options)=>d.toLocaleDateString('en-US',options)
const arrow=(action,dir,unit)=>`<button data-action="${action}" aria-label="${dir?'Next':'Previous'} ${unit}" class="arrow">${dir?'›':'‹'}</button>`
function save(next){
 try{
  validate(next.data)
  if(localStorage.getItem(storage)!==raw)throw Error()
  const value=JSON.stringify(next)
  localStorage.setItem(storage,value)
  raw=value
  state=next
 }catch{alert('Not saved. Check storage space or reload to see changes from another tab.');return}
 dialog.close()
 render()
}
function change(fn){
 const data=structuredClone(state.data)
 fn(data)
 save({...state,data,dirty:true})
}
function render(){
 const {data,dirty,revision}=state
 $('#sync').textContent=revision?(dirty?'Unsynced':'Saved · v'+revision):configured?'Sync · local':'Local only'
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
 const select=$('select'),qty=$('input')
 function preview(){
  const f=options[select.value]
  $('#unit').textContent='('+f.unit+')'
  $('output').textContent='Estimated protein · '+(qty.validity.valid?fmt(protein(f,+qty.value)):'—')+' g'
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
$('#daily').onclick=()=>{library=false;render()}
$('#foods').onclick=()=>{library=true;render()}
$('#sync').onclick=()=>{
 if(!configured)return modal('Local only','<p>Saved in this browser. To enable manual Supabase sync, follow the README and set config.mjs.</p>')
 modal('Manual sync',`<p>Use your tracker account. This browser keeps a local copy after sync.</p>
 <label>Email<input name="email" type="email" autocomplete="username" required></label>
 <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
 <label>Action<select name="action"><option>Download</option><option>Upload</option></select></label><output></output>`,'Continue',async v=>{
 const button=form.querySelector('.blue'),message=$('output')
 button.disabled=true
 form.elements.password.value=''
 message.textContent='Checking cloud version…'
 try{
  const cloud=await connect(v.email,v.password)
  if(state.owner&&state.owner!==cloud.owner)throw Error('This browser is linked to another account.')
  const row=await cloud.read()
  if(!dialog.open||!button.isConnected)return
  const rev=row?.revision??0
  let data=state.data,revision=rev
  if(v.action==='Upload'){
   if(rev!==state.revision)throw Error('Versions differ. Preserve local edits before downloading the cloud copy.')
   if(!confirm('Upload all local data to '+v.email+' and replace cloud version '+rev+'?'))return dialog.close()
   const previous=raw
   await cloud.write(data,rev)
   if(previous!==raw||!button.isConnected)return alert("Upload completed. Local changes kept. Check cloud version.")
   revision++
  }else{
   if(!row)throw Error('No cloud copy yet. Upload from your first device.')
   data=validate(row.payload)
   if(!confirm('Replace ALL local data including unsynced changes with '+v.email+' version '+rev+'?'))return dialog.close()
  }
  save({data,revision,owner:cloud.owner,dirty:false})
 }catch(error){message.textContent=error.message}
 finally{button.disabled=false}
 })
}
render()
