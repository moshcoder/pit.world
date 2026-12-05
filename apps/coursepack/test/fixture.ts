import {id,Fault} from '../src/core.ts'
export function fixture(){
  const rows=new Map<string,any>()
  return {
    async list(){return [...rows.values()].map(({lease,...j})=>j).reverse()},
    async create(url:string){const j={id:id(),status:'queued',url};rows.set(j.id,j);return {...j}},
    async get(k:string){const j=rows.get(k);if(!j)throw new Fault(404,'Job not found.');const {lease,...r}=j;return r},
    async claim(){const r=[...rows.values()].find(j=>j.status==='queued');if(!r)return null;r.lease=id();r.status='running';return {id:r.id,url:r.url,lease:r.lease}},
    async change(k:string,lease:string,v:any){const j=rows.get(k);if(!j||j.lease!==lease||j.status!=='running')throw new Fault(409,'Job lease is no longer current.');if(v)Object.assign(j,v);return {id:k,status:j.status}}
  }
}
