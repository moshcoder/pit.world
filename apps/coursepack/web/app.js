const el=id=>document.getElementById(id)
const status=s=>{el('status').textContent=s}
const key=()=>el('key').value.trim()
async function api(path,body){
  if(key().length<32)throw Error('Enter your workspace key first.')
  const r=await fetch('./api/v1/'+path,{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+key(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
  if(!r.ok)throw Error((await r.json()).error||'Request failed.')
  return r.json()
}
const item=(tag,s)=>Object.assign(document.createElement(tag),{textContent:s})
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
async function unlock(j){
  const secret=el('secret');if(!secret.value){secret.closest('details').open=true;secret.focus();status('Enter the worker download key, then open the archive again.');return}
  try{
    const k=await crypto.subtle.importKey('raw',bytes(secret.value.trim()),'AES-GCM',false,['decrypt'])
    const [iv,box]=j.link_box.split('.')
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:new TextEncoder().encode(j.id)},k,bytes(box))
    const link=new URL(new TextDecoder().decode(data))
    if(link.origin!=='https://gateway.c0mpute.com'||link.pathname!=='/p/'+j.object_ref.slice(5)+'/'||!/^#k=[\w-]+$/.test(link.hash)||link.username||link.password||link.search)throw Error()
    location.assign(link.href)
  }catch{status('Could not open this link. Check your worker download key, or use the restore command.')}
}
function render(jobs){
  const root=el('jobs');root.replaceChildren()
  if(!jobs.length){root.append(item('p','No archives yet. Queue a course or video above.'));return}
  for(const j of jobs){
    const row=item('article','');row.className='job';const badge=item('span',j.status);badge.className='badge';const info=item('div','')
    info.append(item('strong',j.url),item('p',j.status==='done'?`${j.files} files · ${j.skipped} skipped`:j.message||(j.status==='queued'?'Waiting for your worker.':'Your worker is building the ZIP.')))
    if(j.object_ref){info.append(item('code','c0mpute storage get '+j.object_ref+' -o course.zip'));if(j.link_box){const b=item('button','Open private download');b.onclick=()=>unlock(j);info.append(b)}}
    row.append(badge,info);root.append(row)
  }
}
async function refresh(){const original=key();const jobs=await api('jobs');if(original===key())render(jobs)}
el('key').addEventListener('input',()=>{el('jobs').replaceChildren(item('p','Refresh to load this workspace.'));el('secret').value=''})
el('refresh').onclick=()=>refresh().then(()=>status('Archives refreshed.')).catch(e=>status(e.message))
el('capture').onsubmit=async e=>{e.preventDefault();el('submit').disabled=true;try{await api('jobs',{url:el('url').value.trim()});el('url').value='';status('Queued. Your worker will pick up the link.');await refresh()}catch(e){status(e.message)}finally{el('submit').disabled=false}}
setInterval(()=>{if(!document.hidden&&key().length>=32)refresh().catch(()=>{})},10000)
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
