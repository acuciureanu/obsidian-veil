CREATE TABLE IF NOT EXISTS solves (
  handle    TEXT PRIMARY KEY,
  solved_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attempts (
  ip_hash TEXT NOT NULL,
  ts      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_ip_ts
  ON attempts (ip_hash, ts);

CREATE INDEX IF NOT EXISTS idx_attempts_ts ON attempts (ts);

CREATE UNIQUE INDEX IF NOT EXISTS idx_solves_handle_ci ON solves (lower(handle));
