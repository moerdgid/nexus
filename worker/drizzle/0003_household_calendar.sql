CREATE TABLE IF NOT EXISTS household_calendar_connections (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 encrypted_password TEXT NOT NULL
);
