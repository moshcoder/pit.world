#!/usr/bin/env node
import {randomBytes} from 'node:crypto'
import {readKey,sealLink} from './links.ts'
import {Command} from 'commander'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {mkdir,access,readFile,writeFile,chmod} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
import {source,uuid,objectRef,Fault} from './core.ts'
import {rpc} from './rpc.ts'
process.umask(0o077)
const engine=fileURLToPath(new URL('../engine/archive.py',import.meta.url))
const py=process.env.COURSEPACK_PYTHON||'python3'
const json=(v:unknown)=>console.log(JSON.stringify(v,null,2))
function run(cmd:string,args:string[], signal?:AbortSignal, capture=true):Promise<string> {
  return new Promise((ok,fail)=>{
    const p=spawn(cmd,args,{stdio:['inherit',capture?'pipe':'inherit','inherit'],signal})
    let s='';p.stdout?.on('data',c=>{s=(s+c).slice(-131072)})
    p.on('error',fail);p.on('close',n=>n===0?ok(s.trim()):fail(Error(cmd+' exited with '+n)))
  })
}
function client(){
  const key=process.env.COURSEPACK_KEY
  if(!key)throw new Fault(401,'Set COURSEPACK_KEY for this personal workspace.')
  const base=new URL(process.env.COURSEPACK_URL||'https://coursepack.pit.world')
  if((base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)))||base.username||base.password||base.search||base.hash)throw Error('The service URL must use HTTPS or localhost HTTP.')
  const req=async(path:string,body?:any)=>{
    const r=await fetch(base.href.replace(/\/$/,'')+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(14000),headers:{Authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
    if(!r.ok)throw new Fault(r.status,'CoursePack HTTP '+r.status+': '+((await r.json().catch(()=>({}))).error||'Request failed'))
    return r.json()
  }
  return {req,create:(url:string)=>req('/api/v1/jobs',{url}),get:(key:string)=>req('/api/v1/jobs/'+uuid(key)),list:()=>req('/api/v1/jobs')}
}
const auth=(o:any)=>[...(o.maxGib?['--max-gib',o.maxGib]:[]),...(o.linksFile?['--links-file',o.linksFile]:[]),...(o.username?['--username',o.username]:[]),...(o.browser?['--browser',o.browser]:[]),...(o.cookies?['--cookies',o.cookies]:[])]
const options=(c:Command)=>c.option('--max-gib <n>','Maximum uncompressed source GiB per ZIP (default 12)').option('--browser <browser[:profile]>','Read only that course site\'s cookies from a local browser (default: the one saved by setup)').option('--cookies <file>','Local Netscape cookie jar for that course site').option('--username <name>','Your edX username (otherwise detected)')
const kindOf=(url:string)=>{try{return source(url).kind}catch{return 'video'}}
// Course sites need a sign-in. Fall back to the browser profile saved by `coursepack setup`.
const withSignIn=(url:string,o:any)=>kindOf(url)==='video'||o.browser||o.cookies||!process.env.COURSEPACK_BROWSER?o:{...o,browser:process.env.COURSEPACK_BROWSER}
const capture=async(url:string,dest:string,opts:any,signal?:AbortSignal)=>JSON.parse(await run(py,[engine,url,'--output',dest,...auth(withSignIn(url,opts))],signal))
const service=()=>process.env.COURSEPACK_URL||'https://coursepack.pit.world'
const conf=()=>process.env.COURSEPACK_ENV||join(homedir(),'.config','coursepack','worker.env')
async function save(values:Record<string,string|undefined>){
  let lines:string[]=[];try{lines=(await readFile(conf(),'utf8')).split('\n').filter(l=>l.trim())}catch(e){if((e as any).code!=='ENOENT')throw e}
  for(const [k,v] of Object.entries(values)){if(v===undefined)continue;if(/[\r\n]/.test(v))throw Error('Invalid value for '+k);lines=lines.filter(l=>!l.startsWith(k+'='));lines.push(k+'='+v)}
  await mkdir(dirname(conf()),{recursive:true,mode:0o700});await writeFile(conf(),lines.join('\n')+'\n',{mode:0o600});await chmod(conf(),0o600)
}
const put=async(file:string,signal?:AbortSignal)=>{
  const out=await run('c0mpute',['storage','put',resolve(file)],signal)
  const ref=out.match(/\bc0p1:[a-f0-9]{20}\b/)?.[0];return objectRef(ref)
}
const program=new Command().name('coursepack').version('0.2.0').description('Create personal offline archives and manage your c0mpute queue.')
options(program.command('fetch <url>')).description('Download a course or video to a ZIP on this machine, right now').option('--links-file <tsv>','Use explicit edX download links from a local file').option('-o, --output <zip>','Destination ZIP','coursepack.zip').option('--store','Also save to c0mpute private storage').action(async(url,o)=>{
  const v=await capture(url,resolve(o.output),o)
  if(o.store){console.error('Saved '+v.archive);v.object_ref=await put(v.archive)}
  json(v)
})
program.command('setup').description('Save the workspace key, service URL and browser profile on this machine').option('--url <url>','CoursePack service URL').option('--browser <browser[:profile]>','Browser profile that is signed in to your course sites, e.g. firefox').option('--new-key','Create a new workspace key instead of pasting one (for a new deployment)').action(async o=>{
  let key=process.env.COURSEPACK_KEY
  if(o.newKey)key=randomBytes(32).toString('base64url')
  else{
    process.stderr.write(key?'Paste the workspace key, or press Enter to keep the saved one: ':'Paste the workspace key and press Enter: ')
    const line=(await new Promise<string>(ok=>{const rl=createInterface({input:process.stdin,terminal:false});let got=false;rl.once('line',l=>{got=true;rl.close();ok(l)});rl.once('close',()=>{if(!got)ok('')})})).trim()
    if(line)key=line
  }
  if(!key||key.length<32||/\s/.test(key))throw Error('A workspace key is 32 or more characters with no spaces. Get it from whoever deployed the service, or see the README section "Get your workspace key".')
  await save({COURSEPACK_URL:o.url||(process.env.COURSEPACK_URL?undefined:service()),COURSEPACK_KEY:key,COURSEPACK_BROWSER:o.browser})
  console.error('Saved to '+conf())
  if(o.newKey){console.error('New key created. Set the same value as COURSEPACK_KEY on the service, then run: coursepack doctor');return}
  process.env.COURSEPACK_KEY=key;if(o.url)process.env.COURSEPACK_URL=o.url
  try{await client().list();console.error('The service at '+service()+' accepted the key.')}catch(e){console.error('Saved, but the check failed: '+(e as Error).message);process.exitCode=1}
})
program.command('key').description('Print the workspace key saved on this machine (paste it into the website)').action(()=>{
  if(!process.env.COURSEPACK_KEY)throw new Fault(401,'No workspace key on this machine yet. Run: coursepack setup')
  console.log(process.env.COURSEPACK_KEY)
})
program.command('doctor').description('Check this machine: key, service, downloader tools, storage and course sign-ins').action(async()=>{
  let bad=false
  const check=async(name:string,need:boolean,fn:()=>Promise<string>|string)=>{try{console.log('ok    '+name+': '+await fn())}catch(e){bad=bad||need;console.log((need?'FAIL  ':'note  ')+name+': '+(e as Error).message)}}
  const first=(s:string)=>s.split('\n').filter(Boolean).pop()||''
  await check('config file',false,async()=>{await access(conf());return conf()})
  await check('workspace key',true,()=>{if(!process.env.COURSEPACK_KEY)throw Error('not set. Run: coursepack setup');return 'saved ('+process.env.COURSEPACK_KEY.length+' characters). Show it with: coursepack key'})
  await check('service',true,async()=>{const n=(await client().list()).length;return service()+' accepted the key, '+n+' recent job(s)'})
  await check('yt-dlp',true,async()=>'version '+first(await run(py,['-c','import yt_dlp;print(yt_dlp.version.__version__)'])))
  await check('ffmpeg',true,async()=>(await run('ffmpeg',['-version'])).split('\n')[0].split(' Copyright')[0])
  await check('c0mpute (only for the queue and --store)',false,async()=>first(await run('c0mpute',['--version'])))
  const browser=process.env.COURSEPACK_BROWSER
  await check('browser profile',false,()=>{if(!browser)throw Error('not saved. Run: coursepack setup --browser firefox   (or pass --browser on each command)');return browser})
  if(browser)await check('course sign-ins in that browser',false,async()=>{
    let v:Record<string,boolean>
    try{v=JSON.parse(await run(py,[engine,'--signin','--browser',browser]))}catch{throw Error('could not read that browser profile. Check the name or path saved with: coursepack setup --browser ...')}
    return Object.entries(v).map(([site,ok])=>site+(ok?' signed in':' NOT signed in')).join(', ')
  })
  if(bad)process.exitCode=1
})
program.command('keygen').description('Generate a private 256-bit key locally').action(()=>console.log(randomBytes(32).toString('base64url')))
program.command('save <zip>').description('Back up a local ZIP to your encrypted c0mpute storage').action(async file=>json({object_ref:await put(file)}))
program.command('restore <ref>').description('Download a finished ZIP from your c0mpute storage by its c0p1: reference').requiredOption('-o, --output <zip>').action(async(ref,o)=>{
  try{await access(o.output);throw Error('Destination exists. Choose another path.')}catch(e){if((e as any).code!=='ENOENT')throw e}
  await run('c0mpute',['storage','get',objectRef(ref),'-o',resolve(o.output)],undefined,false)
})
program.command('queue <url>').description('Add a course or video to the queue for your worker').action(async url=>json(await client().create(source(url).url)))
program.command('status <id>').description('Show one job').action(async id=>json(await client().get(id)))
program.command('list').description('Show your latest jobs').action(async()=>json(await client().list()))
program.command('inspect <url>').description('Check that a URL is supported, without downloading').action(url=>json(source(url)))
program.command('mcp').description('Start a stdio MCP bridge').action(async()=>{
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    let v;try{v=JSON.parse(line)}catch{console.log(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}));continue}
    const out=await rpc(v,{create:(url:string)=>client().create(url),get:(id:string)=>client().get(id),list:()=>client().list()})
    if(out)console.log(JSON.stringify(out))
  }
})
options(program.command('worker')).description('Keep running: build the ZIPs for jobs queued on the website').option('--once','Process at most one job').option('--dir <dir>','Keep completed ZIPs here',join(homedir(),'Downloads','coursepack')).action(async o=>{
  const secret=process.env.COURSEPACK_DOWNLOAD_SECRET;if(secret)readKey(secret)
  const {req}=client();await mkdir(o.dir,{recursive:true,mode:0o700})
  do{
    const {job}=await req('/api/v1/worker/claim',{})
    if(!job){if(!o.once)await sleep(5000);continue}
    const path='/api/v1/worker/'+uuid(job.id), lease=uuid(job.lease),s=source(job.url)
    console.error('Processing '+job.id+' ('+s.label+')')
    const ctl=new AbortController();let beating=false
    const beat=setInterval(async()=>{if(beating)return;beating=true;try{await req(path+'/heartbeat',{lease})}catch(e){console.error('Cannot renew job lease');ctl.abort()}finally{beating=false}},45000)
    let result:any
    try{
      // Unique per attempt so a recoverable partial failure never overwrites a user's archive.
      const file=join(resolve(o.dir),job.id+'-'+lease+'.zip')
      const report=await capture(s.url,file,s.kind==='video'?{maxGib:o.maxGib}:s.kind==='edx'?o:{maxGib:o.maxGib,browser:o.browser,cookies:o.cookies},ctl.signal)
      console.error('ZIP saved to '+file)
      result={lease,status:'done',files:report.files,skipped:report.skipped,object_ref:await put(file,ctl.signal)}
      console.error('Stored '+result.object_ref)
      if(secret){
        try{
          const link=(await run('c0mpute',['storage','link',result.object_ref,'--gateway','https://gateway.c0mpute.com'],ctl.signal)).split(/\s+/).find(x=>x.startsWith('https://gateway.c0mpute.com/'))
          if(link)result.link_box=await sealLink(link,result.object_ref,job.id,secret)
        }catch{console.error('Browser link unavailable. Restore with the private object reference.')}
      }
    }catch(e){console.error(e instanceof Error?e.message:'Local worker error');result={lease,status:'failed'}}
    finally{clearInterval(beat)}
    if(!ctl.signal.aborted)await req(path+'/finish',result)
  }while(!o.once)
})
program.parseAsync().catch(e=>{console.error(e.message);process.exitCode=1})
