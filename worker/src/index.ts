import { Hono } from "hono";
import { drizzle } from "drizzle-orm/d1";
import { and, asc, eq, sql } from "drizzle-orm";
import { categories, bookmarks, users } from "./db/schema";
import { createAuth, type Env } from "./auth";
import { getICloudEvents } from "./icloud";
import {
  encryptCalendarPassword,
  decryptCalendarPassword,
} from "./calendar-crypto";

const app = new Hono<{ Bindings: Env }>();

// Better Auth handles password hashing, session cookies, and CSRF protections.
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  return createAuth(c.env, new URL(c.req.url).origin).handler(c.req.raw);
});

async function identity(c: { env: Env; req: { raw: Request; url: string } }) {
  const auth = createAuth(c.env, new URL(c.req.url).origin);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return null;
  const db = drizzle(c.env.DB);
  // Maintain a Nexus profile with the same ID as the Better Auth user.
  await db
    .insert(users)
    .values({
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.name || session.user.email,
    })
    .onConflictDoNothing();
  return session.user;
}

app.get("/api/me", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const preference = await c.env.DB.prepare("SELECT theme FROM nexus_user_preferences WHERE user_id=?").bind(person.id).first<{theme:string}>();
  return c.json({
    theme: preference?.theme === "dark" ? "dark" : "light",
    id: person.id,
    email: person.email,
    displayName: person.name,
    isAdministrator:
      !!c.env.ADMIN_EMAIL &&
      person.email.toLowerCase() === c.env.ADMIN_EMAIL.toLowerCase(),
  });
});

app.put("/api/me/preferences", async c => {
 const person=await identity(c);if(!person)return c.json({error:"Unauthorized"},401);
 const body=await c.req.json().catch(()=>null) as {theme?:unknown}|null;
 if(body?.theme!=="dark"&&body?.theme!=="light")return c.json({error:"Invalid theme"},400);
 await c.env.DB.prepare("INSERT INTO nexus_user_preferences(user_id,theme) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme").bind(person.id,body.theme).run();
 return c.json({theme:body.theme});
});

