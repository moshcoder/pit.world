import {createServer} from 'node:http'
import {Jobs} from './db.ts'
import {build} from './app.ts'
const {C0MPUTE_DB_URL,C0MPUTE_DB_TOKEN,COURSEPACK_KEY,COURSEPACK_ORIGIN='https://coursepack.pit.world',PORT='8080'}=process.env
if(!C0MPUTE_DB_URL||!C0MPUTE_DB_TOKEN||!COURSEPACK_KEY)throw Error('Set C0MPUTE_DB_URL, C0MPUTE_DB_TOKEN, COURSEPACK_KEY.')
const jobs=new Jobs(C0MPUTE_DB_URL,C0MPUTE_DB_TOKEN)
for(let attempt=0;;attempt++){
  try{await jobs.init();break}catch(e){if(attempt>=5)throw e;await new Promise(r=>setTimeout(r,250*2**attempt))}
}
const app=build(jobs,COURSEPACK_KEY,new URL(COURSEPACK_ORIGIN).origin)
createServer(async(req,res)=>{
  try{
    let n=0; const chunks:Buffer[]=[]
    for await(const chunk of req){n+=chunk.length;if(n>16384){res.writeHead(413).end();return};chunks.push(chunk)}
    const u=new URL(req.url||'/',COURSEPACK_ORIGIN)
    if(u.origin!==new URL(COURSEPACK_ORIGIN).origin){res.writeHead(400).end();return}
    const r=await app.fetch(new Request(u,{method:req.method,headers:req.headers as any,body:n?Buffer.concat(chunks):undefined}))
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))
  }catch{if(!res.headersSent)res.writeHead(400);res.end()}
}).listen(Number(PORT),'0.0.0.0')
