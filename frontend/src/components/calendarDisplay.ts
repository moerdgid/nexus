export type CalendarEntry = {id:string;title:string;start:string;end:string;allDay:boolean;calendarId:string;personId:string}
export type CalendarPerson = {id:string;name:string;color:string;email?:string}
export type CalendarPreferences = {hiddenPeople:string[];hiddenCalendars:string[];calendarOwners:Record<string,string>}
export const CALENDAR_PREFS_CHANGED='nexus:calendar-preferences-changed'
function read<T>(key:string,fallback:T):T{try{return JSON.parse(localStorage.getItem(key)||'') as T}catch{return fallback}}
export function readCalendarPreferences(userName:string,householdId:string):CalendarPreferences{return {hiddenPeople:read(`nexus-hub-hidden-people:${userName}`,[]),hiddenCalendars:read(`nexus-hub-hidden-calendars:${userName}`,[]),calendarOwners:read(`nexus-calendar-owners:${userName}:${householdId}`,{})}}
export function announceCalendarPreferencesChanged(){window.dispatchEvent(new Event(CALENDAR_PREFS_CHANGED))}
export const calendarEventKey=(e:CalendarEntry)=>[e.title.trim().toLowerCase(),e.start,e.end,e.allDay].join('|')
export function buildCalendarDisplay(events:CalendarEntry[],people:CalendarPerson[],preferences:CalendarPreferences){
 const enabled=events.filter(e=>!preferences.hiddenPeople.includes(e.personId)&&!preferences.hiddenCalendars.includes(e.calendarId))
 const ownerId=(e:CalendarEntry)=>preferences.calendarOwners[e.calendarId]||e.personId
 const ownerName=(e:CalendarEntry)=>people.find(p=>p.id===ownerId(e))?.name||'Household'
 const ownerColor=(e:CalendarEntry)=>people.find(p=>p.id===ownerId(e))?.color||'#91A78D'
 const colorsByEvent=new Map<string,string[]>()
 for(const e of enabled){const key=calendarEventKey(e),arr=colorsByEvent.get(key)||[],color=ownerColor(e);if(!arr.includes(color))arr.push(color);colorsByEvent.set(key,arr)}
 const seen=new Set<string>()
 const visible=[...enabled].sort((a,b)=>{const x=preferences.calendarOwners[a.calendarId]&&preferences.calendarOwners[a.calendarId]!==a.personId?0:1;const y=preferences.calendarOwners[b.calendarId]&&preferences.calendarOwners[b.calendarId]!==b.personId?0:1;return x-y}).filter(e=>{const key=calendarEventKey(e);if(seen.has(key))return false;seen.add(key);return true}).sort((a,b)=>a.start.localeCompare(b.start))
 return {visible,ownerId,ownerName,ownerColor,colorsByEvent}
}