// Shared households: all reads and writes are gated by membership.
async function householdRole(c: { env: Env }, householdId: string, userId: string) {
  return c.env.DB.prepare("SELECT role FROM nexus_household_members WHERE household_id=? AND user_id=?")
    .bind(householdId,userId).first<{role:string}>();
}
async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
app.get("/api/households",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const result=await c.env.DB.prepare("SELECT h.id,h.name,m.role FROM nexus_households h JOIN nexus_household_members m ON m.household_id=h.id WHERE m.user_id=? ORDER BY h.created_at") .bind(user.id).all();
  return c.json(result.results);
});
app.post("/api/households",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const body=await c.req.json().catch(()=>null) as {name?:unknown}|null;
  const name=typeof body?.name==="string"?body.name.trim():"";
  if(!name||name.length>100)return c.json({error:"Invalid household name"},400);
  const id=crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO nexus_households(id,name,created_by) VALUES(?,?,?)").bind(id,name,user.id),
    c.env.DB.prepare("INSERT INTO nexus_household_members(household_id,user_id,role) VALUES(?,?,'owner')").bind(id,user.id)
  ]);
  return c.json({id,name,role:"owner"},201);
});
// Household countdowns are shared records, not browser-specific preferences.
app.get("/api/households/:id/countdowns",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);
 const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const rows=await c.env.DB.prepare("SELECT id,title,target_at AS targetAt,color,pinned FROM nexus_household_countdowns WHERE household_id=? ORDER BY pinned DESC,target_at ASC").bind(h).all();return c.json(rows.results);
});
app.post("/api/households/:id/countdowns",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);
 const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const b=await c.req.json().catch(()=>null) as {title?:unknown;targetAt?:unknown;color?:unknown}|null;
 const title=typeof b?.title==='string'?b.title.trim():'';
 const targetAt=typeof b?.targetAt==='string'?b.targetAt:'';
 const color=typeof b?.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(b.color)?b.color:'#C47E68';
 if(!title||title.length>100||!targetAt||!Number.isFinite(Date.parse(targetAt)))return c.json({error:"Invalid countdown"},400);
 const normalizedTarget=new Date(targetAt).toISOString();
 const duplicate=await c.env.DB.prepare("SELECT id FROM nexus_household_countdowns WHERE household_id=? AND lower(title)=lower(?) AND target_at=? LIMIT 1").bind(h,title,normalizedTarget).first();
 if(duplicate)return c.json({error:"A countdown for this event already exists"},409);
 const id=crypto.randomUUID();await c.env.DB.prepare("INSERT INTO nexus_household_countdowns(id,household_id,title,target_at,color,created_by) VALUES(?,?,?,?,?,?)").bind(id,h,title,new Date(targetAt).toISOString(),color,u.id).run();return c.json({id,title,targetAt,color},201);
});
app.patch("/api/households/:id/countdowns/:countdownId",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);
 const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const id=c.req.param("countdownId");const existing=await c.env.DB.prepare("SELECT id FROM nexus_household_countdowns WHERE id=? AND household_id=?").bind(id,h).first();if(!existing)return c.json({error:"Not found"},404);
 const b=await c.req.json().catch(()=>null) as {pinned?:unknown}|null;if(typeof b?.pinned!=='boolean')return c.json({error:"Invalid update"},400);
 await c.env.DB.batch([c.env.DB.prepare("UPDATE nexus_household_countdowns SET pinned=0 WHERE household_id=?").bind(h),c.env.DB.prepare("UPDATE nexus_household_countdowns SET pinned=? WHERE id=? AND household_id=?").bind(b.pinned?1:0,id,h)]);return c.json({ok:true});
});
app.delete("/api/households/:id/countdowns/:countdownId",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);
 const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const result=await c.env.DB.prepare("DELETE FROM nexus_household_countdowns WHERE id=? AND household_id=?").bind(c.req.param("countdownId"),h).run();return result.meta.changes?c.json({ok:true}):c.json({error:"Not found"},404);
});
app.get("/api/households/:id/members",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");if(!await householdRole(c,id,user.id))return c.json({error:"Forbidden"},403);
  const rows=await c.env.DB.prepare('SELECT m.user_id AS id,u.name,u.email,m.role FROM nexus_household_members m JOIN "user" u ON u.id=m.user_id WHERE m.household_id=? ORDER BY m.joined_at').bind(id).all();
  return c.json(rows.results);
});
// Account-bound invitations appear inside Nexus, without email delivery or links.
app.get("/api/households/invitations/pending",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const rows=await c.env.DB.prepare(`SELECT i.id, i.household_id AS householdId, h.name AS householdName,
    inviter.name AS invitedBy, i.expires_at AS expiresAt
    FROM nexus_household_invitations i
    JOIN nexus_households h ON h.id=i.household_id
    JOIN "user" inviter ON inviter.id=i.invited_by
    WHERE i.invited_user_id=? AND i.accepted_at IS NULL AND i.declined_at IS NULL
      AND i.expires_at>unixepoch()
      AND NOT EXISTS (SELECT 1 FROM nexus_household_members m WHERE m.household_id=i.household_id AND m.user_id=?)
    ORDER BY i.created_at DESC`).bind(user.id,user.id).all();
  c.header("Cache-Control","no-store");return c.json(rows.results);
});
app.post("/api/households/:id/invitations",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");const role=await householdRole(c,id,user.id);
  if(role?.role!=="owner")return c.json({error:"Owner permission required"},403);
  const body=await c.req.json().catch(()=>null) as {email?:unknown}|null;
  const email=typeof body?.email==="string"?body.email.trim().toLowerCase():"";
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return c.json({error:"Invalid email"},400);
  const target=await c.env.DB.prepare('SELECT id FROM "user" WHERE lower(email)=?').bind(email).first<{id:string}>();
  if(!target)return c.json({error:"No Nexus account exists for that email. Create their account first."},404);
  if(await householdRole(c,id,target.id))return c.json({error:"This account is already a household member"},409);
  const existing=await c.env.DB.prepare(`SELECT id FROM nexus_household_invitations WHERE household_id=? AND invited_user_id=?
    AND accepted_at IS NULL AND declined_at IS NULL AND expires_at>unixepoch()`)
    .bind(id,target.id).first();
  if(existing)return c.json({error:"An invitation is already pending for this account"},409);
  const invitationId=crypto.randomUUID(),expiresAt=Math.floor(Date.now()/1000)+7*86400;
  // Legacy token_hash is NOT NULL; a random internal value preserves schema compatibility.
  const tokenHash=await sha256(crypto.randomUUID());
  await c.env.DB.prepare(`INSERT INTO nexus_household_invitations
    (id,household_id,email,token_hash,invited_by,invited_user_id,expires_at)
    VALUES(?,?,?,?,?,?,?)`).bind(invitationId,id,email,tokenHash,user.id,target.id,expiresAt).run();
  return c.json({ok:true,expiresAt},201);
});
app.post("/api/households/invitations/:invitationId/respond",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const body=await c.req.json().catch(()=>null) as {action?:unknown}|null;
  if(body?.action!=="accept"&&body?.action!=="decline")return c.json({error:"Invalid response"},400);
  const invitationId=c.req.param("invitationId");
  const invite=await c.env.DB.prepare(`SELECT household_id AS householdId FROM nexus_household_invitations
    WHERE id=? AND invited_user_id=? AND accepted_at IS NULL AND declined_at IS NULL AND expires_at>unixepoch()`)
    .bind(invitationId,user.id).first<{householdId:string}>();
  if(!invite)return c.json({error:"Invitation not found or expired"},404);
  // D1 batch runs atomically; the guarded UPDATE must succeed before membership is granted.
  const accepted=body.action==="accept";
  const results=await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE nexus_household_invitations SET ${accepted?'accepted_at':'declined_at'}=unixepoch()
      WHERE id=? AND invited_user_id=? AND accepted_at IS NULL AND declined_at IS NULL AND expires_at>unixepoch()`)
      .bind(invitationId,user.id),
    ...(accepted?[c.env.DB.prepare(`INSERT OR IGNORE INTO nexus_household_members(household_id,user_id,role)
      SELECT household_id,invited_user_id,'member' FROM nexus_household_invitations
      WHERE id=? AND invited_user_id=? AND accepted_at IS NOT NULL AND declined_at IS NULL`)
      .bind(invitationId,user.id)]:[])
  ]);
  if(!results[0].meta.changes)return c.json({error:"Invitation already handled"},409);
  return c.json({ok:true,householdId:accepted?invite.householdId:null});
});
app.get("/api/households/:id/calendar-shares",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");if(!await householdRole(c,id,user.id))return c.json({error:"Forbidden"},403);
  const rows=await c.env.DB.prepare("SELECT s.person_id AS personId,p.name,p.color,p.email FROM nexus_household_calendar_shares s JOIN calendar_people p ON p.id=s.person_id WHERE s.household_id=?") .bind(id).all();return c.json(rows.results);
});
app.post("/api/households/:id/calendar-shares",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");if(!await householdRole(c,id,user.id))return c.json({error:"Forbidden"},403);
  const body=await c.req.json().catch(()=>null) as {personId?:unknown}|null;
  const personId=typeof body?.personId==="string"?body.personId:"";
  const own=await c.env.DB.prepare("SELECT id FROM calendar_people WHERE id=? AND user_id=?").bind(personId,user.id).first();
  if(!own)return c.json({error:"Only your own calendar can be shared"},403);
  await c.env.DB.prepare("INSERT OR IGNORE INTO nexus_household_calendar_shares(household_id,person_id,user_id) VALUES(?,?,?)").bind(id,personId,user.id).run();
  return c.json({ok:true});
});
app.delete("/api/households/:id/calendar-shares/:personId",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");if(!await householdRole(c,id,user.id))return c.json({error:"Forbidden"},403);
  await c.env.DB.prepare("DELETE FROM nexus_household_calendar_shares WHERE household_id=? AND person_id=? AND user_id=?").bind(id,c.req.param("personId"),user.id).run();return c.json({ok:true});
});
app.get("/api/households/:id/events",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const id=c.req.param("id");if(!await householdRole(c,id,user.id))return c.json({error:"Forbidden"},403);
  const from=new Date(c.req.query("from")||"");const to=new Date(c.req.query("to")||"");
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||to<=from||to.getTime()-from.getTime()>65*86400000)return c.json({error:"Invalid date range"},400);
  if(!c.env.CALENDAR_ENCRYPTION_KEY)return c.json({error:"Encryption key missing"},503);
  c.header("Cache-Control","private, no-store");
  const rows=await c.env.DB.prepare("SELECT p.id,p.name,p.color,p.email,p.encrypted_password FROM nexus_household_calendar_shares s JOIN calendar_people p ON p.id=s.person_id JOIN nexus_household_members m ON m.household_id=s.household_id AND m.user_id=s.user_id WHERE s.household_id=?")
    .bind(id).all<{id:string;name:string;color:string;email:string;encrypted_password:string}>();
  const results=await Promise.allSettled(rows.results.map(async p=>({person:p,...await getICloudEvents(p.email,await decryptCalendarPassword(p.encrypted_password,c.env.CALENDAR_ENCRYPTION_KEY!),from,to)})));
  const events:unknown[]=[],calendars:unknown[]=[],errors:string[]=[];
  results.forEach((r,i)=>{if(r.status==="rejected"){errors.push(rows.results[i].name);return;}
    const p=r.value.person;
    events.push(...r.value.events.map(e=>({...e,id:`${p.id}:${e.id}`,calendarId:`${p.id}:${e.calendarId}`,personId:p.id})));
    calendars.push(...r.value.calendars.map(cal=>({...cal,id:`${p.id}:${cal.id}`,personId:p.id})));
  });return c.json({events,calendars,errors});
});
const taskStatuses=["Parking Lot","Committed","In Progress","Complete"];
// Sunday 6 AM America/New_York. Lazy evaluation means the next read after the cutoff archives completed tasks.
async function archiveCompletedTasks(c: {env: {DB: D1Database}}, householdId: string) {
 const now=new Date();
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const get=(type:string)=>parts.find(p=>p.type===type)?.value||'';
 const daysSinceSunday=({Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6} as Record<string,number>)[get('weekday')]??0;
 const daysBack=daysSinceSunday+(daysSinceSunday===0&&Number(get('hour'))<6?7:0);
 const date=new Date(Date.UTC(Number(get('year')),Number(get('month'))-1,Number(get('day'))-daysBack));
 const sunday=`${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
 // This boundary is 06:00 Eastern on the latest elapsed Sunday, accounting for DST.
 const noonUtc=Date.parse(`${sunday}T12:00:00Z`);
 const tzParts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(noonUtc));
 const easternHour=Number(tzParts.find(p=>p.type==='hour')?.value||'8');
 const cutoff=Math.floor((noonUtc-(easternHour-6)*3600000)/1000);
 await c.env.DB.prepare("UPDATE nexus_tasks SET completed_at=COALESCE(completed_at,unixepoch()) WHERE household_id=? AND status='Complete' AND completed_at IS NULL").bind(householdId).run();
 await c.env.DB.prepare("UPDATE nexus_tasks SET archived_at=? WHERE household_id=? AND status='Complete' AND archived_at IS NULL AND completed_at<?").bind(cutoff,householdId,cutoff).run();
}
app.post("/api/households/:id/tasks/:taskId/archive",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param('id');if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const result=await c.env.DB.prepare("UPDATE nexus_tasks SET archived_at=unixepoch(),completed_at=COALESCE(completed_at,unixepoch()),status='Complete' WHERE id=? AND household_id=? AND archived_at IS NULL").bind(c.req.param('taskId'),h).run();
 return result.meta.changes?c.json({ok:true}):c.json({error:"Task not found"},404);
});

