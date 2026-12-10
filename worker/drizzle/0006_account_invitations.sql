-- Additive: account-bound invitations, no email delivery or links required.
ALTER TABLE nexus_household_invitations ADD COLUMN invited_user_id TEXT REFERENCES "user"(id);
ALTER TABLE nexus_household_invitations ADD COLUMN declined_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_nexus_invites_target ON nexus_household_invitations(invited_user_id,accepted_at,declined_at,expires_at);
