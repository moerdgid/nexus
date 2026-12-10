-- Additive migration: preserve all existing private calendar, task, and meal records.
CREATE TABLE IF NOT EXISTS nexus_households (
 id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES "user"(id),
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS nexus_household_members (
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('owner','member')),
 joined_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(household_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_nexus_household_members_user ON nexus_household_members(user_id);
CREATE TABLE IF NOT EXISTS nexus_household_invitations (
 id TEXT PRIMARY KEY NOT NULL,
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 email TEXT NOT NULL COLLATE NOCASE,
 token_hash TEXT NOT NULL UNIQUE,
 invited_by TEXT NOT NULL REFERENCES "user"(id),
 expires_at INTEGER NOT NULL,
 accepted_at INTEGER,
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_nexus_household_invitations_email ON nexus_household_invitations(email);
CREATE TABLE IF NOT EXISTS nexus_household_calendar_shares (
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 person_id TEXT NOT NULL REFERENCES calendar_people(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 PRIMARY KEY(household_id,person_id)
);
CREATE TABLE IF NOT EXISTS nexus_projects (
 id TEXT PRIMARY KEY NOT NULL,
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS nexus_tasks (
 id TEXT PRIMARY KEY NOT NULL,
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 project_id TEXT REFERENCES nexus_projects(id) ON DELETE SET NULL,
 parent_task_id TEXT REFERENCES nexus_tasks(id) ON DELETE SET NULL,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'Parking Lot',
 task_type TEXT NOT NULL DEFAULT 'General',
 assigned_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
 due_date TEXT,
 planned INTEGER NOT NULL DEFAULT 1,
 position INTEGER NOT NULL DEFAULT 0,
 created_by TEXT NOT NULL REFERENCES "user"(id),
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_nexus_tasks_household ON nexus_tasks(household_id,status,position);
CREATE TABLE IF NOT EXISTS nexus_meals (
 id TEXT PRIMARY KEY NOT NULL,
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 meal_date TEXT NOT NULL,
 meal_type TEXT NOT NULL,
 title TEXT NOT NULL,
 notes TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL REFERENCES "user"(id)
);
