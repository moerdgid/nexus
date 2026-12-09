import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Clock3, LayoutGrid } from 'lucide-react'
import './Calendar.css'

type Event = { id: number; title: string; date: string; time: string; duration: number; calendar: 'personal' | 'work' }
const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const sampleEvents = (today: Date): Event[] => {
  const at = (offset: number) => { const d = new Date(today); d.setDate(d.getDate() + offset); return keyOf(d) }
  return [
    { id: 1, title: 'Weekly planning', date: at(0), time: '9:00 AM', duration: 60, calendar: 'work' },
    { id: 2, title: 'Evening plans', date: at(0), time: '6:30 PM', duration: 60, calendar: 'personal' },
    { id: 3, title: 'Project review', date: at(2), time: '11:00 AM', duration: 60, calendar: 'work' },
    { id: 4, title: 'Dinner', date: at(4), time: '7:00 PM', duration: 60, calendar: 'personal' },
    { id: 5, title: 'Team sync', date: at(7), time: '10:00 AM', duration: 60, calendar: 'work' },
    { id: 6, title: 'Weekend plans', date: at(10), time: '1:00 PM', duration: 60, calendar: 'personal' },
  ]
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
  const [showPersonal, setShowPersonal] = useState(true)
  const events = useMemo(() => sampleEvents(today), [today])
  const visibleEvents = events.filter(e => e.calendar === 'work' ? showWork : showPersonal)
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
    <div className="calendar-topline"><div><span className="calendar-kicker">NEXUS / CALENDAR</span><h1>Your calendar<span className="calendar-period"> / {monthLabel}</span></h1><p>One place for what matters, at work and at home.</p></div><div className="calendar-preview-tag">DEMO EVENTS · NOT SYNCED</div></div>
    <div className="calendar-layout"><section className="calendar-board" aria-label="Calendar">
      <div className="calendar-toolbar"><div className="calendar-nav"><button type="button" onClick={() => changePeriod(-1)} aria-label="Previous period"><ChevronLeft size={19}/></button><button type="button" className="calendar-today" onClick={resetToday}>Today</button><button type="button" onClick={() => changePeriod(1)} aria-label="Next period"><ChevronRight size={19}/></button><strong>{view === 'month' ? monthLabel : `Week of ${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}</strong></div><div className="calendar-switch" aria-label="Calendar view"><button className={view === 'month' ? 'chosen' : ''} onClick={() => setView('month')}><LayoutGrid size={14}/> Month</button><button className={view === 'week' ? 'chosen' : ''} onClick={() => setView('week')}><CalendarDays size={14}/> Week</button></div></div>
      {view === 'week' ? <div className="calendar-time-scroll"><div className="calendar-time-grid">
        <div className="calendar-time-heading"><span className="calendar-time-corner"/>{days.map(day => <button type="button" key={keyOf(day)} className={`calendar-time-dayhead ${keyOf(day) === selected ? 'selected' : ''}`} onClick={() => setSelected(keyOf(day))}><span>{weekdays[day.getDay()]}</span><strong>{day.getDate()}</strong></button>)}</div>
        <div className="calendar-time-body"><div className="calendar-hour-labels">{Array.from({length:END_HOUR-START_HOUR},(_,i) => <div key={i} className="calendar-hour-label">{(START_HOUR+i)%12 || 12} {(START_HOUR+i)<12?'AM':'PM'}</div>)}</div>{days.map(day => { const date=keyOf(day); const items=visibleEvents.filter(e=>e.date===date).sort((a,b)=>minutesOf(a.time)-minutesOf(b.time)); return <div key={date} className={`calendar-time-column ${date===keyOf(today)?'is-today':''}`} onClick={() => setSelected(date)}>{items.map(e=>{const start=minutesOf(e.time); const concurrent=items.filter(other=>minutesOf(other.time)<start+e.duration && minutesOf(other.time)+other.duration>start);const slot=concurrent.findIndex(other=>other.id===e.id);return <div key={e.id} className={`calendar-time-event ${e.calendar}`} style={{top:`${(start-START_HOUR*60)/60*HOUR_HEIGHT}px`,height:`${Math.max(28,e.duration/60*HOUR_HEIGHT-3)}px`,left:`calc(${Math.max(0,slot)}/${concurrent.length} * 100% + 2px)`,width:`calc(100% / ${concurrent.length} - 4px)`}} title={`${e.title} · ${e.time}`}><strong>{e.title}</strong><span>{e.time}</span></div>})}{date===keyOf(clock)&&clock.getHours()>=START_HOUR&&clock.getHours()<END_HOUR&&<div className="calendar-now-line" style={{top:`${(clock.getHours()+clock.getMinutes()/60-START_HOUR)*HOUR_HEIGHT}px`}}/>}</div>})}</div>
      </div></div> : <><div className="calendar-weekdays">{weekdays.map(d => <span key={d}>{d}</span>)}</div>
      <div className="calendar-days">{days.map(day => { const date = keyOf(day); const items = visibleEvents.filter(e => e.date === date); return <button key={date} type="button" onClick={() => { setSelected(date); setCursor(day) }} className={`calendar-day ${day.getMonth() !== cursor.getMonth() && view === 'month' ? 'outside' : ''} ${date === selected ? 'selected' : ''} ${date === keyOf(today) ? 'current' : ''}`} aria-label={day.toDateString()} aria-pressed={date === selected}><span className="calendar-day-number">{day.getDate()}</span><span className="calendar-event-stack">{items.slice(0,3).map(e => <span key={e.id} className={`calendar-event ${e.calendar}`}>{e.title}</span>)}</span></button> })}</div>
      </>}
      <div className="calendar-board-footer"><span><i className="calendar-dot work"/> Work</span><span><i className="calendar-dot personal"/> Personal</span><span className="calendar-footer-note">Select a day to see details</span></div>
    </section><aside className="calendar-side"><section className="calendar-side-card"><span className="calendar-kicker">SELECTED DAY</span><h2>{selectedDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>{selectedEvents.length ? selectedEvents.map(e => <div key={e.id} className={`calendar-agenda-item ${e.calendar}`}><span>{e.time}</span><strong>{e.title}</strong><small>{e.calendar === 'work' ? 'Work' : 'Personal'}</small></div>) : <p className="calendar-muted">Nothing scheduled for this day.</p>}</section><section className="calendar-side-card"><span className="calendar-kicker">YOUR CALENDARS</span><label className="calendar-filter"><input type="checkbox" checked={showWork} onChange={e => setShowWork(e.target.checked)}/><i className="calendar-dot work"/> Work <small>Microsoft 365</small></label><label className="calendar-filter"><input type="checkbox" checked={showPersonal} onChange={e => setShowPersonal(e.target.checked)}/><i className="calendar-dot personal"/> Personal <small>iCloud</small></label><p className="calendar-muted">Connections will be added in a later step.</p></section><section className="calendar-side-card"><span className="calendar-kicker">COMING UP</span>{upcoming.length ? upcoming.map(e => <div key={e.id} className="calendar-upcoming"><span>{new Date(`${e.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><div><strong>{e.title}</strong><small><Clock3 size={12}/>{e.time}</small></div><i className={`calendar-dot ${e.calendar}`}/></div>) : <p className="calendar-muted">No upcoming events.</p>}</section></aside></div>
  </div>
}
