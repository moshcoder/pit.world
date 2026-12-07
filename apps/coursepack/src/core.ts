import {randomUUID} from 'node:crypto'
export class Fault extends Error {
  status:number
  constructor(status:number, message:string){super(message);this.status=status}
}
export function source(raw:unknown){
  if(typeof raw!=='string'||raw.length>2048||/[\s'"\\]/.test(raw))throw new Fault(400,'Paste one HTTPS URL, without a shell prompt or command.')
  let u:URL
  try{u=new URL(raw)}catch{throw new Fault(400,'Enter a valid HTTPS URL.')}
  if(u.protocol!=='https:'||u.username||u.password||u.port)throw new Fault(400,'An HTTPS URL without credentials or a custom port is required.')
  if(['courses.edx.org','learning.edx.org','edx.org','www.edx.org'].includes(u.hostname)){
    let path='';try{path=decodeURIComponent(u.pathname)}catch{}
    const m=path.match(/^\/(?:courses?|course)\/(course-v1:[\w.~-]+\+[\w.~-]+\+[\w.~-]+)(?:\/home)?\/?$/)
    if(!m)throw new Fault(400,'Use the edX learner course-home URL ending in /home.')
    return {kind:'edx',label:m[1],url:'https://learning.edx.org/course/'+m[1]+'/home'}
  }
  const yt=(u.hostname==='youtu.be'?u.pathname.slice(1):
    ['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)?(u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)$/)?.[1]):null)
  if(yt&&/^[\w-]{11}$/.test(yt))return {kind:'video',label:'YouTube video',url:'https://www.youtube.com/watch?v='+yt}
  if(['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(u.hostname)){
    const m=u.pathname.match(/^\/(?:video\/)?(\d+)\/?$/);if(m)return {kind:'video',label:'Vimeo video',url:'https://vimeo.com/'+m[1]}
  }
  if(['www.coursera.org','coursera.org'].includes(u.hostname)){
    const m=u.pathname.match(/^\/learn\/([a-z0-9][a-z0-9-]{0,120})(?:\/.*)?$/)
    if(!m)throw new Fault(400,'Use the Coursera course URL https://www.coursera.org/learn/COURSE.')
    return {kind:'coursera',label:'Coursera course '+m[1],url:'https://www.coursera.org/learn/'+m[1]}
  }
  if(['www.udemy.com','udemy.com'].includes(u.hostname)){
    const m=u.pathname.match(/^\/course\/([a-z0-9][a-z0-9_-]{0,160})(?:\/.*)?$/)
    if(!m)throw new Fault(400,'Use the Udemy course URL https://www.udemy.com/course/COURSE/.')
    return {kind:'udemy',label:'Udemy course '+m[1],url:'https://www.udemy.com/course/'+m[1]+'/'}
  }
  throw new Fault(400,'The shared queue accepts edX, Coursera and Udemy courses, and YouTube and Vimeo videos. Use coursepack fetch locally for other yt-dlp sites.')
}
export const id=()=>randomUUID()
export function objectRef(value:unknown){if(typeof value!=='string'||!/^c0p1:[a-f0-9]{20}$/.test(value))throw new Fault(400,'Invalid c0mpute private storage reference.');return value}
export function uuid(value:unknown){if(typeof value!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value))throw new Fault(400,'Invalid job or lease ID.');return value}
export function count(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<0)throw new Fault(400,'Invalid file count.');return Number(v)}
