// Standalone Supabase Edge Function. No client imports or privileged keys.
type Env = (name: string) => string | undefined
type Send = (url: string, options: RequestInit) => Promise<Response>

async function passwordFrom(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(4096)
  let offset = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) {
        await reader.cancel()
        return null
      }
      bytes.set(value, offset)
      offset += value.length
    }
    const input = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0,offset)))
    if (!input || Object.keys(input).length !== 1 || typeof input.password !== 'string' ||
        !input.password.length || input.password.length > 1024) return null
    return input.password
  } catch {
    return null
  }
}

export async function login(request: Request, env: Env, send: Send = fetch): Promise<Response> {
  const headers = new Headers({
    'Cache-Control':'private, no-store',
    'Vary':'Origin',
    'X-Content-Type-Options':'nosniff'
  })
  const fail = (status: number) => Response.json({error:'Sign-in unavailable'}, {status,headers})
  try {
    const origin = env('TRACKER_ORIGIN')
    if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin ||
        request.headers.get('origin') !== origin) return fail(403)
    headers.set('Access-Control-Allow-Origin',origin)
    headers.set('Access-Control-Allow-Methods','POST')
    headers.set('Access-Control-Allow-Headers','apikey, content-type')
    const path = new URL(request.url)
    if (path.search || !path.pathname.endsWith('/tracker-login')) return fail(400)
    if (request.method === 'OPTIONS') {
      if (request.headers.get('access-control-request-method') !== 'POST') return fail(405)
      return new Response(null,{status:204,headers})
    }
    if (request.method !== 'POST') return fail(405)
    const url = env('SUPABASE_URL')
    const apikey = env('TRACKER_PUBLISHABLE_KEY')
    const email = env('TRACKER_EMAIL')
    const uid = env('TRACKER_USER_ID')
    if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ||
        !apikey || !/^sb_publishable_[\w-]+$/.test(apikey) ||
        !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
        !uid || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uid)) return fail(503)
    if (request.headers.get('apikey') !== apikey) return fail(403)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return fail(415)
    const password = await passwordFrom(request)
    if (password === null) return fail(400)

    // Fixed endpoints, headers and timeouts. Never forward caller-supplied identity or IP.
    const post = (route: string, body: object) => send(url+route, {
      method:'POST', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(5500),
      headers:{apikey,'Content-Type':'application/json'},
      body:JSON.stringify(body)
    })
    const gate = await post('/rest/v1/rpc/tracker_login_slot',{})
    if (gate.status !== 200) return fail(503)
    const allowed = await gate.json()
    if (allowed !== true) return fail(allowed === false ? 429 : 503)

    const auth = await post('/auth/v1/token?grant_type=password',{email,password})
    if (auth.status === 429) return fail(429)
    if (auth.status !== 200) return fail(auth.status >= 500 ? 503 : 401)
    const session = await auth.json()
    const {user,access_token,refresh_token,token_type,expires_at,expires_in} = session
    if (session.error || user?.id !== uid || user.email?.toLowerCase() !== email.toLowerCase() ||
        user.is_anonymous === true || user.factors?.some((f: {status:string}) => f.status === 'verified') ||
        typeof access_token !== 'string' || !access_token ||
        typeof refresh_token !== 'string' || !refresh_token ||
        token_type !== 'bearer' || !Number.isSafeInteger(expires_at) || expires_at <= Date.now()/1000 ||
        !Number.isFinite(expires_in) || expires_in <= 0) return fail(401)

    // Only the authenticated, pinned owner receives a standard Auth session.
    return Response.json({user,access_token,refresh_token,token_type,expires_at,expires_in},{headers})
  } catch {
    // Auth errors and exception messages may include credentials or account details.
    return fail(503)
  }
}

if (typeof Deno !== 'undefined') {
  Deno.serve((request: Request) => login(request, name => Deno.env.get(name)))
}
