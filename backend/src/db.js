/**
 * db.js — All D1 Database interactions (v2 — Full Feature Set)
 */

// ============================================================
// STORAGE NODE FUNCTIONS
// ============================================================

export async function getActiveUploadNode(db, fileSizeBytes) {
  const today = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"

  // 1. Check global active storage limit (20 GB)
  const globalStorage = await db
    .prepare(`SELECT SUM(bytes_used) as total_active FROM storage_nodes`)
    .first();
  const totalActive = globalStorage?.total_active || 0;
  if (totalActive + fileSizeBytes > 20 * 1024 * 1024 * 1024) {
    return null; // Exceeds global active storage limit
  }

  // 2. Fetch active storage nodes
  const result = await db
    .prepare(`SELECT * FROM storage_nodes WHERE is_active = 1`)
    .all();

  if (!result.results || result.results.length === 0) return null;

  // Filter nodes according to rules and select the one with the most free space
  const candidates = [];
  for (const node of result.results) {
    // A. Max active storage per node cap (7 GB soft limit to guarantee 3 GB buffer)
    if (node.bytes_used + fileSizeBytes > 7 * 1024 * 1024 * 1024) {
      continue;
    }

    // B. Expiry/Reset check for node daily bandwidth (2.5 GB / node / day)
    let nodeDailyBytes = 0;
    if (node.last_upload_date === today) {
      nodeDailyBytes = node.daily_uploaded_bytes || 0;
    }
    if (nodeDailyBytes + fileSizeBytes > 2.5 * 1024 * 1024 * 1024) {
      continue; // Exceeds node daily bandwidth cap
    }

    candidates.push({
      node,
      freeSpace: node.bytes_limit - node.bytes_used
    });
  }

  if (candidates.length === 0) return null;

  // Sort by free space descending (route to emptiest node)
  candidates.sort((a, b) => b.freeSpace - a.freeSpace);

  // Return the best node candidate
  return candidates[0].node;
}

export async function updateNodeUsage(db, node_id, fileSizeBytes) {
  if (!node_id || !fileSizeBytes) return;
  const today = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
  
  // Fetch current node date to see if we should reset daily bandwidth
  const node = await db.prepare(`SELECT last_upload_date FROM storage_nodes WHERE node_id = ?`).bind(node_id).first();
  const shouldReset = !node || node.last_upload_date !== today;

  if (shouldReset) {
    await db
      .prepare(`
        UPDATE storage_nodes 
        SET bytes_used = bytes_used + ?,
            daily_uploaded_bytes = ?,
            last_upload_date = ?,
            is_active = CASE WHEN bytes_used + ? >= bytes_limit THEN 0 ELSE is_active END
        WHERE node_id = ?
      `)
      .bind(fileSizeBytes, fileSizeBytes, today, fileSizeBytes, node_id)
      .run();
  } else {
    await db
      .prepare(`
        UPDATE storage_nodes 
        SET bytes_used = bytes_used + ?,
            daily_uploaded_bytes = daily_uploaded_bytes + ?,
            is_active = CASE WHEN bytes_used + ? >= bytes_limit THEN 0 ELSE is_active END
        WHERE node_id = ?
      `)
      .bind(fileSizeBytes, fileSizeBytes, fileSizeBytes, node_id)
      .run();
  }
}

export async function getDailyStats(db) {
  const today = new Date().toISOString().slice(0, 10);
  let stats = await db.prepare(`SELECT * FROM daily_stats WHERE date = ?`).bind(today).first();
  if (!stats) {
    // Initialize daily row
    try {
      await db.prepare(`INSERT OR IGNORE INTO daily_stats (date) VALUES (?)`).bind(today).run();
      stats = await db.prepare(`SELECT * FROM daily_stats WHERE date = ?`).bind(today).first();
    } catch (e) {
      console.error('Failed to init daily stats row (non-fatal):', e);
    }
  }
  return stats || { date: today, global_uploads: 0, global_upload_bytes: 0, global_emails_sent: 0, large_uploads: 0 };
}

