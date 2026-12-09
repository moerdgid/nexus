import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Clock3, LayoutGrid } from 'lucide-react'
import './Calendar.css'

type Event = { id: string; title: string; date: string; time: string; duration: number; calendar: 'personal' | 'work'; allDay: boolean; calendarId: string }
type RemoteEvent = { id: string; title: string; start: string; end: string; allDay: boolean; calendar: 'personal'; calendarId: string }
type ICloudCalendar = { id: string; name: string }
const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const formatTime = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
function convertEvent(e: RemoteEvent): Event {
  const start = e.allDay ? new Date(`${e.start}T00:00:00`) : new Date(e.start)
  const end = e.allDay ? new Date(`${e.end}T00:00:00`) : new Date(e.end)
  return { id: e.id, title: e.title, date: keyOf(start), time: e.allDay ? 'All day' : formatTime(start), duration: e.allDay ? 60 : Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000)), calendar: e.calendar, allDay: e.allDay, calendarId: e.calendarId }
}
const minutesOf = (time: string) => { const match = time.match(/(\d+):(\d+)\s*(AM|PM)/i); if (!match) return 0; return (Number(match[1]) % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(match[2]) }
const HOUR_HEIGHT = 72
const START_HOUR = 6
const END_HOUR = 23
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function Calendar() {
  const [today] = useState(() => startOfDay(new Date()))
  const [cursor, setCursor] = useState(() => startOfDay(new Date()))
  const [selected, setSelected] = useState(() => keyOf(new Date()))
  const [view, setView] = useState<'month' | 'week'>('week')
  const [showWork, setShowWork] = useState(true)
  const [calendars, setCalendars] = useState<ICloudCalendar[]>([])
  const [hiddenCalendars, setHiddenCalendars] = useState<string[]>([])
  const [viewerId,setViewerId] = useState('')
  useEffect(() => { fetch('/api/me',{credentials:'include'}).then(r=>r.json()).then(data=>{if(typeof data.id==='string'){setViewerId(data.id);try{setHiddenCalendars(JSON.parse(localStorage.getItem(`nexus-hidden-icloud-calendars:${data.id}`)||'[]'))}catch{setHiddenCalendars([])}}}).catch(()=>{}) },[])
  const [connection, setConnection] = useState<{connected:boolean;email?:string|null;legacy?:boolean}|null>(null)
  const [connectionEmail,setConnectionEmail] = useState('')
  const [connectionPassword,setConnectionPassword] = useState('')
  const [connecting,setConnecting] = useState(false)
  const [connectionMessage,setConnectionMessage] = useState('')
  const [refreshToken,setRefreshToken] = useState(0)
  useEffect(() => { fetch('/api/calendar/connection',{credentials:'include'}).then(r=>r.ok?r.json():null).then(setConnection).catch(()=>{}) },[refreshToken])
  const toggleCalendar = (id:string) => setHiddenCalendars(current => {
    const next=current.includes(id)?current.filter(x=>x!==id):[...current,id]
    if(viewerId) localStorage.setItem(`nexus-hidden-icloud-calendars:${viewerId}`,JSON.stringify(next))
    return next
  })
  const connect = async () => {
    setConnecting(true);setConnectionMessage('')
    try {
      const r=await fetch('/api/calendar/connection',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:connectionEmail,password:connectionPassword})})
      const result=await r.json() as {error?:string}
      if(!r.ok) throw new Error(result.error||'Connection failed')
      setConnectionPassword('');setRefreshToken(n=>n+1)
    } catch(error) {setConnectionMessage(error instanceof Error?error.message:'Connection failed')}
    finally {setConnecting(false)}
  }
  const [events, setEvents] = useState<Event[]>([])
  const [syncError, setSyncError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const range = useMemo(() => {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), -6)
    const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 15)
    return { from: start.toISOString(), to: end.toISOString() }
  }, [cursor.getFullYear(), cursor.getMonth()])
  useEffect(() => {
    const controller = new AbortController()
    setSyncing(true)
    fetch(`/api/calendar/events?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`, { credentials: 'include', signal: controller.signal })
      .then(async response => { const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Calendar sync failed'); return body as { events: RemoteEvent[]; calendars: ICloudCalendar[] } })
      .then(body => { setEvents(body.events.map(convertEvent)); setCalendars(body.calendars||[]); setSyncError('') })
      .catch(error => { if (!controller.signal.aborted) { setSyncError(error instanceof Error ? error.message : 'Calendar sync failed'); setEvents([]) } })
      .finally(() => { if (!controller.signal.aborted) setSyncing(false) })
    return () => controller.abort()
  }, [range.from, range.to, refreshToken])
  const visibleEvents = events.filter(e => e.calendar === 'work' ? showWork : !hiddenCalendars.includes(e.calendarId))
  const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const gridStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  gridStart.setDate(gridStart.getDate() - gridStart.getDay())
  const selectedDate = new Date(`${selected}T12:00:00`)
  const weekStart = new Date(selectedDate)
  weekStart.setDate(weekStart.getDate() - weekStart.getDay())
  const days = Array.from({ length: view === 'month' ? 42 : 7 }, (_, i) => {
    const d = new Date(view === 'month' ? gridStart : weekStart)
    d.setDate(d.getDate() + i)
    return d
  })
  const changePeriod = (direction: number) => {
    if (view === 'month') setCursor(d => new Date(d.getFullYear(), d.getMonth() + direction, 1))
    else { const d = new Date(selectedDate); d.setDate(d.getDate() + 7 * direction); setSelected(keyOf(d)); setCursor(d) }
  }
  const resetToday = () => { setCursor(today); setSelected(keyOf(today)) }
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => { const timer = window.setInterval(() => setClock(new Date()), 60000); return () => window.clearInterval(timer) }, [])
  const upcoming = [...visibleEvents].filter(e => e.date >= keyOf(today)).sort((a,b) => a.date.localeCompare(b.date)).slice(0, 5)
  const selectedEvents = visibleEvents.filter(e => e.date === selected)
  return <div className="nexus-calendar">
    <div className="calendar-topline"><div><span className="calendar-kicker">NEXUS / CALENDAR</span><h1>Your calendar<span className="calendar-period"> / {monthLabel}</span></h1><p>One place for what matters, at work and at home.</p></div><div className="calendar-preview-tag">{syncing ? 'SYNCING ICLOUD…' : syncError ? 'ICLOUD CONNECTION ERROR' : 'ICLOUD · READ ONLY'}</div></div>
    {syncError && <p role="alert" className="calendar-sync-error">{syncError}</p>}<div className="calendar-layout"><section className="calendar-board" aria-label="Calendar">
      <div className="calendar-toolbar"><div className="calendar-nav"><button type="button" onClick={() => changePeriod(-1)} aria-label="Previous period"><ChevronLeft size={19}/></button><button type="button" className="calendar-today" onClick={resetToday}>Today</button><button type="button" onClick={() => changePeriod(1)} aria-label="Next period"><ChevronRight size={19}/></button><strong>{view === 'month' ? monthLabel : `Week of ${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}</strong></div><div className="calendar-switch" aria-label="Calendar view"><button className={view === 'month' ? 'chosen' : ''} onClick={() => setView('month')}><LayoutGrid size={14}/> Month</button><button className={view === 'week' ? 'chosen' : ''} onClick={() => setView('week')}><CalendarDays size={14}/> Week</button></div></div>
      {view === 'week' ? <div className="calendar-time-scroll"><div className="calendar-time-grid">
        <div className="calendar-time-heading"><span className="calendar-time-corner"/>{days.map(day => <button type="button" key={keyOf(day)} className={`calendar-time-dayhead ${keyOf(day) === selected ? 'selected' : ''}`} onClick={() => setSelected(keyOf(day))}><span>{weekdays[day.getDay()]}</span><strong>{day.getDate()}</strong></button>)}</div>
        <div className="calendar-time-body"><div className="calendar-hour-labels">{Array.from({length:END_HOUR-START_HOUR},(_,i) => <div key={i} className="calendar-hour-label">{(START_HOUR+i)%12 || 12} {(START_HOUR+i)<12?'AM':'PM'}</div>)}</div>{days.map(day => { const date=keyOf(day); const items=visibleEvents.filter(e=>e.date===date).sort((a,b)=>minutesOf(a.time)-minutesOf(b.time)); return <div key={date} className={`calendar-time-column ${date===keyOf(today)?'is-today':''}`} onClick={() => setSelected(date)}>{items.map(e=>{const start=e.allDay ? START_HOUR*60 : minutesOf(e.time); const concurrent=items.filter(other=>(other.allDay?START_HOUR*60:minutesOf(other.time))<start+e.duration && (other.allDay?START_HOUR*60:minutesOf(other.time))+other.duration>start);const slot=concurrent.findIndex(other=>other.id===e.id);return <div key={e.id} className={`calendar-time-event ${e.calendar}`} style={{top:`${(start-START_HOUR*60)/60*HOUR_HEIGHT}px`,height:`${Math.max(28,e.duration/60*HOUR_HEIGHT-3)}px`,left:`calc(${Math.max(0,slot)}/${concurrent.length} * 100% + 2px)`,width:`calc(100% / ${concurrent.length} - 4px)`}} title={`${e.title} · ${e.time}`}><strong>{e.title}</strong><span>{e.time}</span></div>})}{date===keyOf(clock)&&clock.getHours()>=START_HOUR&&clock.getHours()<END_HOUR&&<div className="calendar-now-line" style={{top:`${(clock.getHours()+clock.getMinutes()/60-START_HOUR)*HOUR_HEIGHT}px`}}/>}</div>})}</div>
      </div></div> : <><div className="calendar-weekdays">{weekdays.map(d => <span key={d}>{d}</span>)}</div>
      <div className="calendar-days">{days.map(day => { const date = keyOf(day); const items = visibleEvents.filter(e => e.date === date); return <button key={date} type="button" onClick={() => { setSelected(date); setCursor(day) }} className={`calendar-day ${day.getMonth() !== cursor.getMonth() && view === 'month' ? 'outside' : ''} ${date === selected ? 'selected' : ''} ${date === keyOf(today) ? 'current' : ''}`} aria-label={day.toDateString()} aria-pressed={date === selected}><span className="calendar-day-number">{day.getDate()}</span><span className="calendar-event-stack">{items.slice(0,3).map(e => <span key={e.id} className={`calendar-event ${e.calendar}`}>{e.title}</span>)}</span></button> })}</div>
      </>}
      <div className="calendar-board-footer"><span><i className="calendar-dot work"/> Work</span><span><i className="calendar-dot personal"/> Personal</span><span className="calendar-footer-note">Select a day to see details</span></div>
    </section><aside className="calendar-side"><section className="calendar-side-card"><span className="calendar-kicker">SELECTED DAY</span><h2>{selectedDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>{selectedEvents.length ? selectedEvents.map(e => <div key={e.id} className={`calendar-agenda-item ${e.calendar}`}><span>{e.time}</span><strong>{e.title}</strong><small>{e.calendar === 'work' ? 'Work' : 'Personal'}</small></div>) : <p className="calendar-muted">Nothing scheduled for this day.</p>}</section><section className="calendar-side-card"><span className="calendar-kicker">YOUR CALENDARS</span><label className="calendar-filter"><input type="checkbox" checked={showWork} onChange={e => setShowWork(e.target.checked)}/><i className="calendar-dot work"/> Work <small>Not connected</small></label>{calendars.map(cal=><label key={cal.id} className="calendar-filter"><input type="checkbox" checked={!hiddenCalendars.includes(cal.id)} onChange={()=>toggleCalendar(cal.id)}/><i className="calendar-dot personal"/><span className="calendar-filter-name" title={cal.name}>{cal.name}</span><small>iCloud</small></label>)}
    {!connection?.connected && <div className="calendar-connect"><p className="calendar-muted">Connect your own iCloud account.</p><input type="email" placeholder="Apple Account email" value={connectionEmail} onChange={e=>setConnectionEmail(e.target.value)} aria-label="Apple Account email"/><input type="password" placeholder="App-specific password" value={connectionPassword} onChange={e=>setConnectionPassword(e.target.value)} aria-label="App-specific password"/><button type="button" disabled={connecting||!connectionEmail||!connectionPassword} onClick={connect}>{connecting?'Connecting…':'Connect iCloud'}</button>{connectionMessage&&<p role="alert">{connectionMessage}</p>}</div>}
    {connection?.connected&&<p className="calendar-muted">Connected: {connection.email}</p>}
    <p className="calendar-muted">iCloud is read-only. Microsoft 365 integration is coming next.</p></section><section className="calendar-side-card"><span className="calendar-kicker">COMING UP</span>{upcoming.length ? upcoming.map(e => <div key={e.id} className="calendar-upcoming"><span>{new Date(`${e.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><div><strong>{e.title}</strong><small><Clock3 size={12}/>{e.time}</small></div><i className={`calendar-dot ${e.calendar}`}/></div>) : <p className="calendar-muted">No upcoming events.</p>}</section></aside></div>
  </div>
}
