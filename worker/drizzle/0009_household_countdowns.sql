CREATE TABLE IF NOT EXISTS nexus_household_countdowns (
 id TEXT PRIMARY KEY NOT NULL,
 household_id TEXT NOT NULL REFERENCES nexus_households(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 target_at TEXT NOT NULL,
 color TEXT NOT NULL DEFAULT '#C47E68',
 pinned INTEGER NOT NULL DEFAULT 0,
 created_by TEXT NOT NULL REFERENCES user(id),
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_household_countdowns_household ON nexus_household_countdowns(household_id,target_at);
