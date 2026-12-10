-- Additive task history. Existing completed tasks begin their seven-day window on first access.
ALTER TABLE nexus_tasks ADD COLUMN completed_at INTEGER;
ALTER TABLE nexus_tasks ADD COLUMN archived_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_nexus_tasks_archive ON nexus_tasks(household_id,archived_at,completed_at);
