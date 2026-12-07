import { Hono } from 'hono'
import {timingSafeEqual,createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {Fault,source,uuid,objectRef,count} from './core.ts'
import {rpc} from './rpc.ts'
const digest=(s:string)=>createHash('sha256').update(s).digest()
export function build(jobs:any,key:string,origin:string){
  if(!key||key.length<32)throw Error('Set a personal COURSEPACK_KEY of at least 32 characters.')
  const app=new Hono(), token=digest('Bearer '+key)
  app.onError((e,c)=>c.json({error:e instanceof Fault?e.message:'Service unavailable.'},e instanceof Fault?e.status as any:503))
  app.use('*',async(c,next)=>{
    c.header('Referrer-Policy','no-referrer');c.header('X-Content-Type-Options','nosniff')
    c.header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    const path=c.req.path
    if(path.startsWith('/api/')||path==='/mcp'){
      c.header('Cache-Control','no-store')
      const src=c.req.header('origin')
      if(src&&src!==origin)throw new Fault(403,'Unexpected browser origin.')
      if(!timingSafeEqual(token,digest(c.req.header('Authorization')||'')))throw new Fault(401,'Enter your workspace key.')
      if(c.req.method==='POST'&&!c.req.header('content-type')?.toLowerCase().startsWith('application/json'))throw new Fault(415,'Send application/json.')
    }
    await next()
  })
  const body=async(c:any)=>{try{const v=await c.req.json();if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v}catch{throw new Fault(400,'Invalid JSON object.')}}
  app.get('/healthz',(c)=>c.json({ok:true}))
  app.get('/api/v1/jobs',async c=>c.json(await jobs.list()))
  app.post('/api/v1/jobs',async c=>c.json(await jobs.create(source((await body(c)).url).url),201))
  app.get('/api/v1/jobs/:id',async c=>c.json(await jobs.get(uuid(c.req.param('id')))))
  app.post('/api/v1/worker/claim',async c=>c.json({job:await jobs.claim()}))
  app.post('/api/v1/worker/:id/:action',async c=>{
    const b=await body(c),key=uuid(c.req.param('id')),lease=uuid(b.lease),action=c.req.param('action')
    if(action==='heartbeat')return c.json(await jobs.change(key,lease))
    if(action!=='finish')throw new Fault(404,'Unknown action.')
    if(b.status!=='done'&&b.status!=='failed')throw new Fault(400,'Invalid status.')
    const ok=b.status==='done'
    if(ok&&count(b.files)<1)throw new Fault(400,'An archive requires at least one file.')
    if(b.link_box!=null && (typeof b.link_box!=='string'||!/^[\w-]{16}\.[\w-]{64,800}$/.test(b.link_box)))throw new Fault(400,'Invalid encrypted link.')
    return c.json(await jobs.change(key,lease,{status:b.status,link_box:ok?b.link_box??null:null,object_ref:ok?objectRef(b.object_ref):null,files:ok?count(b.files):0,skipped:ok?count(b.skipped):0,message:ok?null:'Worker could not finish. See its local log.'}))
  })
  app.post('/mcp',async c=>{let msg;try{msg=await c.req.json()}catch{return c.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
    const result=await rpc(msg,jobs);return result?c.json(result):c.body(null,202)})
  app.get('/mcp',c=>c.body(null,405))
  const pages:Record<string,string>={'index.html':'text/html','help.html':'text/html','style.css':'text/css','app.js':'text/javascript','sw.js':'text/javascript','manifest.webmanifest':'application/manifest+json','icon.svg':'image/svg+xml','icon-192.png':'image/png','icon-512.png':'image/png'}
  for(const [name,type] of Object.entries(pages))app.get(name==='index.html'?'/':'/'+name,async c=>{
    c.header('Content-Type',type);c.header('Cache-Control','no-cache')
    return c.body(await readFile(new URL('../web/'+name,import.meta.url)) as any)
  })
  return app
}
