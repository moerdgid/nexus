CREATE TABLE IF NOT EXISTS nexus_user_preferences (user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE, theme TEXT NOT NULL DEFAULT 'light' CHECK(theme IN ('light','dark')));
