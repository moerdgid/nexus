import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import './HouseholdTools.css'
type Person={id:string;name:string;color:string}
type Task={id:string;title:string;done:number;assignedPersonId:string|null;dueDate:string|null}
type Meal={id:string;mealDate:string;mealType:string;title:string;notes:string}
async function api(path:string,method='GET',body?:unknown){const r=await fetch(path,{method,credentials:'include',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'Request failed');return data}
export default function HouseholdTools({mode}:{mode:'tasks'|'meals'}){
 const [people,setPeople]=useState<Person[]>([]),[tasks,setTasks]=useState<Task[]>([]),[meals,setMeals]=useState<Meal[]>([])
 const [title,setTitle]=useState(''),[personId,setPersonId]=useState(''),[date,setDate]=useState(''),[mealType,setMealType]=useState('Dinner'),[notes,setNotes]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const reload=async()=>{try{const [p,items]=await Promise.all([api('/api/hub/people'),api(`/api/hub/${mode==='tasks'?'tasks':'meals'}`)]);setPeople(p);if(mode==='tasks')setTasks(items);else setMeals(items);setError('')}catch(e){setError(String(e))}}
 useEffect(()=>{void reload()},[mode])
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);try{await api(`/api/hub/${mode==='tasks'?'tasks':'meals'}`,'POST',mode==='tasks'?{title,assignedPersonId:personId||null,dueDate:date||null}:{title,mealDate:date,mealType,notes});setTitle('');setNotes('');await reload()}catch(e){setError(String(e))}finally{setBusy(false)}}
 const toggle=async(t:Task)=>{try{await api(`/api/hub/tasks/${t.id}`,'PATCH',{done:!t.done});await reload()}catch(e){setError(String(e))}}
 const remove=async(id:string)=>{try{await api(`/api/hub/${mode==='tasks'?'tasks':'meals'}/${id}`,'DELETE');await reload()}catch(e){setError(String(e))}}
 return <section className="hub-tools"><div className="hub-tools-intro"><small>NEXUS / HOUSEHOLD</small><h1>{mode==='tasks'?'To-do list':'Meal planning'}<span>.</span></h1><p>{mode==='tasks'?'Keep errands, chores, and reminders organized.':'Plan meals across the week, with notes for preparation.'}</p></div>
 {error&&<p className="hub-tools-error">{error}</p>}
 <div className="hub-tools-columns"><form className="hub-tools-form" onSubmit={submit}><h2>{mode==='tasks'?'Add a task':'Plan a meal'}</h2><label>{mode==='tasks'?'Task':'Meal'}<input required maxLength={mode==='tasks'?240:180} value={title} onChange={e=>setTitle(e.target.value)} placeholder={mode==='tasks'?'What needs doing?':'What are we eating?'}/></label>
 {mode==='tasks'&&<label>Assigned to<select value={personId} onChange={e=>setPersonId(e.target.value)}><option value="">Anyone</option>{people.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label>}
 <label>{mode==='tasks'?'Due date (optional)':'Date'}<input type="date" required={mode==='meals'} value={date} onChange={e=>setDate(e.target.value)}/></label>
 {mode==='meals'&&<><label>Meal<select value={mealType} onChange={e=>setMealType(e.target.value)}>{['Breakfast','Lunch','Dinner','Snack'].map(x=><option key={x}>{x}</option>)}</select></label><label>Prep notes<textarea value={notes} maxLength={2000} onChange={e=>setNotes(e.target.value)} placeholder="Ingredients, prep steps, leftovers…" rows={4}/></label></>}
 <button disabled={busy} type="submit"><Plus size={17}/>{busy?'Saving…':mode==='tasks'?'Add task':'Add meal'}</button></form>
 <div className="hub-tools-items"><div className="hub-tools-list-head"><h2>{mode==='tasks'?'Your tasks':'Upcoming meals'}</h2><small>{mode==='tasks'?`${tasks.filter(t=>!t.done).length} open`: `${meals.length} planned`}</small></div>
 {mode==='tasks'?(tasks.length?tasks.map(t=><div key={t.id} className={`hub-tools-item ${t.done?'completed':''}`}><label><input type="checkbox" checked={!!t.done} onChange={()=>void toggle(t)}/><span><strong>{t.title}</strong><small>{[people.find(p=>p.id===t.assignedPersonId)?.name,t.dueDate].filter(Boolean).join(' · ')||'Unassigned'}</small></span></label><button onClick={()=>void remove(t.id)} aria-label={`Delete ${t.title}`}><Trash2 size={17}/></button></div>):<p className="hub-tools-empty">No tasks yet.</p>):(meals.length?meals.map(m=><div key={m.id} className="hub-tools-item"><div><small>{m.mealDate} · {m.mealType}</small><strong>{m.title}</strong>{m.notes&&<p>{m.notes}</p>}</div><button onClick={()=>void remove(m.id)} aria-label={`Delete ${m.title}`}><Trash2 size={17}/></button></div>):<p className="hub-tools-empty">No meals planned yet.</p>)}
 </div></div></section>
}