app.get("/api/households/:id/projects",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const r=await c.env.DB.prepare("SELECT id,name FROM nexus_projects WHERE household_id=? ORDER BY name").bind(h).all();return c.json(r.results);
});
app.post("/api/households/:id/projects",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const b=await c.req.json().catch(()=>null) as {name?:unknown}|null;const name=typeof b?.name==="string"?b.name.trim():"";
 if(!name||name.length>120)return c.json({error:"Invalid name"},400);const id=crypto.randomUUID();
 await c.env.DB.prepare("INSERT INTO nexus_projects(id,household_id,name) VALUES(?,?,?)").bind(id,h,name).run();return c.json({id,name},201);
});
app.get("/api/households/:id/tasks",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 await archiveCompletedTasks(c,h);
 const archived=c.req.query("archived")==="true";
 const r=await c.env.DB.prepare("SELECT id,title,description,CASE WHEN status IN ('Blocked','On Hold','Review') THEN 'Committed' ELSE status END AS status,task_type AS taskType,project_id AS projectId,parent_task_id AS parentTaskId,assigned_user_id AS assignedUserId,due_date AS dueDate,planned,position,completed_at AS completedAt,archived_at AS archivedAt FROM nexus_tasks WHERE household_id=? AND archived_at IS "+(archived?"NOT NULL":"NULL")+" ORDER BY position,created_at").bind(h).all();return c.json(r.results);
});
app.post("/api/households/:id/tasks",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
 const title=typeof b?.title==="string"?b.title.trim():"";const description=typeof b?.description==="string"?b.description.trim():"";
 const status=typeof b?.status==="string"?b.status:"Parking Lot";
 if(!title||title.length>240||description.length>10000||!taskStatuses.includes(status))return c.json({error:"Invalid task"},400);
 const assignee=typeof b?.assignedUserId==="string"?b.assignedUserId:null;
 if(assignee&&!await householdRole(c,h,assignee))return c.json({error:"Assignee is not a household member"},400);
 const project=typeof b?.projectId==="string"?b.projectId:null;
 if(project&&!await c.env.DB.prepare("SELECT id FROM nexus_projects WHERE id=? AND household_id=?").bind(project,h).first())return c.json({error:"Invalid project"},400);
 const parent=typeof b?.parentTaskId==="string"?b.parentTaskId:null;
 if(parent&&!await c.env.DB.prepare("SELECT id FROM nexus_tasks WHERE id=? AND household_id=?").bind(parent,h).first())return c.json({error:"Invalid parent task"},400);
 const due=typeof b?.dueDate==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(b.dueDate)?b.dueDate:null;
 const taskType=typeof b?.taskType==="string"?b.taskType.slice(0,80):"General";
 const id=crypto.randomUUID();await c.env.DB.prepare("INSERT INTO nexus_tasks(id,household_id,project_id,parent_task_id,title,description,status,task_type,assigned_user_id,due_date,planned,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
 .bind(id,h,project,parent,title,description,status,taskType,assignee,due,b?.planned===false?0:1,u.id).run();return c.json({id,title,status},201);
});
app.patch("/api/households/:id/tasks/:taskId",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
 const current=await c.env.DB.prepare("SELECT id,status FROM nexus_tasks WHERE id=? AND household_id=?").bind(c.req.param("taskId"),h).first<{id:string;status:string}>();if(!current)return c.json({error:"Not found"},404);
 if(typeof b?.status!=="string"||!taskStatuses.includes(b.status))return c.json({error:"Invalid status"},400);
 const position=typeof b.position==="number"&&Number.isSafeInteger(b.position)&&b.position>=0?b.position:0;
 await c.env.DB.prepare("UPDATE nexus_tasks SET status=?,position=?,completed_at=CASE WHEN ?='Complete' THEN COALESCE(completed_at,unixepoch()) ELSE NULL END,archived_at=NULL WHERE id=? AND household_id=?").bind(b.status,position,b.status,c.req.param("taskId"),h).run();return c.json({ok:true});
});
app.delete("/api/households/:id/tasks/:taskId",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const result=await c.env.DB.prepare("DELETE FROM nexus_tasks WHERE id=? AND household_id=?").bind(c.req.param("taskId"),h).run();
 return result.meta.changes?c.json({ok:true}):c.json({error:"Not found"},404);
});
app.post("/api/households/:id/tasks/:taskId/restore",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const result=await c.env.DB.prepare("UPDATE nexus_tasks SET archived_at=NULL,completed_at=NULL,status='Committed' WHERE id=? AND household_id=? AND archived_at IS NOT NULL").bind(c.req.param("taskId"),h).run();
 return result.meta.changes?c.json({ok:true}):c.json({error:"Archived task not found"},404);
});
app.delete("/api/households/:id/projects/:projectId",async c=>{
 const u=await identity(c);if(!u)return c.json({error:"Unauthorized"},401);const h=c.req.param("id");if(!await householdRole(c,h,u.id))return c.json({error:"Forbidden"},403);
 const projectId=c.req.param("projectId");const project=await c.env.DB.prepare("SELECT id FROM nexus_projects WHERE id=? AND household_id=?").bind(projectId,h).first();if(!project)return c.json({error:"Project not found"},404);
 const mode=c.req.query("mode");if(mode!=="keep"&&mode!=="delete")return c.json({error:"Choose keep or delete for project tasks"},400);
 if(mode==="delete")await c.env.DB.prepare("DELETE FROM nexus_tasks WHERE project_id=? AND household_id=?").bind(projectId,h).run();
 else await c.env.DB.prepare("UPDATE nexus_tasks SET project_id=NULL WHERE project_id=? AND household_id=?").bind(projectId,h).run();
 await c.env.DB.prepare("DELETE FROM nexus_projects WHERE id=? AND household_id=?").bind(projectId,h).run();return c.json({ok:true});
});
// Universal household calendar people. A person is a calendar source, not a Nexus login.
// All endpoints are scoped by the authenticated account ID.
const safeColor = (value: unknown) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#91A78D";
const safeDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
app.get("/api/hub/people", async c => {
  const user = await identity(c); if (!user) return c.json({error:"Unauthorized"},401);
  const result = await c.env.DB.prepare("SELECT id,name,color,email FROM calendar_people WHERE user_id=? ORDER BY created_at,id").bind(user.id).all();
  return c.json(result.results);
});
app.post("/api/hub/people", async c => {
  const user = await identity(c); if (!user) return c.json({error:"Unauthorized"},401);
  if (!c.env.CALENDAR_ENCRYPTION_KEY) return c.json({error:"Encryption key missing"},503);
  const b = await c.req.json().catch(()=>null) as Record<string,unknown>|null;
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const email = typeof b?.email === "string" ? b.email.trim() : "";
  const password = typeof b?.password === "string" ? b.password : "";
  if (!name || name.length>80 || !email.includes("@") || email.length>254 || !password || password.length>256) return c.json({error:"Invalid person or Apple Account credentials"},400);
  try { await getICloudEvents(email,password,new Date(),new Date(Date.now()+86400000)); }
  catch { return c.json({error:"Unable to verify iCloud app-specific password"},400); }
  const encrypted = await encryptCalendarPassword(password,c.env.CALENDAR_ENCRYPTION_KEY);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO calendar_people(id,user_id,name,color,email,encrypted_password) VALUES(?,?,?,?,?,?)")
    .bind(id,user.id,name,safeColor(b?.color),email,encrypted).run();
  return c.json({id,name,color:safeColor(b?.color),email},201);
});
app.patch("/api/hub/people/:id", async c => {
  const user=await identity(c); if(!user) return c.json({error:"Unauthorized"},401);
  const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
  const name=typeof b?.name === "string" ? b.name.trim() : "";
  if(!name || name.length>80) return c.json({error:"Invalid name"},400);
  const result=await c.env.DB.prepare("UPDATE calendar_people SET name=?,color=? WHERE id=? AND user_id=?")
    .bind(name,safeColor(b?.color),c.req.param("id"),user.id).run();
  if(!result.meta.changes) return c.json({error:"Not found"},404);
  return c.json({ok:true});
});
app.delete("/api/hub/people/:id",async c=>{
  const user=await identity(c); if(!user) return c.json({error:"Unauthorized"},401);
  await c.env.DB.prepare("DELETE FROM calendar_people WHERE id=? AND user_id=?").bind(c.req.param("id"),user.id).run();
  return c.json({ok:true});
});
app.get("/api/hub/events",async c=>{
  const user=await identity(c); if(!user) return c.json({error:"Unauthorized"},401);
  const from=new Date(c.req.query("from")||""); const to=new Date(c.req.query("to")||"");
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||to<=from||to.getTime()-from.getTime()>65*86400000) return c.json({error:"Invalid range"},400);
  c.header("Cache-Control","private, no-store");
  const people=await c.env.DB.prepare("SELECT id,name,color,email,encrypted_password FROM calendar_people WHERE user_id=?").bind(user.id).all<{id:string;name:string;color:string;email:string;encrypted_password:string}>();
  if(!people.results.length) return c.json({events:[],calendars:[],errors:[]});
  if(!c.env.CALENDAR_ENCRYPTION_KEY) return c.json({error:"Encryption key missing"},503);
  const key=c.env.CALENDAR_ENCRYPTION_KEY;
  const results=await Promise.allSettled(people.results.map(async p=>{
    const password=await decryptCalendarPassword(p.encrypted_password,key);
    return {person:p,...await getICloudEvents(p.email,password,from,to)};
  }));
  const events:unknown[]=[];const calendars:unknown[]=[];const errors:string[]=[];
  results.forEach((result,i)=>{
    if(result.status==="rejected") {errors.push(people.results[i].name);return;}
    const {person}=result.value;
    events.push(...result.value.events.map(e=>({...e,id:`${person.id}:${e.id}`,calendarId:`${person.id}:${e.calendarId}`,personId:person.id})));
    calendars.push(...result.value.calendars.map(cal=>({...cal,id:`${person.id}:${cal.id}`,personId:person.id})));
  });
  return c.json({events,calendars,errors});
});
app.get("/api/hub/tasks",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const rows=await c.env.DB.prepare("SELECT id,title,done,assigned_person_id AS assignedPersonId,due_date AS dueDate FROM household_tasks WHERE user_id=? ORDER BY done,created_at DESC").bind(user.id).all();return c.json(rows.results);
});
app.post("/api/hub/tasks",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
  const title=typeof b?.title==="string"?b.title.trim():"";if(!title||title.length>240)return c.json({error:"Invalid title"},400);
  const assigned=typeof b?.assignedPersonId==="string"?b.assignedPersonId:null;
  if(assigned){const p=await c.env.DB.prepare("SELECT id FROM calendar_people WHERE id=? AND user_id=?").bind(assigned,user.id).first();if(!p)return c.json({error:"Unknown person"},400);}
  const id=crypto.randomUUID();const due=safeDate(b?.dueDate);
  await c.env.DB.prepare("INSERT INTO household_tasks(id,user_id,title,assigned_person_id,due_date) VALUES(?,?,?,?,?)").bind(id,user.id,title,assigned,due).run();return c.json({id,title,done:0,assignedPersonId:assigned,dueDate:due},201);
});
app.patch("/api/hub/tasks/:id",async c=>{
  const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);
  const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
  if(typeof b?.done!=="boolean")return c.json({error:"Invalid state"},400);
  const result=await c.env.DB.prepare("UPDATE household_tasks SET done=? WHERE id=? AND user_id=?").bind(b.done?1:0,c.req.param("id"),user.id).run();
  return result.meta.changes?c.json({ok:true}):c.json({error:"Not found"},404);
});
app.delete("/api/hub/tasks/:id",async c=>{const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);await c.env.DB.prepare("DELETE FROM household_tasks WHERE id=? AND user_id=?").bind(c.req.param("id"),user.id).run();return c.json({ok:true});});
app.get("/api/hub/meals",async c=>{const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);const rows=await c.env.DB.prepare("SELECT id,meal_date AS mealDate,meal_type AS mealType,title,notes FROM meal_plan WHERE user_id=? ORDER BY meal_date,meal_type").bind(user.id).all();return c.json(rows.results);});
app.post("/api/hub/meals",async c=>{
 const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);const b=await c.req.json().catch(()=>null) as Record<string,unknown>|null;
 const date=safeDate(b?.mealDate),type=b?.mealType,title=typeof b?.title==="string"?b.title.trim():"",notes=typeof b?.notes==="string"?b.notes.trim():"";
 if(!date||!['Breakfast','Lunch','Dinner','Snack'].includes(String(type))||!title||title.length>180||notes.length>2000)return c.json({error:"Invalid meal"},400);
 const id=crypto.randomUUID();await c.env.DB.prepare("INSERT INTO meal_plan(id,user_id,meal_date,meal_type,title,notes) VALUES(?,?,?,?,?,?)").bind(id,user.id,date,type,title,notes).run();return c.json({id,mealDate:date,mealType:type,title,notes},201);
});
app.delete("/api/hub/meals/:id",async c=>{const user=await identity(c);if(!user)return c.json({error:"Unauthorized"},401);await c.env.DB.prepare("DELETE FROM meal_plan WHERE id=? AND user_id=?").bind(c.req.param("id"),user.id).run();return c.json({ok:true});});

