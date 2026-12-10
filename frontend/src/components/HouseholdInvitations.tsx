import { useCallback, useEffect, useState } from 'react'
import { householdApi } from './HouseholdWorkspace'
export type PendingInvitation={id:string;householdId:string;householdName:string;invitedBy:string;expiresAt:number}
export function usePendingInvitations(enabled:boolean){
 const [invitations,setInvitations]=useState<PendingInvitation[]>([])
 const refresh=useCallback(async()=>{if(!enabled){setInvitations([]);return}try{setInvitations(await householdApi<PendingInvitation[]>('/api/households/invitations/pending'))}catch{setInvitations([])}},[enabled])
 useEffect(()=>{void refresh()},[refresh])
 return {invitations,refresh}
}
export default function HouseholdInvitations({invitations,refresh,onAccepted}:{invitations:PendingInvitation[];refresh:()=>Promise<void>;onAccepted:()=>Promise<void>}){
 const [busy,setBusy]=useState(''),[error,setError]=useState('')
 const respond=async(id:string,action:'accept'|'decline')=>{setBusy(id);setError('');try{await householdApi(`/api/households/invitations/${id}/respond`,'POST',{action});await refresh();if(action==='accept')await onAccepted()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy('')}}
 if(!invitations.length)return null
 return <section className="hw-panel" aria-label="Household invitations"><h2>Household invitations</h2><p>You've been invited to join a household.</p>{error&&<p className="hw-error" role="alert">{error}</p>}{invitations.map(inv=><div className="hw-invitation" key={inv.id}><div><strong>{inv.householdName}</strong><p>{inv.invitedBy} invited you to join.</p></div><div className="hw-invitation-actions"><button disabled={!!busy} onClick={()=>void respond(inv.id,'accept')}>Accept</button><button disabled={!!busy} onClick={()=>void respond(inv.id,'decline')}>Decline</button></div></div>)}</section>
}
