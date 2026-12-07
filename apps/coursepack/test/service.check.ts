import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes,webcrypto} from 'node:crypto'
import {build} from '../src/app.ts'
import {source,id} from '../src/core.ts'
import {Jobs} from '../src/db.ts'
import {sealLink,readKey} from '../src/links.ts'
import {fixture} from './fixture.ts'
const origin='https://coursepack.pit.world',key='a'.repeat(48),home='https://learning.edx.org/course/course-v1:DelftX+MoDS1x+3T2026/home'
test('source normalization preserves literal + and strips unneeded query parameters',()=>{
  assert.equal(source(home.replaceAll('+','%2B')+'?utm_source=x').url,home)
  assert.throws(()=>source('$ yt-dlp '+home))
  assert.equal(source('https://youtu.be/abcdefghijk?t=1').url,'https://www.youtube.com/watch?v=abcdefghijk')
  assert.deepEqual(source('https://www.coursera.org/learn/machine-learning/home/week/1?x=1'),{kind:'coursera',label:'Coursera course machine-learning',url:'https://www.coursera.org/learn/machine-learning'})
  assert.deepEqual(source('https://udemy.com/course/python_basics-2/learn/lecture/1234'),{kind:'udemy',label:'Udemy course python_basics-2',url:'https://www.udemy.com/course/python_basics-2/'})
  assert.throws(()=>source('https://www.coursera.org/specializations/deep-learning'));assert.throws(()=>source('https://www.udemy.com/user/someone/'));assert.throws(()=>source('https://evil.udemy.com.example/course/x/'))
  assert.throws(()=>source('https://example.org/video.mp4'));assert.throws(()=>source('https://user:pw@learning.edx.org/test'))
})
test('personal API queue, claim, lease, finish, and private restore reference',async()=>{
  const app=build(fixture(),key,origin)
  const req=(path:string,data?:any)=>app.request(path,{method:data?'POST':'GET',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:data?JSON.stringify(data):undefined})
  assert.equal((await app.request('/api/v1/jobs')).status,401)
  assert.equal((await app.request('/api/v1/jobs',{headers:{authorization:'Bearer '+key,origin:'https://elsewhere.example'}})).status,403)
  const res=await req('/api/v1/jobs',{url:home});assert.equal(res.status,201);const j=await res.json()
  const {job}=await (await req('/api/v1/worker/claim',{})).json();assert.equal(job.id,j.id)
  assert.equal((await (await req('/api/v1/worker/claim',{})).json()).job,null)
  const path='/api/v1/worker/'+j.id
  assert.equal((await req(path+'/heartbeat',{lease:id()})).status,409)
  assert.equal((await req(path+'/heartbeat',{lease:job.lease})).status,200)
  assert.equal((await req(path+'/finish',{lease:job.lease,status:'done',files:0,skipped:0,object_ref:'c0p1:'+'e'.repeat(20)})).status,400)
  assert.equal((await req(path+'/finish',{lease:job.lease,status:'done',files:2,skipped:1,object_ref:'c0p1:'+'e'.repeat(20)})).status,200)
  const done=await(await req('/api/v1/jobs/'+j.id)).json();assert.equal(done.status,'done');assert.equal(done.files,2);assert.equal(done.lease,undefined)
})
test('remote MCP and stdio discover tools and classify the same course',async()=>{
  const app=build(fixture(),key,origin)
  const send=async(m:any)=>app.request('/mcp',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(m)})
  const msgs=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list'},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'inspect_source',arguments:{url:home}}}]
  const results=[];for(const m of msgs){const r=await send(m);if(m.id)results.push(await r.json());else assert.equal(r.status,202)}
  const stdio=execFileSync(process.execPath,['src/cli.ts','mcp'],{input:msgs.map(m=>JSON.stringify(m)).join('\n')+'\n',encoding:'utf8'}).trim().split('\n').map(v=>JSON.parse(v))
  assert.deepEqual(results,stdio);assert.equal(results[0].result.protocolVersion,'2025-06-18');assert.equal(results[1].result.tools.length,4)
  assert.equal(JSON.parse(results[2].result.content[0].text).kind,'edx')
})
test('c0mpute Postgres adapter uses its documented parameterized HTTP contract',async t=>{
  let call:any
  t.mock.method(globalThis,'fetch',async(url,opts)=>{call={url:String(url),...opts};return Response.json({rows:[{id:'test'}],count:1})})
  const db=new Jobs('https://gateway.c0mpute.com/a/example/','db-key')
  await db.create(home)
  assert.equal(call.url,'https://gateway.c0mpute.com/a/example/v1/sql');assert.equal(call.headers.Authorization,'Bearer db-key')
  const data=JSON.parse(call.body);assert.equal(data.params[1],home);assert.ok(!data.query.includes(home))
})
test('browser download envelope decrypts only with the matching key and job',async()=>{
  const secret=randomBytes(32).toString('base64url'),ref='c0p1:'+'e'.repeat(20),job=id(),link='https://gateway.c0mpute.com/p/'+ref.slice(5)+'/#k=fixture'
  const box=await sealLink(link,ref,job,secret);assert.ok(!box.includes('fixture'))
  const [iv,b]=box.split('.').map(x=>Buffer.from(x,'base64url'));const k=await webcrypto.subtle.importKey('raw',readKey(secret),'AES-GCM',false,['decrypt'])
  const open=(job:string)=>webcrypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:Buffer.from(job)},k,b)
  assert.equal(Buffer.from(await open(job)).toString(),link);await assert.rejects(open(id()))
})
test('login names its sites and reports a window that closed without a sign-in',async()=>{
  const {spawnSync}=await import('node:child_process'),{mkdtempSync,writeFileSync,chmodSync,existsSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'cp-login-')),fake=join(dir,'chromium');writeFileSync(fake,'#!/bin/sh\nexit 0\n');chmodSync(fake,0o755)
  const run=(...a:string[])=>spawnSync(process.execPath,[new URL('../src/cli.ts',import.meta.url).pathname,...a],{encoding:'utf8',env:{...process.env,COURSEPACK_ENV:join(dir,'worker.env'),COURSEPACK_LOGIN_BROWSER:fake,COURSEPACK_BROWSER:''}})
  const none=run('login');assert.equal(none.status,1);assert.match(none.stderr,/coursepack login edx/)
  assert.equal(run('login','example').status,1)
  const closed=run('login','udemy','--wait','1');assert.equal(closed.status,1);assert.match(closed.stderr,/no Udemy sign-in was found/)
  assert.equal(existsSync(join(dir,'worker.env')),false)
  assert.equal(run('logout').status,0);assert.equal(existsSync(join(dir,'browser')),false)
})
test('app shell and install assets exist, queue responses never enter the service-worker cache',async()=>{
  const app=build(fixture(),key,origin)
  for(const p of ['/','/help.html','/style.css','/app.js','/sw.js','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png','/healthz'])assert.equal((await app.request(p)).status,200,p)
  assert.equal((await app.request('/api/v1/jobs',{headers:{authorization:'Bearer '+key}})).headers.get('cache-control'),'no-store')
})
