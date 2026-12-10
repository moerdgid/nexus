import { useEffect, useState } from 'react'
import { CalendarClock, Plus, Trash2, Pin } from 'lucide-react'
import './HouseholdCountdowns.css'

type Countdown={id:string;title:string;targetAt:string;color:string;pinned:number}
export type CountdownEventRequest={title:string;localDateTime:string;allDay:boolean;nonce:number}
type Props={householdId:string;compact?:boolean;requestedEvent?:CountdownEventRequest|null}
const api=async(url:string,method='GET',body?:unknown)=>{const r=await fetch(url,{method,credentials:'include',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'Request failed');return data}
// Compare Detroit wall-clock date/time components. This deliberately ignores the
// one-hour DST transition between winter and summer when showing days/hours.
const DETROIT_TIME_ZONE = 'America/Detroit'
const wallClockMillis = (value: number) => {
 const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: DETROIT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
 }).formatToParts(new Date(value))
 const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0)
 return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
}
const duration = (target: string, now: number) => {
 const parsed = Date.parse(target)
 if (!Number.isFinite(parsed)) return null
 const diff = wallClockMillis(parsed) - wallClockMillis(now)
 if (diff <= 0) return null
 return {
  days: Math.floor(diff / 86400000), hours: Math.floor(diff / 3600000) % 24,
  minutes: Math.floor(diff / 60000) % 60, seconds: Math.floor(diff / 1000) % 60,
 }
}
export default function HouseholdCountdowns({householdId,compact=false,requestedEvent}:Props){
 const [items,setItems]=useState<Countdown[]>([]),[now,setNow]=useState(Date.now()),[editing,setEditing]=useState(false),[title,setTitle]=useState(''),[target,setTarget]=useState(''),[color,setColor]=useState('#C47E68'),[error,setError]=useState('')
 useEffect(()=>{if(!requestedEvent)return;setTitle(requestedEvent.title);setTarget(requestedEvent.localDateTime);setEditing(true);document.getElementById('nexus-countdown-editor')?.scrollIntoView({behavior:'smooth',block:'nearest'})},[requestedEvent?.nonce])
 const base=`/api/households/${encodeURIComponent(householdId)}/countdowns`
 const refresh=()=>api(base).then((data:Countdown[])=>setItems(data)).catch(e=>setError(String(e.message)))
 useEffect(()=>{setItems([]);setEditing(false);setError('');if(householdId)void refresh()},[householdId])
 useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[])
 if(!householdId)return null
 const featured=items.find(i=>i.pinned)||items.find(i=>Date.parse(i.targetAt)>now)||items[0]
 const create=async(e:React.FormEvent)=>{e.preventDefault();try{const existing=items.find(i=>i.title.trim().toLowerCase()===title.trim().toLowerCase()&&Math.abs(Date.parse(i.targetAt)-new Date(target).getTime())<60000);if(existing){setError('This event already has a household countdown.');return}await api(base,'POST',{title,targetAt:new Date(target).toISOString(),color});setTitle('');setTarget('');setEditing(false);setError('');await refresh()}catch(err){setError(err instanceof Error?err.message:'Could not save countdown')}}
 const remove=async(id:string)=>{if(!window.confirm('Delete this countdown for everyone in the household?'))return;try{await api(`${base}/${encodeURIComponent(id)}`,'DELETE');await refresh()}catch(err){setError(String(err))}}
 const pin=async(id:string)=>{try{await api(`${base}/${encodeURIComponent(id)}`,'PATCH',{pinned:true});await refresh()}catch(err){setError(String(err))}}
 const render=(item:Countdown)=>{const d=duration(item.targetAt,now);return <div className="nexus-countdown-card" key={item.id} style={{'--countdown-accent':item.color} as React.CSSProperties}>
 <div className="nexus-countdown-heading"><div><span className="nexus-countdown-eyebrow">{item.pinned?'FEATURED COUNTDOWN':'UPCOMING'}</span><h3>{item.title}</h3></div>{!compact&&<div className="nexus-countdown-controls"><button type="button" title="Feature on dashboard" onClick={()=>void pin(item.id)} aria-label={`Feature ${item.title}`}><Pin size={15}/></button><button type="button" title="Delete countdown" onClick={()=>void remove(item.id)} aria-label={`Delete ${item.title}`}><Trash2 size={15}/></button></div>}</div>
 {d?<div className="nexus-countdown-digits">{([['DAYS',d.days],['HOURS',d.hours],['MIN',d.minutes],['SEC',d.seconds]] as const).map(([label,value])=><div key={label}><strong>{String(value).padStart(label==='DAYS'?1:2,'0')}</strong><small>{label}</small></div>)}</div>:<p className="nexus-countdown-reached">The day has arrived.</p>}
 <p className="nexus-countdown-date">{new Date(item.targetAt).toLocaleString('en-US',{dateStyle:'long',timeStyle:'short'})}</p></div>}
 return <section id="nexus-countdown-editor" className={`nexus-countdowns ${compact?'nexus-countdowns-compact':''}`}><div className="nexus-countdowns-header"><span><CalendarClock size={18}/> Household countdowns</span>{(!compact||!featured)&&<button type="button" onClick={()=>setEditing(v=>!v)}><Plus size={15}/> Add countdown</button>}</div>
 {featured?render(featured):<p className="nexus-countdown-empty">No countdowns yet. Add an important date to feature it here.</p>}
 {!compact&&items.filter(i=>i.id!==featured?.id).map(render)}
 {editing&&<form className="nexus-countdown-form" onSubmit={e=>void create(e)}><label>Event name<input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Our Wedding"/></label><label>Date and time<input required type="datetime-local" value={target} onChange={e=>setTarget(e.target.value)}/></label><label>Accent color<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label><button type="submit">Save countdown</button></form>}
 {error&&<p role="alert" className="nexus-countdown-error">{error}</p>}</section>
}