app.get("/api/status", async (c) => {
  const db = drizzle(c.env.DB);
  const result = await db.get<{ value: number }>(sql`SELECT 1 AS value`);
  return c.json({
    application: "Nexus",
    status: "online",
    database: result?.value === 1 ? "connected" : "error",
  });
});

// Calendar connections are scoped to the authenticated Better Auth user ID.
async function calendarConnection(c: { env: Env }, userId: string) {
  const row = await c.env.DB.prepare(
    "SELECT email, encrypted_password FROM calendar_connections WHERE user_id = ?",
  )
    .bind(userId)
    .first<{ email: string; encrypted_password: string }>();
  if (row) {
    if (!c.env.CALENDAR_ENCRYPTION_KEY)
      throw new Error("Calendar encryption key is not configured");
    return {
      email: row.email,
      password: await decryptCalendarPassword(
        row.encrypted_password,
        c.env.CALENDAR_ENCRYPTION_KEY,
      ),
    };
  }
  return null;
}

app.get("/api/calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const row = await c.env.DB.prepare(
    "SELECT email FROM calendar_connections WHERE user_id = ?",
  )
    .bind(person.id)
    .first<{ email: string }>();
  return c.json({ connected: !!row, email: row?.email ?? null });
});

app.post("/api/calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  if (!c.env.CALENDAR_ENCRYPTION_KEY)
    return c.json({ error: "Calendar encryption key not configured" }, 503);
  const body = (await c.req.json().catch(() => null)) as {
    email?: unknown;
    password?: unknown;
  } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (
    !email ||
    email.length > 254 ||
    !email.includes("@") ||
    !password ||
    password.length > 256
  )
    return c.json({ error: "Invalid iCloud credentials" }, 400);
  // Verify credentials before persisting. A failed connection cannot replace a working one.
  try {
    await getICloudEvents(
      email,
      password,
      new Date(),
      new Date(Date.now() + 86400000),
    );
  } catch {
    return c.json({ error: "Could not verify iCloud connection" }, 400);
  }
  const encrypted = await encryptCalendarPassword(
    password,
    c.env.CALENDAR_ENCRYPTION_KEY,
  );
  await c.env.DB.prepare(
    "INSERT INTO calendar_connections (user_id,email,encrypted_password) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, encrypted_password=excluded.encrypted_password",
  )
    .bind(person.id, email, encrypted)
    .run();
  return c.json({ connected: true, email });
});

