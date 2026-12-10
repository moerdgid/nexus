import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Users, CalendarDays } from 'lucide-react'
import './HouseholdWorkspace.css'

export type Household = { id: string; name: string; role: string }
export type Member = { id: string; name: string; email: string; role: string }
export type Project = { id: string; name: string }
export type BoardTask = { id: string; title: string; description: string; status: string; taskType: string; projectId: string|null; parentTaskId: string|null; assignedUserId: string|null; dueDate: string|null; planned: number; position: number; completedAt?: number|null; archivedAt?: number|null }
export const STATUSES = ['Parking Lot','Committed','In Progress','Complete']
export async function householdApi<T>(path:string, method='GET', body?:unknown):Promise<T> {
 const res=await fetch(path,{method,credentials:'include',headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
 const data=await res.json().catch(()=>({}))
 if(!res.ok)throw new Error(data.error||`Request failed (${res.status})`)
 return data as T
}
export function useHouseholds(userId: string | null) {
 const [state, setState] = useState<{userId:string|null;households:Household[];selectedId:string;loading:boolean;error:string}>({userId:null,households:[],selectedId:'',loading:false,error:''})
 const generation = useRef(0)
 const refresh = useCallback(async () => {
   const request = ++generation.current
   if (!userId) { setState({userId:null,households:[],selectedId:'',loading:false,error:''}); return }
   setState(prev => ({...prev,userId,loading:true,error:''}))
   try {
     const list = await householdApi<Household[]>('/api/households')
     if (generation.current !== request) return
     const key = `nexus.household.${userId}`
     const saved = localStorage.getItem(key) || ''
     const selectedId = list.some(h => h.id === saved) ? saved : list[0]?.id || ''
     if (selectedId) localStorage.setItem(key,selectedId)
     else localStorage.removeItem(key)
     setState({userId,households:list,selectedId,loading:false,error:''})
   } catch (e) {
     if (generation.current === request) setState({userId,households:[],selectedId:'',loading:false,error:String(e)})
   }
 },[userId])
 useEffect(() => {
   void refresh()
   return () => { generation.current++ }
 },[refresh])
 const select = (id:string) => {
   if (!userId || !state.households.some(h=>h.id===id)) return
   localStorage.setItem(`nexus.household.${userId}`,id)
   setState(prev=>({...prev,selectedId:id}))
 }
 // Never expose another account's data, even for a render while auth changes.
 const current = state.userId === userId
 return {households:current?state.households:[],selectedId:current?state.selectedId:'',select,refresh,loading:!current||state.loading,error:current?state.error:''}
}
export function HouseholdSettings({households,selectedId,select,refresh}:{households:Household[];selectedId:string;select:(id:string)=>void;refresh:()=>Promise<void>}){
 const [name,setName]=useState('Our Home'),[email,setEmail]=useState(''),[members,setMembers]=useState<Member[]>([]),[inviteMessage,setInviteMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [shares,setShares]=useState<{personId:string;name:string;color:string;email:string}[]>([])
 const [people,setPeople]=useState<{id:string;name:string;color:string;email:string}[]>([])
 const selected=households.find(h=>h.id===selectedId)
 const reload=async()=>{if(!selectedId){setMembers([]);setShares([]);setPeople([]);setError('');return}setMembers([]);setShares([]);setPeople([]);setError('');try{const [m,s,p]=await Promise.all([householdApi<Member[]>(`/api/households/${selectedId}/members`),householdApi<typeof shares>(`/api/households/${selectedId}/calendar-shares`),householdApi<typeof people>('/api/hub/people')]);setMembers(m);setShares(s);setPeople(p)}catch(e){setError(String(e))}}
 useEffect(()=>{void reload()},[selectedId])
 const create=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);try{const h=await householdApi<Household>('/api/households','POST',{name});await refresh();select(h.id);setError('')}catch(e){setError(String(e))}finally{setBusy(false)}}
 const invite=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);try{await householdApi(`/api/households/${selectedId}/invitations`,'POST',{email});setInviteMessage('Invitation sent inside Nexus. They will see it when they sign in.');setEmail('');setError('')}catch(e){setError(String(e))}finally{setBusy(false)}}
 const share=async(id:string,checked:boolean)=>{try{await householdApi(`/api/households/${selectedId}/calendar-shares${checked?'':`/${id}`}`,checked?'POST':'DELETE',checked?{personId:id}:undefined);await reload()}catch(e){setError(String(e))}}
 return <section className="hw"><div className="hw-heading"><small>NEXUS / HOUSEHOLD</small><h1>Household<span>.</span></h1><p>Manage members, invitations and shared calendars.</p></div>
 {error&&<p className="hw-error" role="alert">{error}</p>}
 <div className="hw-panel"><h2>Your households</h2>{households.length>0&&<div className="hw-pills">{households.map(h=><button className={h.id===selectedId?'selected':''} key={h.id} onClick={()=>select(h.id)}>{h.name} · {h.role}</button>)}</div>}
 <form onSubmit={create} className="hw-inline"><label>New household name<input value={name} onChange={e=>setName(e.target.value)} maxLength={100} required/></label><button disabled={busy}><Plus size={16}/> Create household</button></form></div>
 {selected&&<><div className="hw-panel"><h2><Users size={19}/> {selected.name} members</h2><div className="hw-members">{members.map(m=><div key={m.id}><strong>{m.name||m.email}</strong><span>{m.email}</span><small>{m.role}</small></div>)}</div>
 {selected.role==='owner'&&<form className="hw-inline" onSubmit={invite}><label>Invite by email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="person@example.com" required/></label><button disabled={busy}>Invite account</button></form>}
 {inviteMessage&&<p className="hw-note" role="status">{inviteMessage}</p>}
 </div><div className="hw-panel"><h2><CalendarDays size={19}/> Share your calendars</h2><p>Each member connects their own Apple Account under Calendar settings, then chooses which of their connections to share. No passwords are shared.</p>
 {people.length?people.map(p=><label className="hw-share" key={p.id}><input type="checkbox" checked={shares.some(s=>s.personId===p.id)} onChange={e=>void share(p.id,e.target.checked)}/><span style={{background:p.color}} className="hw-dot"/><strong>{p.name}</strong><small>{p.email}</small></label>):<p>No personal iCloud connections yet. Add yours in Calendar settings.</p>}
 <p className="hw-note">Shared with this household: {shares.map(s=>s.name).join(', ')||'None yet'}</p></div></>}
 </section>
}
