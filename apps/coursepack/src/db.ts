import {id, Fault} from './core.ts'
export class Jobs {
  endpoint:URL; token:string
  constructor(endpoint:string,token:string){
    this.endpoint=new URL(endpoint.replace(/\/$/,'')+'/v1/sql')
    if(this.endpoint.protocol!=='https:')throw Error('Use the HTTPS c0mpute DB gateway.')
    this.token=token
  }
  async sql(query:string,params:unknown[]=[]){
    const r=await fetch(this.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),headers:{Authorization:'Bearer '+this.token,'content-type':'application/json'},body:JSON.stringify({query,params})})
    if(!r.ok)throw new Fault(503,'c0mpute Postgres is unavailable.')
    const body=await r.json();if(!Array.isArray(body.rows))throw new Fault(503,'Unexpected c0mpute Postgres response.')
    return body.rows
  }
  async init(){
    await this.sql(`CREATE TABLE IF NOT EXISTS coursepack_jobs (
      id uuid PRIMARY KEY, url text NOT NULL, status text NOT NULL DEFAULT 'queued',
      created_at timestamptz NOT NULL DEFAULT now(), lease uuid, lease_until timestamptz, attempts int NOT NULL DEFAULT 0,
      files int, skipped int, object_ref text, message text)`)
    await this.sql('ALTER TABLE coursepack_jobs ADD COLUMN IF NOT EXISTS link_box text')
    await this.sql('CREATE INDEX IF NOT EXISTS coursepack_jobs_queue ON coursepack_jobs(status,created_at)')
  }
  async list(){return this.sql('SELECT id,url,status,created_at,files,skipped,object_ref,message,link_box FROM coursepack_jobs ORDER BY created_at DESC LIMIT 50')}
  async get(key:string){const [row]=await this.sql('SELECT id,url,status,created_at,files,skipped,object_ref,message,link_box FROM coursepack_jobs WHERE id=$1',[key]);if(!row)throw new Fault(404,'Job not found.');return row}
  async create(url:string){const [row]=await this.sql('INSERT INTO coursepack_jobs(id,url) VALUES($1,$2) RETURNING id,url,status,created_at,files,skipped,object_ref,message,link_box',[id(),url]);return row}
  async claim(){
    // A lost worker can be retried twice. Mark exhausted jobs terminal before selecting another one.
    await this.sql("UPDATE coursepack_jobs SET status='failed',message='Worker lease expired',lease=NULL,lease_until=NULL WHERE status='running' AND lease_until<now() AND attempts>=3")
    const [row]=await this.sql(`UPDATE coursepack_jobs j SET status='running',attempts=attempts+1,lease=$1,lease_until=now()+interval '3 minutes'
      WHERE j.id=(SELECT id FROM coursepack_jobs WHERE status='queued' OR (status='running' AND lease_until<now() AND attempts<3)
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,url,lease`,[id()])
    return row||null
  }
  async change(key:string,lease:string,result:any=null){
    let rows
    if(!result)rows=await this.sql("UPDATE coursepack_jobs SET lease_until=now()+interval '3 minutes' WHERE id=$1 AND lease=$2 AND status='running' AND lease_until>now() RETURNING id,status",[key,lease])
    else rows=await this.sql("UPDATE coursepack_jobs SET status=$3,object_ref=$4,files=$5,skipped=$6,message=$7,link_box=$8,lease=NULL,lease_until=NULL WHERE id=$1 AND lease=$2 AND status='running' AND lease_until>now() RETURNING id,status",[key,lease,result.status,result.object_ref,result.files,result.skipped,result.message,result.link_box])
    if(!rows.length)throw new Fault(409,'Job lease is no longer current.')
    return rows[0]
  }
}