app.delete("/api/calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  await c.env.DB.prepare("DELETE FROM calendar_connections WHERE user_id = ?")
    .bind(person.id)
    .run();
  return c.json({ disconnected: true });
});

app.get("/api/calendar/events", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const from = new Date(c.req.query("from") || "");
  const to = new Date(c.req.query("to") || "");
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    to <= from ||
    to.getTime() - from.getTime() > 65 * 86400000
  )
    return c.json({ error: "Supply a valid date range of up to 65 days" }, 400);
  c.header("Cache-Control", "private, no-store");
  try {
    const connection = await calendarConnection(c, person.id);
    if (!connection)
      return c.json({ events: [], calendars: [], connected: false });
    const result = await getICloudEvents(
      connection.email,
      connection.password,
      from,
      to,
    );
    return c.json({ ...result, connected: true });
  } catch (error) {
    console.error(
      "iCloud calendar sync failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return c.json({ error: "Unable to sync iCloud Calendar" }, 502);
  }
});

// A second, explicitly authorized iCloud connection for a household display.
// Only the signed-in Nexus account that saved it can retrieve its events.
app.get("/api/home-calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const row = await c.env.DB.prepare(
    "SELECT email FROM household_calendar_connections WHERE user_id = ?",
  )
    .bind(person.id)
    .first<{ email: string }>();
  return c.json({ connected: !!row, email: row?.email ?? null });
});
app.post("/api/home-calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  if (!c.env.CALENDAR_ENCRYPTION_KEY)
    return c.json({ error: "Calendar encryption key not configured" }, 503);
  const body = (await c.req.json().catch(() => null)) as {
    email?: unknown;
    password?: unknown;
  } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (
    !email ||
    email.length > 254 ||
    !email.includes("@") ||
    !password ||
    password.length > 256
  )
    return c.json({ error: "Invalid iCloud credentials" }, 400);
  try {
    await getICloudEvents(
      email,
      password,
      new Date(),
      new Date(Date.now() + 86400000),
    );
  } catch {
    return c.json({ error: "Could not verify iCloud connection" }, 400);
  }
  const encrypted = await encryptCalendarPassword(
    password,
    c.env.CALENDAR_ENCRYPTION_KEY,
  );
  await c.env.DB.prepare(
    "INSERT INTO household_calendar_connections (user_id,email,encrypted_password) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, encrypted_password=excluded.encrypted_password",
  )
    .bind(person.id, email, encrypted)
    .run();
  return c.json({ connected: true, email });
});
app.delete("/api/home-calendar/connection", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  await c.env.DB.prepare(
    "DELETE FROM household_calendar_connections WHERE user_id = ?",
  )
    .bind(person.id)
    .run();
  return c.json({ disconnected: true });
});
app.get("/api/home-calendar/events", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const from = new Date(c.req.query("from") || "");
  const to = new Date(c.req.query("to") || "");
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    to <= from ||
    to.getTime() - from.getTime() > 65 * 86400000
  )
    return c.json({ error: "Supply a valid date range of up to 65 days" }, 400);
  c.header("Cache-Control", "private, no-store");
  try {
    const [own, other] = await Promise.all([
      calendarConnection(c, person.id),
      c.env.DB.prepare(
        "SELECT email,encrypted_password FROM household_calendar_connections WHERE user_id = ?",
      )
        .bind(person.id)
        .first<{ email: string; encrypted_password: string }>(),
    ]);
    const encryptionKey = c.env.CALENDAR_ENCRYPTION_KEY;

    if (!encryptionKey) {
      return c.json(
        { error: "Calendar encryption key is not configured" },
        500
      );
    }
    // The authenticated account owns the primary connection. Never assume
    // every account belongs to Gideon; keep the second connection scoped to
    // this same authenticated Nexus account.
    const ownOwner = person.email.toLowerCase() === c.env.ADMIN_EMAIL?.toLowerCase() ? "gideon" : "maggie";
    const otherOwner = ownOwner === "gideon" ? "maggie" : "gideon";
    const connections = [
      own && { owner: ownOwner, email: own.email, password: own.password },
      other && {
        owner: otherOwner,
        email: other.email,
        password: await decryptCalendarPassword(
          other.encrypted_password,
          encryptionKey,
        ),
      },
    ].filter(
      (x): x is { owner: string; email: string; password: string } => !!x,
    );
    const results = await Promise.allSettled(
      connections.map(async (connection) => ({
        owner: connection.owner,
        ...(await getICloudEvents(
          connection.email,
          connection.password,
          from,
          to,
        )),
      })),
    );
    type ICloudEvent = Awaited<ReturnType<typeof getICloudEvents>>['events'][number]

const events: Array<ICloudEvent & { owner: string }> = []
    const calendars: { id: string; name: string; owner: string }[] = [];
    const errors: string[] = [];
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        errors.push(connections[index].owner);
        return;
      }
      const { owner } = result.value;
      events.push(
        ...result.value.events.map((event) => ({
          ...event,
          id: `${owner}:${event.id}`,
          calendarId: `${owner}:${event.calendarId}`,
          owner,
        })),
      );
      calendars.push(
        ...result.value.calendars.map((calendar) => ({
          ...calendar,
          id: `${owner}:${calendar.id}`,
          owner,
        })),
      );
    });
    return c.json({
      events,
      calendars,
      errors,
      connected: { gideon: ownOwner === "gideon" ? !!own : !!other, maggie: ownOwner === "maggie" ? !!own : !!other },
    });
  } catch (error) {
    console.error(
      "Household calendar sync failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return c.json({ error: "Unable to sync household calendar" }, 502);
  }
});

