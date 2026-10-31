/**
 * db.js — All D1 Database interactions (v2 — Full Feature Set)
 */

// ============================================================
// STORAGE NODE FUNCTIONS
// ============================================================

export async function getActiveUploadNode(db, fileSizeBytes) {
  // 0. Opportunistically release space from stale/abandoned pending uploads (> 2 hours old)
  try {
    const stalePending = await db
      .prepare(`SELECT file_id, node_id, file_size FROM files WHERE status = 'pending' AND is_deleted = 0 AND created_at < datetime('now', '-120 minutes') LIMIT 20`)
      .all();
    for (const f of (stalePending.results || [])) {
      if (f.node_id && f.file_size) {
        await decrementNodeUsage(db, f.node_id, f.file_size, f.file_id);
      }
      await db.prepare(`UPDATE files SET is_deleted = 1 WHERE file_id = ?`).bind(f.file_id).run();
    }
  } catch (e) {
    // Non-fatal
  }

  // 1. Fetch active storage nodes in sequential priority order (Node 1 first, then Node 2, etc.)
  const result = await db
    .prepare(`SELECT * FROM storage_nodes WHERE is_active = 1 ORDER BY created_at ASC, node_id ASC`)
    .all();

  if (!result.results || result.results.length === 0) return null;

  const NINE_GB = 9 * 1024 * 1024 * 1024; // 9 GB threshold

  // Rule: Only shift to the next node if the current node is >= 9 GB
  // OR if the incoming file would exceed the current node's remaining capacity!
  let selectedNode = null;

  for (const node of result.results) {
    const limit = node.bytes_limit || (9.5 * 1024 * 1024 * 1024);
    if (node.bytes_used < NINE_GB && (node.bytes_used + fileSizeBytes) <= limit) {
      selectedNode = node;
      break;
    }
  }

  // Fallback: If all active nodes have >= 9 GB, find the first active node that can still fit the file before its limit
  if (!selectedNode) {
    for (const node of result.results) {
      const limit = node.bytes_limit || (9.5 * 1024 * 1024 * 1024);
      if ((node.bytes_used + fileSizeBytes) <= limit) {
        selectedNode = node;
        break;
      }
    }
  }

  if (!selectedNode) return null; // No available node has enough space for this file

  // Atomically reserve the space
  const updateRes = await db.prepare(`
    UPDATE storage_nodes
    SET bytes_used = bytes_used + ?
    WHERE node_id = ? AND bytes_used + ? <= bytes_limit
  `).bind(fileSizeBytes, selectedNode.node_id, fileSizeBytes).run();

  if (updateRes.meta.changes === 0) {
    return null; // Concurrency conflict
  }

  return selectedNode;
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
        SET daily_uploaded_bytes = ?,
            last_upload_date = ?,
            is_active = CASE WHEN bytes_used >= bytes_limit THEN 0 ELSE is_active END
        WHERE node_id = ?
      `)
      .bind(fileSizeBytes, today, node_id)
      .run();
  } else {
    await db
      .prepare(`
        UPDATE storage_nodes 
        SET daily_uploaded_bytes = daily_uploaded_bytes + ?,
            is_active = CASE WHEN bytes_used >= bytes_limit THEN 0 ELSE is_active END
        WHERE node_id = ?
      `)
      .bind(fileSizeBytes, node_id)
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

  const res = await db
    .prepare(`
      UPDATE daily_stats
      SET global_emails_sent = global_emails_sent + ?
      WHERE date = ? AND global_emails_sent + ? <= 295
    `)
    .bind(count, today, count)
    .run();
    
  return res.meta.changes > 0;
}

export async function decrementNodeUsage(db, node_id, fileSizeBytes, file_id) {
  if (!node_id || !fileSizeBytes || !file_id) return;
  
  const res = await db
    .prepare(`UPDATE files SET storage_decremented = 1 WHERE file_id = ? AND storage_decremented = 0`)
    .bind(file_id)
    .run();
    
  if (res.meta.changes > 0) {
    await db
      .prepare(`UPDATE storage_nodes SET bytes_used = MAX(0, bytes_used - ?), is_active = 1 WHERE node_id = ?`)
      .bind(fileSizeBytes, node_id)
      .run();
  }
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
    one_download_per_device
  } = fileData;

  // Auto-migrate schema if one_download_per_device is missing
  try {
    await db.prepare(`ALTER TABLE files ADD COLUMN one_download_per_device INTEGER DEFAULT 0`).run();
  } catch (e) {
    // Column already exists
  }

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
        confirm_token, recipient_email_hash,
        one_download_per_device
      ) VALUES (
        ?, ?, ?,
        ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?,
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
      confirm_token || null, fileData.recipient_email_hash || null,
      one_download_per_device ? 1 : 0
    )
    .run();
}

/**
 * Checks if a specific device has already downloaded a file (read-only).
 */
export async function checkDeviceDownloadAllowed(db, file_id, device_id) {
  if (!device_id) return { allowed: true };

  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS file_device_downloads (
        file_id     TEXT NOT NULL,
        device_id   TEXT NOT NULL,
        downloaded_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (file_id, device_id)
      )
    `).run();
  } catch (e) {}

  const existing = await db
    .prepare(`SELECT 1 FROM file_device_downloads WHERE file_id = ? AND device_id = ?`)
    .bind(file_id, device_id)
    .first();

  if (existing) {
    return { allowed: false, error: 'This file has already been downloaded on this device.' };
  }

  return { allowed: true };
}

