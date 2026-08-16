-- Migration 0002_security_audit_fixes

-- Add new columns to files table
ALTER TABLE files ADD COLUMN otp_issued_at TEXT;
ALTER TABLE files ADD COLUMN storage_decremented INTEGER DEFAULT 0;
ALTER TABLE files ADD COLUMN recipient_email_hash TEXT;

-- Create global_rate_limits table
CREATE TABLE IF NOT EXISTS global_rate_limits (
  action      TEXT NOT NULL,
  hour_bucket TEXT NOT NULL,
  count       INTEGER DEFAULT 0,
  PRIMARY KEY (action, hour_bucket)
);