export async function incrementUploadStats(db, bytes, isLarge = false) {
  const today = new Date().toISOString().slice(0, 10);
  
  // Initialize row if not exists
  await getDailyStats(db);

  await db
    .prepare(`
      UPDATE daily_stats
      SET global_uploads = global_uploads + 1,
          global_upload_bytes = global_upload_bytes + ?,
          large_uploads = large_uploads + ?
      WHERE date = ?
    `)
    .bind(bytes, isLarge ? 1 : 0, today)
    .run();
}

export async function incrementEmailStats(db, count = 1) {
  const today = new Date().toISOString().slice(0, 10);

  await getDailyStats(db);

  await db
    .prepare(`
      UPDATE daily_stats
      SET global_emails_sent = global_emails_sent + ?
      WHERE date = ?
    `)
    .bind(count, today)
    .run();
}

export async function decrementNodeUsage(db, node_id, fileSizeBytes) {
  if (!node_id || !fileSizeBytes) return;
  await db
    .prepare(`UPDATE storage_nodes SET bytes_used = MAX(0, bytes_used - ?), is_active = 1 WHERE node_id = ?`)
    .bind(fileSizeBytes, node_id)
    .run();
}

export async function addNode(db, nodeData) {
  const { node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit } = nodeData;
  await db
    .prepare(`INSERT INTO storage_nodes (node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit || 9500000000)
    .run();
}

export async function getAllNodes(db) {
  const result = await db
    .prepare(`
      SELECT node_id, account_id, bucket_name, bytes_used, bytes_limit, is_active, created_at,
             ROUND(bytes_used * 100.0 / bytes_limit, 1) as usage_percent
      FROM storage_nodes ORDER BY created_at ASC
    `)
    .all();
  return result.results || [];
}

// ============================================================
// FILE SAVE / LOOKUP FUNCTIONS
// ============================================================

/**
 * Saves a file record. Handles both 'file' and 'text' upload types.
 */
export async function saveFile(db, fileData) {
  const {
    file_id, pin, delete_token,
    node_id, file_key,
    upload_type, text_content,
    original_filename, file_size, content_type,
    iv, salt, expires_at, max_downloads,
    view_option, block_screenshots, watermark,
    delivery_mode, recipient_emails,
    otp_hash, otp_length, otp_type,
    confirm_token,
  } = fileData;

  await db
    .prepare(`
      INSERT INTO files (
        file_id, pin, delete_token,
        node_id, file_key,
        upload_type, text_content,
        original_filename, file_size, content_type,
        iv, salt, expires_at, max_downloads,
        view_option, block_screenshots, watermark,
        delivery_mode, recipient_emails,
        otp_hash, otp_length, otp_type,
        confirm_token
      ) VALUES (
        ?, ?, ?,
        ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?,
        ?, ?, ?,
        ?
      )
    `)
    .bind(
      file_id, pin, delete_token,
      node_id || null, file_key || null,
      upload_type || 'file', text_content || null,
      original_filename || 'file', file_size || 0, content_type || 'application/octet-stream',
      iv, salt, expires_at, max_downloads || 3,
      view_option || 'download', block_screenshots ? 1 : 0, watermark ? 1 : 0,
      delivery_mode || 'pin', recipient_emails ? JSON.stringify(recipient_emails) : null,
      otp_hash || null, otp_length || 6, otp_type || 'numeric',
      confirm_token || null
    )
    .run();
}

/**
 * Gets a file by PIN and validates expiry + download limits.
 * Increments the download counter.
 * Returns full node credentials for presigned URL generation.
 */
export async function getFileByPin(db, pin) {
  // 1. Atomically try to increment the download count, checking limits and expiration.
  const res = await db
    .prepare(`
      UPDATE files
      SET download_count = download_count + 1,
          is_deleted = CASE WHEN download_count + 1 >= max_downloads THEN 1 ELSE is_deleted END
      WHERE pin = ? 
        AND is_deleted = 0 
        AND download_count < max_downloads 
        AND expires_at >= datetime('now')
    `)
    .bind(pin)
    .run();

  if (res.meta.changes === 0) {
    // Determine the exact failure reason for better user feedback
    const file = await db.prepare(`SELECT expires_at, download_count, max_downloads, is_deleted FROM files WHERE pin = ?`).bind(pin).first();
    if (!file || file.is_deleted === 1) {
      return { error: 'File not found. The PIN may be incorrect or the file has been deleted.' };
    }
    if (new Date(file.expires_at) < new Date()) {
      return { error: 'This file has expired and is no longer available.' };
    }
    if (file.download_count >= file.max_downloads) {
      return { error: 'This file has reached its maximum download limit.' };
    }
    return { error: 'File not found. The PIN may be incorrect or the file has been deleted.' };
  }

  // 2. Fetch the file row (now incremented)
  const file = await db
    .prepare(`
      SELECT f.*,
             sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
      FROM files f
      LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
      WHERE f.pin = ?
    `)
    .bind(pin)
    .first();

  return { file };
}

/**
 * Gets a file by PIN or File ID without incrementing the download counter.
 * Used for OTP validation before download.
 */
export async function getFileByPinNoIncrement(db, pinOrId) {
  const file = await db
    .prepare(`
      SELECT f.*,
             sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
      FROM files f
      LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
      WHERE (f.pin = ? OR f.file_id = ?) AND f.is_deleted = 0
    `)
    .bind(pinOrId, pinOrId)
    .first();

  if (!file) return { error: 'File not found.' };

  const now = new Date();
  if (new Date(file.expires_at) < now) {
    return { error: 'This file has expired.' };
  }

  return { file };
}

/**
 * Marks a file as deleted and returns its storage info for cleanup.
 */
export async function markFileDeleted(db, file_id) {
  const file = await db
    .prepare(`SELECT node_id, file_size FROM files WHERE file_id = ? AND is_deleted = 0`)
    .bind(file_id)
    .first();
  if (!file) return null;
  await db.prepare(`UPDATE files SET is_deleted = 1 WHERE file_id = ?`).bind(file_id).run();
  return file;
}

/**
 * Looks up a file by its delete_token.
 * Returns the file record if found, or null.
 */
export async function getFileByDeleteToken(db, deleteToken) {
  return await db
    .prepare(`
      SELECT file_id, node_id, file_key, file_size
      FROM files WHERE delete_token = ? AND is_deleted = 0
    `)
    .bind(deleteToken)
    .first();
}

/**
 * Updates the OTP resend counter and timestamp.
 */
export async function recordOtpResend(db, pin) {
  await db
    .prepare(`
      UPDATE files
      SET otp_resend_count = otp_resend_count + 1,
          last_resend_at = datetime('now')
      WHERE pin = ?
    `)
    .bind(pin)
    .run();
}

// ============================================================
// RATE LIMITING
// ============================================================

/**
 * Checks rate limit and increments the counter atomically.
 * Returns true if the request is allowed, false if rate limited.
 * 
 * Uses hourly buckets — resets automatically every hour.
 * 
 * @param {D1Database} db
 * @param {string} ipHash - Hashed IP address
 * @param {string} action - 'upload' | 'validate_otp' | 'resend_otp'
 * @param {number} maxCount - Max requests per hour
 * @returns {Promise<boolean>} - true = allowed, false = blocked
 */
async function checkIfWhitelisted(db, ipHash) {
  try {
    const rule = await db
      .prepare(`SELECT rule_type FROM ip_rules WHERE ip_hash = ?`)
      .bind(ipHash)
      .first();
    return rule && rule.rule_type === 'whitelist';
  } catch (err) {
    return false;
  }
}

export async function checkAndIncrementRateLimit(db, ipHash, action, maxCount) {
  if (await checkIfWhitelisted(db, ipHash)) return true;
  const hourBucket = new Date().toISOString().slice(0, 13); // "2025-05-23T14"

  // Check current count
  const existing = await db
    .prepare(`SELECT count FROM rate_limits WHERE ip_hash = ? AND action = ? AND hour_bucket = ?`)
    .bind(ipHash, action, hourBucket)
    .first();

  if (existing && existing.count >= maxCount) return false; // Rate limited

  // Upsert — increment or insert
  await db
    .prepare(`
      INSERT INTO rate_limits (ip_hash, action, hour_bucket, count) VALUES (?, ?, ?, 1)
      ON CONFLICT(ip_hash, action, hour_bucket) DO UPDATE SET count = count + 1
    `)
    .bind(ipHash, action, hourBucket)
    .run();

  return true; // Allowed
}

export async function checkAndIncrementDailyRateLimit(db, ipHash, action, maxCount) {
  if (await checkIfWhitelisted(db, ipHash)) return true;
  const dayBucket = new Date().toISOString().slice(0, 10);

  const existing = await db
    .prepare(`SELECT count FROM rate_limits WHERE ip_hash = ? AND action = ? AND hour_bucket = ?`)
    .bind(ipHash, action, dayBucket)
    .first();

  if (existing && existing.count >= maxCount) return false;

  await db
    .prepare(`
      INSERT INTO rate_limits (ip_hash, action, hour_bucket, count) VALUES (?, ?, ?, 1)
      ON CONFLICT(ip_hash, action, hour_bucket) DO UPDATE SET count = count + 1
    `)
    .bind(ipHash, action, dayBucket)
    .run();

  return true;
}

// ============================================================
// OTP BRUTE FORCE PROTECTION
// ============================================================

const OTP_MAX_ATTEMPTS = 5;       // Max failed attempts before lock
const OTP_WINDOW_MINUTES = 15;    // Window in minutes
const OTP_RESEND_MAX = 3;         // Max resends
const OTP_RESEND_COOLDOWN_SEC = 60; // Min seconds between resends

/**
 * Checks if an IP has too many failed OTP attempts for a PIN.
 * Returns true if allowed, false if blocked.
 */
export async function checkOtpAttempts(db, pin, ipHash) {
  const windowStart = new Date(Date.now() - OTP_WINDOW_MINUTES * 60 * 1000).toISOString();
  const record = await db
    .prepare(`SELECT attempts, window_start FROM otp_attempts WHERE pin = ? AND ip_hash = ?`)
    .bind(pin, ipHash)
    .first();

  if (!record) return true; // No record — first attempt

  // Check if window has expired (reset if old)
  if (record.window_start < windowStart) {
    await db
      .prepare(`UPDATE otp_attempts SET attempts = 1, window_start = datetime('now') WHERE pin = ? AND ip_hash = ?`)
      .bind(pin, ipHash)
      .run();
    return true;
  }

  return record.attempts < OTP_MAX_ATTEMPTS;
}

/**
 * Records a failed OTP attempt.
 */
export async function incrementOtpAttempts(db, pin, ipHash) {
  await db
    .prepare(`
      INSERT INTO otp_attempts (pin, ip_hash, attempts, window_start) VALUES (?, ?, 1, datetime('now'))
      ON CONFLICT(pin, ip_hash) DO UPDATE SET attempts = attempts + 1
    `)
    .bind(pin, ipHash)
    .run();
}

/**
 * Clears OTP attempts (on successful validation).
 */
export async function clearOtpAttempts(db, pin, ipHash) {
  await db.prepare(`DELETE FROM otp_attempts WHERE pin = ? AND ip_hash = ?`).bind(pin, ipHash).run();
}

/**
 * Checks if OTP resend is allowed (not too many resends, cooldown respected).
 */
export async function checkOtpResendAllowed(db, pinOrId) {
  const file = await db
    .prepare(`SELECT otp_resend_count, last_resend_at FROM files WHERE (pin = ? OR file_id = ?) AND is_deleted = 0`)
    .bind(pinOrId, pinOrId)
    .first();

  if (!file) return { allowed: false, reason: 'File not found.' };
  if (file.otp_resend_count >= OTP_RESEND_MAX) return { allowed: false, reason: `Maximum resends reached (${OTP_RESEND_MAX}).` };

  if (file.last_resend_at) {
    const lastResend = new Date(file.last_resend_at);
    const cooldownEnd = new Date(lastResend.getTime() + OTP_RESEND_COOLDOWN_SEC * 1000);
    if (new Date() < cooldownEnd) {
      const waitSec = Math.ceil((cooldownEnd - new Date()) / 1000);
      return { allowed: false, reason: `Please wait ${waitSec} seconds before resending.` };
    }
  }

  return { allowed: true };
}

// ============================================================
// ADMIN / STATS
// ============================================================

export async function getFileStats(db) {
  const activeFiles   = await db.prepare(`SELECT COUNT(*) as count FROM files WHERE is_deleted = 0`).first();
  const expiredFiles  = await db.prepare(`SELECT COUNT(*) as count FROM files WHERE expires_at < datetime('now') AND is_deleted = 0`).first();
  const totalDownloads = await db.prepare(`SELECT SUM(download_count) as total FROM files`).first();
  const textUploads   = await db.prepare(`SELECT COUNT(*) as count FROM files WHERE upload_type = 'text' AND is_deleted = 0`).first();
  return {
    activeFiles:   activeFiles?.count || 0,
    expiredFiles:  expiredFiles?.count || 0,
    totalDownloads: totalDownloads?.total || 0,
    textUploads:   textUploads?.count || 0,
  };
}

// ============================================================
// ADMIN AUDIT LOGGING
// ============================================================

/**
 * Logs an admin action for audit trail.
 * Creates the table on first use if it doesn't exist.
 */
export async function logAdminAction(db, { action, details, ip_address }) {
  try {
    await db
      .prepare(`
        INSERT INTO admin_audit_log (action, details, ip_address)
        VALUES (?, ?, ?)
      `)
      .bind(action, details || null, ip_address || null)
      .run();
  } catch (err) {
    // Table might not exist yet — create it and retry
    if (err.message?.includes('no such table')) {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS admin_audit_log (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          action     TEXT NOT NULL,
          details    TEXT,
          ip_address TEXT,
          created_at TEXT DEFAULT (datetime('now'))
        )
      `);
      await db
        .prepare(`INSERT INTO admin_audit_log (action, details, ip_address) VALUES (?, ?, ?)`)
        .bind(action, details || null, ip_address || null)
        .run();
    } else {
      console.error('Failed to log admin action:', err);
    }
  }
}

