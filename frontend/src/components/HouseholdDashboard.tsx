import HouseholdCountdowns from './HouseholdCountdowns'
import { useEffect, useState } from 'react'
import { CalendarDays, ClipboardList, Clock3, UtensilsCrossed, ArrowUpRight, Lightbulb, Sun, CheckCircle2, Plus, Settings2 } from 'lucide-react'
import './HouseholdDashboard.css'
import { buildCalendarDisplay, readCalendarPreferences, CALENDAR_PREFS_CHANGED, type CalendarEntry, type CalendarPerson } from './calendarDisplay'

type Task={id:string;title:string;status:string;assignedUserId:string|null;dueDate:string|null;projectId:string|null}
type Event=CalendarEntry
type Meal={id:string;mealDate:string;mealType:string;title:string}
type Member={id:string;name:string}
const dayKey=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
const timeLabel=(e:Event)=>e.allDay?'All day':new Date(e.start).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
async function get<T>(url:string):Promise<T>{const r=await fetch(url,{credentials:'include',cache:'no-store'});if(!r.ok)throw new Error('Unable to load household information');return r.json() as Promise<T>}
export default function HouseholdDashboard({householdId,userId,userName,onNavigate}:{householdId:string;userId:string;userName:string;onNavigate:(page:string)=>void}){
 const [tasks,setTasks]=useState<Task[]>([]),[events,setEvents]=useState<Event[]>([]),[calendarPeople,setCalendarPeople]=useState<CalendarPerson[]>([]),[prefsRevision,setPrefsRevision]=useState(0),[meals,setMeals]=useState<Meal[]>([]),[members,setMembers]=useState<Member[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 const [today,setToday]=useState(()=>new Date())
 useEffect(()=>{const update=()=>setPrefsRevision(n=>n+1);window.addEventListener(CALENDAR_PREFS_CHANGED,update);window.addEventListener('storage',update);return()=>{window.removeEventListener(CALENDAR_PREFS_CHANGED,update);window.removeEventListener('storage',update)}},[])
 useEffect(()=>{let cancelled=false;const load=async()=>{
  const start=new Date();start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+7)
  const range=`from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`
  const settled=await Promise.allSettled([
   householdId?get<Task[]>(`/api/households/${encodeURIComponent(householdId)}/tasks`):Promise.resolve([]),
   get<{events:Event[]}>(`/api/hub/events?${range}`),
   householdId?get<{events:Event[]}>(`/api/households/${encodeURIComponent(householdId)}/events?${range}`):Promise.resolve({events:[]}),
   get<Meal[]>('/api/hub/meals'),
   householdId?get<Member[]>(`/api/households/${encodeURIComponent(householdId)}/members`):Promise.resolve([]),
   get<CalendarPerson[]>('/api/hub/people'),
   householdId?get<{personId:string;name:string;color:string;email:string}[]>(`/api/households/${encodeURIComponent(householdId)}/calendar-shares`):Promise.resolve([])
  ])
  if(cancelled)return
  const value=<T,>(i:number,fallback:T):T=>settled[i].status==='fulfilled'?(settled[i] as PromiseFulfilledResult<T>).value:fallback
  setTasks(value(0,[] as Task[]));const personal=value(1,{events:[] as Event[]}).events;const shared=value(2,{events:[] as Event[]}).events
  const ownPeople=value(5,[] as CalendarPerson[]);const ownIds=new Set(ownPeople.map(p=>p.id));const shares=value(6,[] as {personId:string;name:string;color:string;email:string}[])
  setCalendarPeople([...ownPeople,...shares.filter(p=>!ownIds.has(p.personId)).map(p=>({id:p.personId,name:p.name,color:p.color,email:p.email}))])
  const ownEventIds=new Set(personal.map(e=>e.id));setEvents([...personal,...shared.filter(e=>!ownIds.has(e.personId)&&!ownEventIds.has(e.id))])
  setMeals(value(3,[] as Meal[]));setMembers(value(4,[] as Member[]));setError(settled.some(x=>x.status==='rejected')?'Some dashboard information could not be loaded.':'');setLoading(false)
 };setLoading(true);void load();const interval=window.setInterval(()=>{setToday(new Date());void load()},300000);return()=>{cancelled=true;clearInterval(interval)}},[householdId,userId])
 const date=dayKey(today),name=userName.split(' ')[0]
 const active=tasks.filter(t=>t.status==='In Progress')
 const assigned=tasks.filter(t=>t.assignedUserId===userId&&t.status!=='Complete'&&t.status!=='Parking Lot')
 const due=tasks.filter(t=>t.dueDate&&t.dueDate<=date&&t.status!=='Complete'&&t.status!=='Parking Lot')
 const display=buildCalendarDisplay(events,calendarPeople,readCalendarPreferences(userName,householdId))
 void prefsRevision
 const todaysEvents=display.visible.filter(e=>e.allDay?e.start.slice(0,10)===date:dayKey(new Date(e.start))===date)
 const upcoming=events.find(e=>!e.allDay&&new Date(e.start).getTime()>today.getTime())
 const todaysMeals=meals.filter(m=>m.mealDate===date)
 const personName=(id:string)=>members.find(m=>m.id===id)?.name||'Household'
 const owner=(e:Event)=>display.ownerName(e)
 const eventBackground=(e:Event)=>{const colors=display.colorsByEvent.get([e.title.trim().toLowerCase(),e.start,e.end,e.allDay].join('|'))||[display.ownerColor(e)];return colors.length>1?`linear-gradient(90deg, ${colors.map((color,i)=>`color-mix(in srgb, ${color} 18%, var(--hero-bg)) ${i/colors.length*100}% ${(i+1)/colors.length*100}%`).join(', ')})`:`color-mix(in srgb, ${colors[0]} 18%, var(--hero-bg))`}
 const openCalendarSettings=()=>{sessionStorage.setItem('nexus-open-calendar-settings','1');onNavigate('Calendar')}
 const ideas=tasks.filter(t=>t.status==='Parking Lot').length
 const completed=tasks.filter(t=>t.status==='Complete').length
 return <div className="nexus-dashboard">
  <div className="dashboard-intro"><div><div className="eyebrow">NEXUS / HOME</div><h1>Good {today.getHours()<12?'morning':today.getHours()<17?'afternoon':'evening'}, {name}<span>.</span></h1><p>{today.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})} · {householdId?'Your household overview':'Your personal overview'}</p></div><Sun className="dashboard-sun" size={29}/></div>
  <HouseholdCountdowns householdId={householdId}/>
  {error&&<p className="dashboard-warning" role="status">{error}</p>}
  {loading?<p className="dashboard-muted">Loading your day…</p>:<>
   <div className="dashboard-highlights">
    <button className="dashboard-highlight dashboard-highlight-schedule" onClick={()=>onNavigate('Calendar')}><span className="dashboard-highlight-label"><CalendarDays size={17}/> TODAY'S SCHEDULE</span><strong>{todaysEvents.length}</strong><span>events on today's calendar</span><small>{upcoming?`Up next · ${upcoming.title} · ${timeLabel(upcoming)}`:'No more upcoming events'}</small></button>
    <button className="dashboard-highlight dashboard-highlight-assigned" onClick={()=>onNavigate('To-do List')}><span className="dashboard-highlight-label"><ClipboardList size={17}/> YOUR TASKS</span><strong>{assigned.length}</strong><span>assigned to you</span><small>{due.length?`${due.length} due or overdue`:'No overdue tasks'}</small></button>
    <button className="dashboard-highlight dashboard-highlight-progress" onClick={()=>onNavigate('To-do List')}><span className="dashboard-highlight-label"><CheckCircle2 size={17}/> HOUSEHOLD PROGRESS</span><strong>{active.length}</strong><span>tasks in progress</span><small>{completed} completed · {ideas} ideas</small></button>
   </div>
   <div className="dashboard-feature-grid">
    <section className="dashboard-panel dashboard-agenda"><header><span><CalendarDays size={18}/> Day at a glance</span><span className="dashboard-panel-subtitle">{today.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})} <button type="button" aria-label="Calendar visibility settings" title="Calendar visibility settings" onClick={openCalendarSettings}><Settings2 size={15}/></button></span></header>
     {todaysEvents.length?<div className="dashboard-agenda-list">{todaysEvents.map(e=><div key={e.id} className="dashboard-agenda-event" style={{borderLeftColor:display.ownerColor(e),background:eventBackground(e)}}><time>{timeLabel(e)}</time><strong>{e.title}</strong><span>{owner(e)}</span></div>)}</div>:<p className="dashboard-muted">Nothing on the calendar today.</p>}
    </section>
    <div className="dashboard-side-stack">
     <section className="dashboard-panel dashboard-meal"><header><span><UtensilsCrossed size={18}/> Today's meals</span><button onClick={()=>onNavigate('Meals')}>Meal plan <ArrowUpRight size={15}/></button></header>{todaysMeals.length?<div className="dashboard-items">{todaysMeals.map(m=><div key={m.id} className="dashboard-task"><small>{m.mealType}</small><strong>{m.title}</strong></div>)}</div>:<div className="dashboard-empty-meal"><strong>Nothing planned yet.</strong><p>Have dinner figured out? Add it to the meal plan.</p><button onClick={()=>onNavigate('Meals')}><Plus size={15}/> Plan a meal</button></div>}</section>
     <section className="dashboard-panel dashboard-priorities"><header><span><Clock3 size={18}/> Your priorities</span><button onClick={()=>onNavigate('To-do List')}>Tasks <ArrowUpRight size={15}/></button></header>{assigned.length?<div className="dashboard-items">{[...assigned].sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).slice(0,5).map(t=><div key={t.id} className="dashboard-task"><strong>{t.title}</strong><small>{t.status}{t.dueDate?` · Due ${t.dueDate}`:''}</small></div>)}</div>:<p className="dashboard-muted">Nothing assigned to you right now.</p>}</section>
     <section className="dashboard-panel dashboard-activity"><header><span><ClipboardList size={18}/> Household work</span><button onClick={()=>onNavigate('To-do List')}>Board <ArrowUpRight size={15}/></button></header>{active.length?<div className="dashboard-items">{active.slice(0,4).map(t=><div key={t.id} className="dashboard-task"><strong>{t.title}</strong><small>{t.assignedUserId?personName(t.assignedUserId):'Unassigned'}</small></div>)}</div>:<p className="dashboard-muted">No tasks in progress.</p>}<div className="dashboard-work-footer"><span>{ideas} ideas in Parking Lot</span><span>{completed} completed</span></div></section>
    </div>
   </div>
   <div className="dashboard-actions"><span>QUICK ACTIONS</span><button onClick={()=>onNavigate('To-do List')}><Plus size={15}/> New task</button><button onClick={()=>onNavigate('Meals')}><UtensilsCrossed size={15}/> Plan a meal</button><button onClick={()=>onNavigate('Calendar')}><CalendarDays size={15}/> Calendar <ArrowUpRight size={14}/></button><button onClick={()=>onNavigate('To-do List')}><Lightbulb size={15}/> Parking Lot</button></div>
  </>}
 </div>
}
