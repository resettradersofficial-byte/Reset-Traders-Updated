-- Audit follow-up emails (Cloudflare D1 database "audit-followups", binding DB).
-- Apply: npx wrangler d1 execute audit-followups --remote --file schema.sql
-- status: active (emails still to come), done (all sent), unsub (unsubscribed), bought (has a course seat)
CREATE TABLE IF NOT EXISTS followups (
  email      TEXT PRIMARY KEY,
  token      TEXT NOT NULL UNIQUE,
  status     TEXT NOT NULL CHECK (status IN ('active', 'done', 'unsub', 'bought')),
  step       INTEGER NOT NULL DEFAULT 0,
  tries      INTEGER NOT NULL DEFAULT 0,
  next_at    INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  type       TEXT,
  shape      TEXT,
  level      TEXT,
  stage      TEXT,
  body       TEXT,
  nerve      TEXT,
  pct_type   INTEGER
);
CREATE INDEX IF NOT EXISTS followups_due ON followups (status, next_at);
