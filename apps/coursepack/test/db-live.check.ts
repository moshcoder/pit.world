// Optional integration against an ephemeral real PostgreSQL instance in CI.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Jobs} from '../src/db.ts'
import {id} from '../src/core.ts'
const exec=promisify(execFile)
test('Postgres migrations, concurrent claims, retries and stale lease fencing',{skip:!process.env.COURSEPACK_TEST_PG},async()=>{
  const db=new Jobs('https://db.invalid','test')
  db.sql=async(query:string,params:unknown[]=[])=>{
    const result=await exec('python3',['test/pg_fixture.py',JSON.stringify({query,params})])
    return JSON.parse(result.stdout)
  }
  await db.init();await db.init()
  const a=await db.create('https://example.org/a')
  const claims=await Promise.all([db.claim(),db.claim()]);assert.equal(claims.filter(Boolean).length,1)
  const claim=claims.find(Boolean);assert.equal(claim.id,a.id)
  await db.change(a.id,claim.lease)
  await db.sql("UPDATE coursepack_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[a.id])
  const second=await db.claim();assert.notEqual(second.lease,claim.lease)
  await assert.rejects(db.change(a.id,claim.lease))
  await db.change(a.id,second.lease,{status:'done',object_ref:'c0p1:'+'0'.repeat(20),files:4,skipped:1,message:null,link_box:null})
  assert.equal((await db.get(a.id)).status,'done');assert.equal((await db.list())[0].files,4)
  await assert.rejects(db.get(id()))
})
