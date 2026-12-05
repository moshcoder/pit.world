import {webcrypto} from 'node:crypto'
export function readKey(s:string){
  if(!/^[a-zA-Z0-9_-]{43}$/.test(s)||Buffer.from(s,'base64url').length!==32)throw Error('Generate a 32-byte COURSEPACK_DOWNLOAD_SECRET with coursepack keygen.')
  return Buffer.from(s,'base64url')
}
export async function sealLink(line:string, ref:string, job:string, secret:string){
  const u=new URL(line)
  if(u.origin!=='https://gateway.c0mpute.com'||u.pathname!=='/p/'+ref.slice(5)+'/'||!/^#k=[\w-]+$/.test(u.hash)||u.search||u.username||u.password)throw Error('Unexpected private gateway link.')
  const key=await webcrypto.subtle.importKey('raw',readKey(secret),'AES-GCM',false,['encrypt'])
  const iv=webcrypto.getRandomValues(new Uint8Array(12))
  const box=await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(job)},key,Buffer.from(u.href))
  return Buffer.from(iv).toString('base64url')+'.'+Buffer.from(box).toString('base64url')
}