// WRONG PIN BRUTE FORCE PROTECTION
export async function recordWrongPinAttempt(db, ipHash) {
  const hourBucket = new Date().toISOString().slice(0, 13);
  await db
    .prepare(`
      INSERT INTO rate_limits (ip_hash, action, hour_bucket, count) VALUES (?, 'wrong_pin', ?, 1)
      ON CONFLICT(ip_hash, action, hour_bucket) DO UPDATE SET count = count + 1
    `)
    .bind(ipHash, hourBucket)
    .run();
}

export async function checkWrongPinBanned(db, ipHash) {
  if (await checkIfWhitelisted(db, ipHash)) return false;
  const hourBucket = new Date().toISOString().slice(0, 13);
  const record = await db
    .prepare(`SELECT count FROM rate_limits WHERE ip_hash = ? AND action = 'wrong_pin' AND hour_bucket = ?`)
    .bind(ipHash, hourBucket)
    .first();
  return record && record.count >= 8; // Ban after 8 attempts in the hour
}

// IP Rules (Blacklist/Whitelist)
export async function getIpRule(db, ipHash) {
  try {
    return await db
      .prepare(`SELECT rule_type FROM ip_rules WHERE ip_hash = ?`)
      .bind(ipHash)
      .first();
  } catch (err) {
    return null;
  }
}

