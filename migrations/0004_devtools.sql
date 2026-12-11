CREATE TABLE IF NOT EXISTS dev_sessions (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dev_sessions_expiry ON dev_sessions(expires_at);
