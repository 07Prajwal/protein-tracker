export const initial=()=>({target:100,entries:[],foods:[
 ['Whole eggs','eggs',3,18],['Milk','ml',250,8],['Chicken breast (raw, boneless)','g',200,45],
 ['Cooked rice','cup',1,4],['Regular curd','g',200,7],['Cooked lentils','cup',1,16],['Chapati','medium',2,6]
].map(([name,unit,size,grams],i)=>({id:String(i),name,unit,size,grams}))})
export const protein=({grams,size},qty)=>grams*qty/size
export const round=n=>Math.round(n*1e6)/1e6
export const total=(data,date)=>round(data.entries.filter(e=>e.date===date).reduce((n,e)=>n+protein(e.food,e.qty),0))
export const key=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
export function move(d,months=0,days=0){
 const y=d.getFullYear(),m=d.getMonth()+months
 return new Date(y,m,Math.min(d.getDate(),new Date(y,m+1,0).getDate())+days)
}
export const month=d=>Array.from({length:new Date(d.getFullYear(),d.getMonth()+1,0).getDate()},(_,i)=>new Date(d.getFullYear(),d.getMonth(),i+1))
const positive=n=>Number.isFinite(n)&&n>0&&n<=1e7
const string=s=>typeof s==='string'&&s.trim().length>0
const food=f=>string(f.id)&&string(f.name)&&string(f.unit)&&positive(f.size)&&positive(f.grams)
export function validate(d){
 for(const list of [d.foods,d.entries])if(!Array.isArray(list)||new Set(list.map(v=>v.id)).size!==list.length)throw Error("Invalid or duplicate records")
 if(!positive(d.target)||!d.foods.every(food)||!d.entries.every(e=>food(e.food)&&positive(e.qty)&&string(e.id)&&/^\d{4}-\d\d-\d\d$/.test(e.date)))throw Error('Invalid tracker data')
 return d
}