export async function addIpRule(db, { ip_address, ip_hash, rule_type, reason }) {
  await db
    .prepare(`
      INSERT INTO ip_rules (ip_address, ip_hash, rule_type, reason)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(ip_address) DO UPDATE SET rule_type = EXCLUDED.rule_type, reason = EXCLUDED.reason, ip_hash = EXCLUDED.ip_hash
    `)
    .bind(ip_address, ip_hash, rule_type, reason)
    .run();
}

export async function deleteIpRule(db, ip_address) {
  await db
    .prepare(`DELETE FROM ip_rules WHERE ip_address = ?`)
    .bind(ip_address)
    .run();
}

export async function getAllIpRules(db) {
  try {
    return (await db.prepare(`SELECT * FROM ip_rules ORDER BY created_at DESC`).all()).results;
  } catch (err) {
    return [];
  }
}

export async function clearRateLimitsByHash(db, ipHash) {
  await db.prepare(`DELETE FROM rate_limits WHERE ip_hash = ?`).bind(ipHash).run();
  await db.prepare(`DELETE FROM otp_attempts WHERE ip_hash = ?`).bind(ipHash).run();
}

export async function getActiveRateLimits(db) {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  try {
    return (await db
      .prepare(`
        SELECT ip_hash, action, hour_bucket, count
        FROM rate_limits
        WHERE hour_bucket LIKE ?
        ORDER BY count DESC
        LIMIT 50
      `)
      .bind(`${todayPrefix}%`)
      .all()).results;
  } catch (err) {
    return [];
  }
}
