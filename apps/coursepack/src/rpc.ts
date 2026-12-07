import {Fault,source,uuid} from './core.ts'
const schema=(properties={},required:string[]=[])=>({type:'object',properties,required,additionalProperties:false})
const tools=[
  {name:'inspect_source',description:'Check a URL and identify the archive method: an edX, Coursera or Udemy course, or a YouTube or Vimeo video.',inputSchema:schema({url:{type:'string'}},['url'])},
  {name:'create_archive',description:'Queue a private ZIP on your paired worker. Finished ZIPs go into the worker owner’s encrypted c0mpute storage.',inputSchema:schema({url:{type:'string'}},['url'])},
  {name:'archive_status',description:'Get job status, file counts and private storage reference.',inputSchema:schema({id:{type:'string'}},['id'])},
  {name:'list_archives',description:'List the latest jobs in this personal workspace.',inputSchema:schema()}
]
export async function rpc(m:any,api:any){
  const err=(code:number,message:string)=>({jsonrpc:'2.0',id:m?.id??null,error:{code,message}})
  if(!m||m.jsonrpc!=='2.0'||typeof m.method!=='string'||Array.isArray(m)||(m.id!==undefined&&typeof m.id!=='string'&&typeof m.id!=='number'))return err(-32600,'Invalid request')
  if(m.id===undefined)return null
  let result
  if(m.method==='initialize')result={protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'coursepack',version:'0.3.0'}}
  else if(m.method==='ping')result={}
  else if(m.method==='tools/list')result={tools}
  else if(m.method==='tools/call'){
    const k=m.params?.name,a=m.params?.arguments??{}
    if(!tools.some(t=>t.name===k))return err(-32602,'Unknown tool')
    try{
      const expected=tools.find(t=>t.name===k)!.inputSchema
      if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(x=>!(x in expected.properties))||expected.required.some(x=>!(x in a)))throw new Fault(400,'Invalid tool arguments.')
      const v=k==='inspect_source'?source(a.url):k==='create_archive'?await api.create(source(a.url).url):k==='archive_status'?await api.get(uuid(a.id)):await api.list()
      result={content:[{type:'text',text:JSON.stringify(v)}]}
    }catch(e){result={isError:true,content:[{type:'text',text:e instanceof Fault?e.message:'The archive service could not complete the request.'}]}}
  }else return err(-32601,'Method not found')
  return {jsonrpc:'2.0',id:m.id,result}
}