/**
 * Records a device download once the user actually downloads a file.
 */
export async function recordDeviceDownload(db, file_id, device_id) {
  if (!device_id) return;

  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS file_device_downloads (
        file_id     TEXT NOT NULL,
        device_id   TEXT NOT NULL,
        downloaded_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (file_id, device_id)
      )
    `).run();
  } catch (e) {}

  await db
    .prepare(`INSERT OR IGNORE INTO file_device_downloads (file_id, device_id) VALUES (?, ?)`)
    .bind(file_id, device_id)
    .run();
}

/**
 * Checks if a specific device has already downloaded a file,
 * and records the download if not already present.
 */
export async function checkAndRecordDeviceDownload(db, file_id, device_id) {
  const check = await checkDeviceDownloadAllowed(db, file_id, device_id);
  if (!check.allowed) return check;
  await recordDeviceDownload(db, file_id, device_id);
  return { allowed: true };
}

/**
 * Gets a file by PIN and validates expiry + download limits.
 * Increments the download counter.
 * Returns full node credentials for presigned URL generation.
 */
export async function getFileByPin(db, pin) {
  // 1. Atomically increment the download count and return the updated row.
  const updatedFile = await db
    .prepare(`
      UPDATE files
      SET download_count = download_count + 1,
          is_deleted = CASE WHEN download_count + 1 >= max_downloads THEN 1 ELSE is_deleted END
      WHERE pin = ? 
        AND is_deleted = 0 
        AND download_count < max_downloads 
        AND expires_at >= datetime('now')
      RETURNING *
    `)
    .bind(pin)
    .first();

  if (!updatedFile) {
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

  // 2. Fetch storage node credentials if needed
  let nodeCredentials = { account_id: null, access_key_id: null, secret_access_key: null, bucket_name: null };
  if (updatedFile.node_id) {
    const sn = await db.prepare(`SELECT account_id, access_key_id, secret_access_key, bucket_name FROM storage_nodes WHERE node_id = ?`).bind(updatedFile.node_id).first();
    if (sn) nodeCredentials = sn;
  }

  return { file: { ...updatedFile, ...nodeCredentials } };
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

  if (!file) return { error: 'File not found. The PIN may be incorrect or the file has been deleted.' };

  const now = new Date();
  if (new Date(file.expires_at) < now) {
    return { error: 'This file has expired and is no longer available.' };
  }

  if (file.download_count >= file.max_downloads) {
    return { error: 'This file has reached its maximum download limit.' };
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

  const res = await db
    .prepare(`
      INSERT INTO rate_limits (ip_hash, action, hour_bucket, count) VALUES (?, ?, ?, 1)
      ON CONFLICT(ip_hash, action, hour_bucket) DO UPDATE SET count = count + 1
      WHERE count < ?
    `)
    .bind(ipHash, action, hourBucket, maxCount)
    .run();

  return res.meta.changes > 0;
}

export async function checkAndIncrementDailyRateLimit(db, ipHash, action, maxCount) {
  if (await checkIfWhitelisted(db, ipHash)) return true;
  const dayBucket = new Date().toISOString().slice(0, 10);

  const res = await db
    .prepare(`
      INSERT INTO rate_limits (ip_hash, action, hour_bucket, count) VALUES (?, ?, ?, 1)
      ON CONFLICT(ip_hash, action, hour_bucket) DO UPDATE SET count = count + 1
      WHERE count < ?
    `)
    .bind(ipHash, action, dayBucket, maxCount)
    .run();

  return res.meta.changes > 0;
}

export async function checkGlobalRateLimit(db, action, maxPerHour) {
  const hourBucket = new Date().toISOString().slice(0, 13);
  const res = await db.prepare(`
    INSERT INTO global_rate_limits (action, hour_bucket, count) VALUES (?, ?, 1)
    ON CONFLICT(action, hour_bucket) DO UPDATE SET count = count + 1
    WHERE count < ?
  `).bind(action, hourBucket, maxPerHour).run();
  return res.meta.changes > 0;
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

export async function getWrongPinCount(db, ipHash) {
  const hourBucket = new Date().toISOString().slice(0, 13);
  const record = await db
    .prepare(`SELECT count FROM rate_limits WHERE ip_hash = ? AND action = 'wrong_pin' AND hour_bucket = ?`)
    .bind(ipHash, hourBucket)
    .first();
  return record?.count || 0;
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

// ============================================================
// EXTENDED NODE & FILE MANAGEMENT
// ============================================================

export async function toggleNode(db, node_id) {
  const node = await db.prepare(`SELECT is_active FROM storage_nodes WHERE node_id = ?`).bind(node_id).first();
  if (!node) throw new Error('Node not found.');
  const newActive = node.is_active ? 0 : 1;
  await db.prepare(`UPDATE storage_nodes SET is_active = ? WHERE node_id = ?`).bind(newActive, node_id).run();
  return newActive === 1;
}

export async function upgradeNode(db, node_id, newBytesLimit) {
  await db.prepare(`UPDATE storage_nodes SET bytes_limit = ? WHERE node_id = ?`).bind(newBytesLimit, node_id).run();
}

export async function deleteNode(db, node_id) {
  await db.prepare(`DELETE FROM storage_nodes WHERE node_id = ?`).bind(node_id).run();
}

export async function syncNodeStorage(db, specificNodeId = null) {
  const nodes = specificNodeId
    ? await db.prepare(`SELECT * FROM storage_nodes WHERE node_id = ?`).bind(specificNodeId).all()
    : await db.prepare(`SELECT * FROM storage_nodes`).all();

  for (const node of (nodes.results || [])) {
    const usage = await db.prepare(`
      SELECT COALESCE(SUM(file_size), 0) as total_used
      FROM files
      WHERE node_id = ? AND is_deleted = 0 AND (expires_at IS NULL OR expires_at > datetime('now'))
    `).bind(node.node_id).first();

    const actualBytes = usage?.total_used || 0;
    await db.prepare(`UPDATE storage_nodes SET bytes_used = ? WHERE node_id = ?`).bind(actualBytes, node.node_id).run();
  }
}

export async function wipeNodeFiles(db, node_id, env) {
  const files = await db.prepare(`SELECT file_id, file_key FROM files WHERE node_id = ?`).bind(node_id).all();
  
  const { deleteR2Object, mockStorageStore } = await import('./storage.js');
  for (const f of (files.results || [])) {
    if (f.file_key) {
      try {
        if (env.ENVIRONMENT === 'development') {
          mockStorageStore.delete(f.file_key);
        } else {
          await deleteR2Object(env, f.file_key, node_id);
        }
      } catch (err) {
        console.error(`Failed to delete object ${f.file_key}:`, err);
      }
    }
  }

  await db.prepare(`DELETE FROM files WHERE node_id = ?`).bind(node_id).run();
  await db.prepare(`UPDATE storage_nodes SET bytes_used = 0 WHERE node_id = ?`).bind(node_id).run();

  return (files.results || []).length;
}

export async function getRecentFiles(db, limit = 25) {
  try {
    const res = await db.prepare(`
      SELECT file_id, pin, node_id, original_filename, file_size, delivery_mode, upload_type, download_count, max_downloads, expires_at, created_at, is_deleted
      FROM files
      ORDER BY created_at DESC
      LIMIT ?
    `).bind(limit).all();
    return res.results || [];
  } catch (e) {
    return [];
  }
}

