-- Free-tier security migration for existing ShareMate D1 databases.
-- Run with:
--   npx wrangler d1 execute sharemate-db --file=./migrations/0001_free_tier_security.sql

ALTER TABLE storage_nodes ADD COLUMN daily_uploaded_bytes INTEGER DEFAULT 0;
ALTER TABLE storage_nodes ADD COLUMN last_upload_date TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS daily_stats (
  date                TEXT PRIMARY KEY,
  global_uploads      INTEGER DEFAULT 0,
  global_upload_bytes INTEGER DEFAULT 0,
  global_emails_sent  INTEGER DEFAULT 0,
  large_uploads       INTEGER DEFAULT 0
);

ALTER TABLE files ADD COLUMN confirm_token TEXT;
ALTER TABLE files ADD COLUMN confirmed_at TEXT;