app.get("/api/links", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const db = drizzle(c.env.DB);
  const rows = await db
    .select()
    .from(categories)
    .where(eq(categories.userId, person.id))
    .orderBy(asc(categories.displayOrder), asc(categories.id));
  const result = await Promise.all(
    rows.map(async (category) => ({
      id: category.id,
      name: category.name,
      displayOrder: category.displayOrder,
      links: await db
        .select({
          id: bookmarks.id,
          title: bookmarks.title,
          url: bookmarks.url,
          icon: bookmarks.icon,
          displayOrder: bookmarks.displayOrder,
        })
        .from(bookmarks)
        .where(eq(bookmarks.categoryId, category.id))
        .orderBy(asc(bookmarks.displayOrder), asc(bookmarks.id)),
    })),
  );
  return c.json(result);
});

// All writes require an authenticated session and explicit ownership checks.
app.post("/api/categories", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown;
  } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80)
    return c.json({ error: "Name must be 1–80 characters" }, 400);
  const db = drizzle(c.env.DB);
  const [last] = await db
    .select({ order: categories.displayOrder })
    .from(categories)
    .where(eq(categories.userId, person.id))
    .orderBy(sql`${categories.displayOrder} DESC`)
    .limit(1);
  const [created] = await db
    .insert(categories)
    .values({ name, userId: person.id, displayOrder: (last?.order ?? -1) + 1 })
    .returning();
  return c.json(created, 201);
});

