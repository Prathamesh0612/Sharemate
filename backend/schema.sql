-- ============================================================
-- Sharemate D1 Database Schema v2 — Full Feature Set
-- Run with: npm run db:init
-- ============================================================

-- Holds all Cloudflare R2 accounts (storage nodes)
CREATE TABLE IF NOT EXISTS storage_nodes (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id            TEXT UNIQUE NOT NULL,
  account_id         TEXT NOT NULL,
  access_key_id      TEXT NOT NULL,
  secret_access_key  TEXT NOT NULL,
  bucket_name        TEXT NOT NULL,
  bytes_used         INTEGER DEFAULT 0,
  bytes_limit        INTEGER DEFAULT 9663676416,   -- 9 GB soft limit
  is_active          INTEGER DEFAULT 1,
  daily_uploaded_bytes INTEGER DEFAULT 0,
  last_upload_date   TEXT DEFAULT '',
  created_at         TEXT DEFAULT (datetime('now'))
);

-- Keeps track of app-wide daily usage metrics (Brevo limits, global bandwidth, etc.)
CREATE TABLE IF NOT EXISTS daily_stats (
  date                TEXT PRIMARY KEY, -- Format: YYYY-MM-DD
  global_uploads      INTEGER DEFAULT 0,
  global_upload_bytes INTEGER DEFAULT 0,
  global_emails_sent  INTEGER DEFAULT 0,
  large_uploads       INTEGER DEFAULT 0
);

-- Holds all uploaded file/text metadata
CREATE TABLE IF NOT EXISTS files (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id            TEXT UNIQUE NOT NULL,           -- Internal UUID
  pin                TEXT UNIQUE NOT NULL,           -- 6-digit PIN for recipient
  delete_token       TEXT UNIQUE NOT NULL,           -- Secret token to delete this upload

  -- Storage location (NULL for text uploads — stored in D1)
  node_id            TEXT,
  file_key           TEXT,

  -- Upload type
  upload_type        TEXT NOT NULL DEFAULT 'file',  -- 'file' or 'text'
  text_content       TEXT,                          -- Encrypted text (base64), only for text uploads

  -- File info
  original_filename  TEXT NOT NULL DEFAULT 'file',
  file_size          INTEGER DEFAULT 0,
  content_type       TEXT DEFAULT 'application/octet-stream',

  -- Encryption (client-side AES-256-GCM)
  iv                 TEXT NOT NULL,
  salt               TEXT NOT NULL,
  confirm_token      TEXT,
  confirmed_at       TEXT,
  status             TEXT DEFAULT 'pending',

  -- Expiry & access limits
  expires_at         TEXT NOT NULL,
  max_downloads      INTEGER DEFAULT 3,
  download_count     INTEGER DEFAULT 0,

  -- DRM / Security flags
  view_option        TEXT DEFAULT 'download',       -- 'download' or 'open' (view-only)
  block_screenshots  INTEGER DEFAULT 0,             -- 1 = block screenshots
  watermark          INTEGER DEFAULT 0,             -- 1 = show watermark overlay

  -- Delivery mode
  delivery_mode      TEXT DEFAULT 'pin',            -- 'pin', 'qr', or 'email'
  recipient_emails   TEXT,                          -- JSON array e.g. '["a@b.com","c@d.com"]'
  one_download_per_device INTEGER DEFAULT 0,        -- 1 = only 1 download per unique device (QR mode)

  -- Email OTP (for email delivery mode)
  otp_hash           TEXT,                          -- HMAC-SHA256 hash of the OTP
  otp_length         INTEGER DEFAULT 6,             -- OTP character length (4-12)
  otp_type           TEXT DEFAULT 'numeric',        -- 'numeric' or 'alphanumeric'
  otp_resend_count   INTEGER DEFAULT 0,             -- How many times OTP was resent
  last_resend_at     TEXT,                          -- Timestamp of last resend
  otp_issued_at      TEXT,                          -- Timestamp of when OTP was generated

  is_deleted         INTEGER DEFAULT 0,
  storage_decremented INTEGER DEFAULT 0,            -- 1 = node bytes_used decremented
  created_at         TEXT DEFAULT (datetime('now')),

  recipient_email_hash TEXT,                        -- SHA256 of recipient emails for lookup

  FOREIGN KEY (node_id) REFERENCES storage_nodes(node_id)
);

-- Per-device download tracking for QR multi-user mode
CREATE TABLE IF NOT EXISTS file_device_downloads (
  file_id     TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  downloaded_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (file_id, device_id)
);

-- Rate limiting: tracks requests per IP per action per hour
CREATE TABLE IF NOT EXISTS rate_limits (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash      TEXT NOT NULL,                       -- SHA-256 of IP (privacy safe)
  action       TEXT NOT NULL,                       -- 'upload', 'validate_otp', 'resend_otp'
  hour_bucket  TEXT NOT NULL,                       -- e.g. '2025-05-23T14:00:00'
  count        INTEGER DEFAULT 1,
  UNIQUE(ip_hash, action, hour_bucket)
);

-- OTP brute-force protection: tracks failed OTP attempts per PIN per IP
CREATE TABLE IF NOT EXISTS otp_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  pin          TEXT NOT NULL,
  ip_hash      TEXT NOT NULL,
  attempts     INTEGER DEFAULT 1,
  window_start TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(pin, ip_hash)
);

-- Admin audit log: tracks all admin panel actions
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  action       TEXT NOT NULL,
  details      TEXT,
  ip_address   TEXT,
  created_at   TEXT DEFAULT (datetime('now'))
);

-- Global IP-agnostic rate limiting
CREATE TABLE IF NOT EXISTS global_rate_limits (
  action      TEXT NOT NULL,
  hour_bucket TEXT NOT NULL,
  count       INTEGER DEFAULT 0,
  PRIMARY KEY (action, hour_bucket)
);

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_files_pin          ON files(pin);
CREATE INDEX IF NOT EXISTS idx_files_delete_token ON files(delete_token);
CREATE INDEX IF NOT EXISTS idx_files_expires      ON files(expires_at, is_deleted);
CREATE INDEX IF NOT EXISTS idx_files_email_hash   ON files(recipient_email_hash);
CREATE INDEX IF NOT EXISTS idx_nodes_active       ON storage_nodes(is_active);
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON rate_limits(ip_hash, action, hour_bucket);
CREATE INDEX IF NOT EXISTS idx_otp_attempts       ON otp_attempts(pin, ip_hash);
CREATE INDEX IF NOT EXISTS idx_admin_audit_log    ON admin_audit_log(created_at);

-- IP Firewall Rules (Blacklist/Whitelist)
CREATE TABLE IF NOT EXISTS ip_rules (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_address   TEXT UNIQUE NOT NULL,
  ip_hash      TEXT UNIQUE NOT NULL,
  rule_type    TEXT NOT NULL CHECK(rule_type IN ('blacklist', 'whitelist')),
  reason       TEXT,
  created_at   TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ip_rules_hash ON ip_rules(ip_hash);
