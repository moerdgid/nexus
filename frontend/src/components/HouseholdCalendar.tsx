import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Settings2, RefreshCw, Maximize2, Minimize2, Plus, Trash2, X } from 'lucide-react'
import './HouseholdCalendar.css'

type Person = { id:string; name:string; color:string; email:string }
type Cal = {id:string;name:string;personId:string}
type Entry = {id:string;title:string;start:string;end:string;allDay:boolean;calendarId:string;personId:string}
type View = 'week'|'month'
const dateKey=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
const plusDays=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)
const weekStart=(d:Date)=>plusDays(d,-d.getDay())
const dateOf=(e:Entry)=>e.allDay?e.start.slice(0,10):dateKey(new Date(e.start))
const timeOf=(e:Entry)=>e.allDay?'All day':new Date(e.start).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
const request=async (path:string,method='GET',body?:unknown)=>{
 const response=await fetch(path,{method,credentials:'include',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined})
 const data=await response.json().catch(()=>({}))
 if(!response.ok)throw new Error(data.error||'Request failed')
 return data
}
const colors=['#91A78D','#C47E68','#B9A06D','#839CB2','#A48EAD','#76A99B']
function overlappingLanes(entries:Entry[]){
 const sorted=[...entries].sort((a,b)=>+new Date(a.start)-+new Date(b.start)||a.id.localeCompare(b.id))
 const laneEnds:number[]=[];const lanes=new Map<string,{index:number;total:number}>();let group:Entry[]=[];let groupEnd=-Infinity
 const finish=()=>{if(!group.length)return;const positions=new Map<string,number>();laneEnds.length=0
  for(const e of group){const start=+new Date(e.start),end=Math.max(start+15*60000,+new Date(e.end));let lane=laneEnds.findIndex(t=>t<=start);if(lane<0){lane=laneEnds.length;laneEnds.push(end)}else laneEnds[lane]=end;positions.set(e.id,lane)}
  const total=laneEnds.length;for(const e of group)lanes.set(e.id,{index:positions.get(e.id)!,total});group=[]}
 for(const e of sorted){const start=+new Date(e.start),end=Math.max(start+15*60000,+new Date(e.end));if(start>=groupEnd)finish();group.push(e);groupEnd=Math.max(groupEnd,end)}finish();return lanes
}
export default function HouseholdCalendar({theme,householdId,userName}:{theme:'light'|'dark';householdId:string;userName:string}){
 const [people,setPeople]=useState<Person[]>([]),[calendars,setCalendars]=useState<Cal[]>([]),[events,setEvents]=useState<Entry[]>([])
 const [cursor,setCursor]=useState(new Date()),[selected,setSelected]=useState(dateKey(new Date()))
 const [view,setView]=useState<View>(()=>localStorage.getItem('nexus-hub-view')==='month'?'month':'week')
 const [settings,setSettings]=useState(false),[adding,setAdding]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [name,setName]=useState(''),[color,setColor]=useState(colors[0]),[email,setEmail]=useState(''),[password,setPassword]=useState('')
 const [hiddenPeople,setHiddenPeople]=useState<string[]>(()=>JSON.parse(localStorage.getItem(`nexus-hub-hidden-people:${userName}`)||'[]'))
 const [hiddenCalendars,setHiddenCalendars]=useState<string[]>(()=>JSON.parse(localStorage.getItem(`nexus-hub-hidden-calendars:${userName}`)||'[]'))
 const [detail,setDetail]=useState<Entry|null>(null),[clock,setClock]=useState(new Date()),[full,setFull]=useState(false)
 useEffect(()=>{setHiddenPeople(JSON.parse(localStorage.getItem(`nexus-hub-hidden-people:${userName}`)||'[]'));setHiddenCalendars(JSON.parse(localStorage.getItem(`nexus-hub-hidden-calendars:${userName}`)||'[]'))},[userName])
 const [revision,setRevision]=useState(0)
 const [sharedPeople,setSharedPeople]=useState<Person[]>([])
 const [personalCount,setPersonalCount]=useState<number|null>(null)
 const from=useMemo(()=>view==='week'?weekStart(cursor):plusDays(new Date(cursor.getFullYear(),cursor.getMonth(),1),-new Date(cursor.getFullYear(),cursor.getMonth(),1).getDay()),[cursor,view])
 const days=useMemo(()=>Array.from({length:view==='week'?7:42},(_,i)=>plusDays(from,i)),[from,view])
 const rangeStart=from.toISOString(),rangeEnd=plusDays(from,view==='week'?8:43).toISOString()
 const refresh=useCallback(async()=>{
  try{
   const query=`from=${encodeURIComponent(rangeStart)}&to=${encodeURIComponent(rangeEnd)}`
   const [own,ownData,shared,sharedData]=await Promise.all([
     request('/api/hub/people'),
     request(`/api/hub/events?${query}`),
     householdId?request(`/api/households/${householdId}/calendar-shares`):Promise.resolve([]),
     householdId?request(`/api/households/${householdId}/events?${query}`):Promise.resolve({events:[],calendars:[],errors:[]})
   ])
   // Personal connections are always included. Household shares are read-only additions.
   const ownIds=new Set((own as Person[]).map(p=>p.id))
   const additional=(shared as {personId:string;name:string;color:string;email:string}[]).filter(p=>!ownIds.has(p.personId)).map(p=>({id:p.personId,name:p.name,color:p.color,email:p.email}))
   setPersonalCount((own as Person[]).length)
   setSharedPeople(additional)
   setPeople([...(own as Person[]),...additional])
   const ownEvents=(ownData.events||[]) as Entry[]
   const ownEventIds=new Set(ownEvents.map(e=>e.id))
   setEvents([...ownEvents,...((sharedData.events||[]) as Entry[]).filter(e=>!ownIds.has(e.personId)&&!ownEventIds.has(e.id))])
   const ownCalendars=(ownData.calendars||[]) as Cal[]
   const ownCalendarIds=new Set(ownCalendars.map(c=>c.id))
   setCalendars([...ownCalendars,...((sharedData.calendars||[]) as Cal[]).filter(c=>!ownIds.has(c.personId)&&!ownCalendarIds.has(c.id))])
   const errors=[...(ownData.errors||[]),...(sharedData.errors||[])]
   setError(errors.length?`Could not sync: ${errors.join(', ')}`:'')
  }catch(e){setPeople([]);setEvents([]);setCalendars([]);setError(e instanceof Error?e.message:'Calendar unavailable')}
 },[rangeStart,rangeEnd,revision,householdId])
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh()},15*60_000)
  const onVisible=()=>{if(!document.hidden)void refresh()};document.addEventListener('visibilitychange',onVisible)
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible)}},[refresh])
 useEffect(()=>{const t=window.setInterval(()=>setClock(new Date()),60_000);const onFull=()=>setFull(!!document.fullscreenElement);document.addEventListener('fullscreenchange',onFull);return()=>{clearInterval(t);document.removeEventListener('fullscreenchange',onFull)}},[])
 useEffect(()=>localStorage.setItem('nexus-hub-view',view),[view]);useEffect(()=>localStorage.setItem(`nexus-hub-hidden-people:${userName}`,JSON.stringify(hiddenPeople)),[hiddenPeople]);useEffect(()=>localStorage.setItem(`nexus-hub-hidden-calendars:${userName}`,JSON.stringify(hiddenCalendars)),[hiddenCalendars])
 const visible=useMemo(()=>{
  const filtered=events.filter(e=>!hiddenPeople.includes(e.personId)&&!hiddenCalendars.includes(e.calendarId))
  // Identical iCloud entries can arrive from more than one subscribed account.
  // Keep one visible copy; do not duplicate appointments or agenda entries.
  const seen=new Set<string>()
  return filtered.filter(e=>{const key=[e.title.trim().toLocaleLowerCase(),e.start,e.end,e.allDay].join('|');if(seen.has(key))return false;seen.add(key);return true})
 },[events,hiddenPeople,hiddenCalendars])
 const byDay=useMemo(()=>{const map=new Map<string,Entry[]>();for(const e of visible){const k=dateOf(e);map.set(k,[...(map.get(k)||[]),e])}for(const items of map.values())items.sort((a,b)=>a.start.localeCompare(b.start));return map},[visible])
 const person=(id:string)=>people.find(p=>p.id===id)
 const eventColor=(e:Entry)=>person(e.personId)?.color||colors[0]
 const chooseDay=(d:Date)=>setSelected(dateKey(d))
 const agenda=(byDay.get(selected)||[]).filter(e=>selected!==dateKey(new Date())||e.allDay||+new Date(e.end)>+clock)
 const changeMonth=(delta:number)=>setCursor(d=>view==='week'?plusDays(d,delta*7):new Date(d.getFullYear(),d.getMonth()+delta,1))
 const addPerson=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError('');try{await request('/api/hub/people','POST',{name,color,email,password});setAdding(false);setName('');setEmail('');setPassword('');setRevision(r=>r+1)}catch(err){setError(err instanceof Error?err.message:'Unable to connect')}finally{setBusy(false)}}
 const removePerson=async(p:Person)=>{if(!window.confirm(`Remove ${p.name} and their iCloud connection from this display?`))return;try{await request(`/api/hub/people/${encodeURIComponent(p.id)}`,'DELETE');setRevision(r=>r+1)}catch(err){setError(String(err))}}
 const renamePerson=async(p:Person)=>{const next=window.prompt('Display name',p.name);if(!next?.trim())return;try{await request(`/api/hub/people/${encodeURIComponent(p.id)}`,'PATCH',{name:next,color:p.color});setRevision(r=>r+1)}catch(err){setError(String(err))}}
 const selectedDate=new Date(`${selected}T12:00:00`)
 return <div className="hub-calendar" data-theme={theme}>
  <header className="hub-header"><div><div className="hub-kicker">NEXUS / HOUSEHOLD</div><h1>Calendar<span>.</span></h1><p>{clock.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</p></div>
   <div className="hub-actions"><div className="hub-clock">{clock.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})}</div><button onClick={()=>void refresh()} aria-label="Refresh" title="Refresh"><RefreshCw size={17}/></button><button onClick={()=>setSettings(v=>!v)} aria-label="Calendar settings" title="Settings"><Settings2 size={17}/></button><button onClick={()=>full?document.exitFullscreen():document.querySelector('.hub-calendar')?.requestFullscreen()} aria-label="Toggle fullscreen" title="Fullscreen">{full?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button></div>
  </header>
  {error&&<p className="hub-error" role="alert">{error}</p>}
  {personalCount===0&&<div className="hub-error" role="status">Connect your iCloud calendar to get started. <button onClick={()=>{setSettings(true);setAdding(true);setName(userName)}}>Connect my calendar</button></div>}
  {personalCount!==null&&householdId&&<p className="hub-household-hint">Your calendars are available. {sharedPeople.length?`${sharedPeople.length} household calendar${sharedPeople.length===1?'':'s'} also available.`:'Household members can share their calendars in Household settings.'}</p>}
  <div className="hub-controls"><div className="hub-nav"><button onClick={()=>changeMonth(-1)} aria-label="Previous"><ChevronLeft size={18}/></button><button onClick={()=>{setCursor(new Date());setSelected(dateKey(new Date()))}}>Today</button><button onClick={()=>changeMonth(1)} aria-label="Next"><ChevronRight size={18}/></button><h2>{view==='week'?`Week of ${from.toLocaleDateString('en-US',{month:'short',day:'numeric'})}`:cursor.toLocaleDateString('en-US',{month:'long',year:'numeric'})}</h2></div>
   <div className="hub-toggle"><button className={view==='week'?'active':''} onClick={()=>setView('week')}>Week</button><button className={view==='month'?'active':''} onClick={()=>setView('month')}>Month</button></div>
  </div>
  <div className="hub-layout"><section className="hub-grid" aria-label="Calendar">
   {view==='week'?<div className="hub-week-scroll"><div className="hub-week"><div className="hub-week-head"><div></div>{days.map(d=><button key={dateKey(d)} onClick={()=>chooseDay(d)} className={selected===dateKey(d)?'chosen':''}><small>{d.toLocaleDateString('en-US',{weekday:'short'})}</small><strong>{d.getDate()}</strong></button>)}</div><div className="hub-week-body"><div className="hub-hours">{Array.from({length:17},(_,i)=><div key={i}>{(i+6)%12||12} {i+6<12?'AM':'PM'}</div>)}</div>{days.map(d=>{const items=(byDay.get(dateKey(d))||[]).filter(e=>!e.allDay);const lanes=overlappingLanes(items);return <div className={`hub-day-track ${dateKey(d)===dateKey(new Date())?'today':''}`} key={dateKey(d)} onClick={()=>chooseDay(d)}>{items.map(e=>{const start=new Date(e.start),end=new Date(e.end);const begin=Math.max(0,start.getHours()*60+start.getMinutes()-360),finish=Math.min(1020,end.getHours()*60+end.getMinutes()-360);if(finish<=begin)return null;const lane=lanes.get(e.id)||{index:0,total:1};return <button key={e.id} className="hub-event" style={{top:`${begin/1020*100}%`,height:`${Math.max(12,(finish-begin)/1020*100)}%`,left:`${lane.index/lane.total*100}%`,width:`${100/lane.total}%`,borderLeftColor:eventColor(e),background:`color-mix(in srgb, ${eventColor(e)} 25%, var(--hub-surface))`}} onClick={x=>{x.stopPropagation();setDetail(e);chooseDay(d)}} title={e.title}><strong>{e.title}</strong><small>{timeOf(e)}</small></button>})}</div>})}</div></div></div>:<><div className="hub-month-head">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><span key={d}>{d}</span>)}</div><div className="hub-month">{days.map(d=>{const entries=byDay.get(dateKey(d))||[];return <button className={`hub-month-cell ${selected===dateKey(d)?'chosen':''} ${d.getMonth()!==cursor.getMonth()?'outside':''}`} key={dateKey(d)} onClick={()=>chooseDay(d)}><strong>{d.getDate()}</strong>{entries.slice(0,2).map(e=><span key={e.id} style={{borderLeftColor:eventColor(e),background:`color-mix(in srgb, ${eventColor(e)} 22%, var(--hub-surface))`}}>{e.title}</span>)}{entries.length>2&&<em>+{entries.length-2} more</em>}</button>})}</div></>}
  </section><aside className="hub-agenda"><div className="hub-agenda-head"><small>{selected===dateKey(new Date())?'REST OF TODAY':'DAY AT A GLANCE'}</small><h2>{selectedDate.toLocaleDateString('en-US',{weekday:'long'})}</h2><p>{selectedDate.toLocaleDateString('en-US',{month:'long',day:'numeric'})}</p></div><div className={`hub-agenda-list ${agenda.length>7?'dense':''} ${agenda.length>13?'very-dense':''}`} style={{'--agenda-count':Math.max(1,agenda.length)} as React.CSSProperties}>{agenda.length?agenda.map(e=><button key={e.id} onClick={()=>setDetail(e)} style={{borderLeftColor:eventColor(e),background:`color-mix(in srgb, ${eventColor(e)} 18%, var(--hub-surface))`}}><small>{timeOf(e)}</small><strong>{e.title}</strong><span>{person(e.personId)?.name}</span></button>):<p className="hub-empty">No upcoming events.</p>}</div></aside></div>
  {detail&&<div className="hub-overlay" onClick={()=>setDetail(null)}><div className="hub-dialog" onClick={e=>e.stopPropagation()}><button className="hub-close" onClick={()=>setDetail(null)} aria-label="Close"><X/></button><small>{person(detail.personId)?.name}</small><h2>{detail.title}</h2><p>{new Date(detail.start).toLocaleString('en-US',{dateStyle:'full',timeStyle:detail.allDay?undefined:'short'})}</p><p>{detail.allDay?'All day':`Until ${new Date(detail.end).toLocaleTimeString('en-US',{timeStyle:'short'})}`}</p></div></div>}
  {settings&&<div className="hub-overlay" onClick={()=>setSettings(false)}><div className="hub-settings" onClick={e=>e.stopPropagation()}>
   <div className="hub-settings-heading"><div><small>HOUSEHOLD / SETTINGS</small><h2>Calendar visibility</h2></div><button onClick={()=>setSettings(false)} aria-label="Close"><X/></button></div>
   <p>Choose which calendars appear in your view. Your choices do not change what other household members see.</p>
   {people.map(p=>{const personCalendars=calendars.filter(c=>c.personId===p.id);const shared=sharedPeople.some(sp=>sp.id===p.id);const allVisible=!hiddenPeople.includes(p.id)&&personCalendars.every(c=>!hiddenCalendars.includes(c.id));return <section key={p.id} className="hub-person-card">
    <div className="hub-person-title"><i style={{background:p.color}}/><div><strong>{p.name}</strong><small>{shared?'Shared household calendars':'Your calendar connection'} · {p.email}</small></div>{!shared&&<><button onClick={()=>renamePerson(p)}>Edit</button><button onClick={()=>removePerson(p)} title="Remove connection" aria-label={`Remove ${p.name}`}><Trash2 size={15}/></button></>}</div>
    <div className="hub-person-actions"><button type="button" onClick={()=>{setHiddenPeople(old=>old.filter(id=>id!==p.id));setHiddenCalendars(old=>old.filter(id=>!personCalendars.some(c=>c.id===id)))}} disabled={allVisible}>Show all</button><button type="button" onClick={()=>{setHiddenPeople(old=>old.filter(id=>id!==p.id));setHiddenCalendars(old=>[...new Set([...old,...personCalendars.map(c=>c.id)])])}} disabled={personCalendars.length===0||personCalendars.every(c=>hiddenCalendars.includes(c.id))}>Hide all</button></div>
    <div className="hub-cal-list">{personCalendars.length?personCalendars.map(c=><label key={c.id}><input type="checkbox" checked={!hiddenPeople.includes(p.id)&&!hiddenCalendars.includes(c.id)} onChange={()=>{setHiddenPeople(old=>old.filter(id=>id!==p.id));setHiddenCalendars(old=>old.includes(c.id)?old.filter(id=>id!==c.id):[...old,c.id])}}/><span>{c.name}</span></label>):<p className="hub-cal-empty">No calendars available from this connection.</p>}</div>
   </section>})}
   {people.length===0&&personalCount!==null&&<p>No calendars connected yet.</p>}
   <div className="hub-connection-heading">Your iCloud connections</div>
   <p>Connections are managed by their owners. Shared household calendars are read-only.</p>
   {!adding?(personalCount===0?<button className="hub-add" onClick={()=>{setAdding(true);setName(userName)}}><Plus size={17}/> Connect my iCloud</button>:null):<form className="hub-add-form" onSubmit={addPerson}><h3>Connect your iCloud calendar</h3><label>Calendar display name<input required maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Display name"/></label><label>Color<div className="hub-colors">{colors.map(c=><button key={c} type="button" aria-label={`Choose ${c}`} aria-pressed={color===c} className={color===c?'selected':''} style={{background:c}} onClick={()=>setColor(c)}/>)}</div><input aria-label="Custom hex color" type="color" value={color} onChange={e=>setColor(e.target.value)}/></label><label>Apple Account email<input required type="email" autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>App-specific password<input required type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><p>Use an Apple app-specific password, not your Apple Account sign-in password. Connections are read-only.</p><div className="hub-form-actions"><button type="button" onClick={()=>setAdding(false)}>Cancel</button><button disabled={busy} type="submit">{busy?'Verifying…':'Connect calendar'}</button></div></form>}
  </div></div>}
 </div>
}