app.patch("/api/categories/:id", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const id = Number(c.req.param("id"));
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown;
    displayOrder?: unknown;
  } | null;
  if (!Number.isSafeInteger(id) || id <= 0 || !body)
    return c.json({ error: "Invalid request" }, 400);
  const changes: { name?: string; displayOrder?: number } = {};
  if (body.name !== undefined) {
    if (
      typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.trim().length > 80
    )
      return c.json({ error: "Invalid name" }, 400);
    changes.name = body.name.trim();
  }
  if (body.displayOrder !== undefined) {
    if (
      !Number.isSafeInteger(body.displayOrder) ||
      (body.displayOrder as number) < 0
    )
      return c.json({ error: "Invalid order" }, 400);
    changes.displayOrder = body.displayOrder as number;
  }
  if (!Object.keys(changes).length) return c.json({ error: "No changes" }, 400);
  const db = drizzle(c.env.DB);
  const [updated] = await db
    .update(categories)
    .set(changes)
    .where(and(eq(categories.id, id), eq(categories.userId, person.id)))
    .returning();
  return updated ? c.json(updated) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/categories/:id", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0)
    return c.json({ error: "Invalid ID" }, 400);
  const db = drizzle(c.env.DB);
  const [owned] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, person.id)));
  if (!owned) return c.json({ error: "Not found" }, 404);
  await db.batch([
    db.delete(bookmarks).where(eq(bookmarks.categoryId, id)),
    db
      .delete(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, person.id))),
  ]);
  return c.body(null, 204);
});

function validUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol);
  } catch {
    return false;
  }
}

app.post("/api/links", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const body = (await c.req.json().catch(() => null)) as {
    categoryId?: unknown;
    title?: unknown;
    url?: unknown;
    icon?: unknown;
  } | null;
  const categoryId = body?.categoryId;
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (
    !Number.isSafeInteger(categoryId) ||
    (categoryId as number) <= 0 ||
    !title ||
    title.length > 120 ||
    !validUrl(body?.url)
  )
    return c.json({ error: "Invalid bookmark" }, 400);
  const icon =
    typeof body?.icon === "string" && body.icon.length <= 40
      ? body.icon
      : "link";
  const db = drizzle(c.env.DB);
  const [owned] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.id, categoryId as number),
        eq(categories.userId, person.id),
      ),
    );
  if (!owned) return c.json({ error: "Category not found" }, 404);
  const [last] = await db
    .select({ order: bookmarks.displayOrder })
    .from(bookmarks)
    .where(eq(bookmarks.categoryId, owned.id))
    .orderBy(sql`${bookmarks.displayOrder} DESC`)
    .limit(1);
  const [created] = await db
    .insert(bookmarks)
    .values({
      categoryId: owned.id,
      title,
      url: body!.url as string,
      icon,
      displayOrder: (last?.order ?? -1) + 1,
    })
    .returning();
  return c.json(created, 201);
});

app.patch("/api/links/:id", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const id = Number(c.req.param("id"));
  const body = (await c.req.json().catch(() => null)) as {
    title?: unknown;
    url?: unknown;
    icon?: unknown;
    displayOrder?: unknown;
    categoryId?: unknown;
  } | null;
  if (!Number.isSafeInteger(id) || id <= 0 || !body)
    return c.json({ error: "Invalid request" }, 400);
  const db = drizzle(c.env.DB);
  const [owned] = await db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .innerJoin(categories, eq(bookmarks.categoryId, categories.id))
    .where(and(eq(bookmarks.id, id), eq(categories.userId, person.id)));
  if (!owned) return c.json({ error: "Not found" }, 404);
  const changes: {
    title?: string;
    url?: string;
    icon?: string;
    displayOrder?: number;
    categoryId?: number;
  } = {};
  if (body.title !== undefined) {
    if (
      typeof body.title !== "string" ||
      !body.title.trim() ||
      body.title.trim().length > 120
    )
      return c.json({ error: "Invalid title" }, 400);
    changes.title = body.title.trim();
  }
  if (body.url !== undefined) {
    if (!validUrl(body.url)) return c.json({ error: "Invalid URL" }, 400);
    changes.url = body.url;
  }
  if (body.icon !== undefined) {
    if (typeof body.icon !== "string" || body.icon.length > 40)
      return c.json({ error: "Invalid icon" }, 400);
    changes.icon = body.icon;
  }
  if (body.displayOrder !== undefined) {
    if (
      !Number.isSafeInteger(body.displayOrder) ||
      (body.displayOrder as number) < 0
    )
      return c.json({ error: "Invalid order" }, 400);
    changes.displayOrder = body.displayOrder as number;
  }
  if (body.categoryId !== undefined) {
    if (
      !Number.isSafeInteger(body.categoryId) ||
      (body.categoryId as number) <= 0
    )
      return c.json({ error: "Invalid category" }, 400);
    const [target] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.id, body.categoryId as number),
          eq(categories.userId, person.id),
        ),
      );
    if (!target) return c.json({ error: "Category not found" }, 404);
    changes.categoryId = target.id;
  }
  if (!Object.keys(changes).length) return c.json({ error: "No changes" }, 400);
  const [updated] = await db
    .update(bookmarks)
    .set(changes)
    .where(eq(bookmarks.id, id))
    .returning();
  return c.json(updated);
});

app.delete("/api/links/:id", async (c) => {
  const person = await identity(c);
  if (!person) return c.json({ error: "Unauthorized" }, 401);
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id <= 0)
    return c.json({ error: "Invalid ID" }, 400);
  const db = drizzle(c.env.DB);
  const [owned] = await db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .innerJoin(categories, eq(bookmarks.categoryId, categories.id))
    .where(and(eq(bookmarks.id, id), eq(categories.userId, person.id)));
  if (!owned) return c.json({ error: "Not found" }, 404);
  await db.delete(bookmarks).where(eq(bookmarks.id, id));
  return c.body(null, 204);
});

export default app;
