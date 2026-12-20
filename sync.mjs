import {url,publishableKey} from './config.mjs'
export const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)&&publishableKey.startsWith('sb_publishable_')
export async function connect(email,password,request=fetch){
 const headers={apikey:publishableKey,'Content-Type':'application/json'}
 const auth=await request(url+'/auth/v1/token?grant_type=password',{method:'POST',headers,body:JSON.stringify({email,password})})
 if(!auth.ok)throw Error('Sign-in failed. Check your credentials and setup.')
 const {access_token,user}=await auth.json()
 headers.Authorization='Bearer '+access_token
 const table=url+'/rest/v1/protein_logs'
 const filter='?user_id=eq.'+encodeURIComponent(user.id)
 return {
  owner:url+'/'+user.id,
  async read(){
   const response=await request(table+filter,{headers})
   if(!response.ok)throw Error('Cannot read cloud data. Check setup or sign in again.')
   return (await response.json())[0]
  },
  async write(payload,revision){
   const response=await request(table+(revision?filter+'&revision=eq.'+revision:''),{
    method:revision?'PATCH':'POST',headers:{...headers,Prefer:'return=representation'},
    body:JSON.stringify({user_id:user.id,payload,revision:revision+1})})
   if(!response.ok||!(await response.json()).length)throw Error('Upload unconfirmed. Check cloud version before retrying.')
  }
 }
}
