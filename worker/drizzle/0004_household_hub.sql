-- Household data is scoped to the signed-in Nexus account. Existing iCloud connections are left untouched.
CREATE TABLE IF NOT EXISTS calendar_people (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 name TEXT NOT NULL, color TEXT NOT NULL, email TEXT NOT NULL, encrypted_password TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_calendar_people_user ON calendar_people(user_id);
CREATE TABLE IF NOT EXISTS household_tasks (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, assigned_person_id TEXT,
 due_date TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_household_tasks_user ON household_tasks(user_id);
CREATE TABLE IF NOT EXISTS meal_plan (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 meal_date TEXT NOT NULL, meal_type TEXT NOT NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_meal_plan_user_date ON meal_plan(user_id,meal_date);
-- Preserve existing encrypted connections during upgrade. Do not overwrite or delete legacy records.
INSERT INTO calendar_people(id,user_id,name,color,email,encrypted_password)
SELECT lower(hex(randomblob(16))),c.user_id,COALESCE(NULLIF(u.name,''),'Primary calendar'),'#91A78D',c.email,c.encrypted_password
FROM calendar_connections c JOIN "user" u ON u.id=c.user_id
WHERE NOT EXISTS (SELECT 1 FROM calendar_people p WHERE p.user_id=c.user_id AND p.email=c.email);
INSERT INTO calendar_people(id,user_id,name,color,email,encrypted_password)
SELECT lower(hex(randomblob(16))),c.user_id,'Additional calendar','#C47E68',c.email,c.encrypted_password
FROM household_calendar_connections c
WHERE NOT EXISTS (SELECT 1 FROM calendar_people p WHERE p.user_id=c.user_id AND p.email=c.email);
