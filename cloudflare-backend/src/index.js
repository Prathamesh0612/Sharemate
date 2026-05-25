/**
 * index.js — Sharemate Cloudflare Worker (Master Node) v2 — Full Feature Set
 *
 * Endpoints:
 *   POST /api/request-upload    — Get presigned URL (file OR text, any delivery mode)
 *   POST /api/confirm-upload    — Confirm upload complete, trigger email if needed
 *   GET  /api/resolve-pin/:pin  — Download file by PIN (pin/qr mode)
 *   POST /api/validate-otp      — Validate email OTP to get download URL
 *   POST /api/resend-otp        — Resend OTP to recipient
 *   POST /api/delete-upload     — Delete a file by its delete_token
 *   GET  /api/health            — Health check
 *   GET  /api/admin/status      — Admin dashboard (secret protected)
 *   POST /api/admin/add-node    — Add new R2 account (secret protected)
 */

import {
  getActiveUploadNode, saveFile, updateNodeUsage,
  getFileByPin, getFileByPinNoIncrement,
  decrementNodeUsage, markFileDeleted, getFileByDeleteToken,
  checkOtpResendAllowed, recordOtpResend,
} from './db.js';
import { getPresignedUploadUrl, getPresignedDownloadUrl, getPresignedDeleteUrl } from './storage.js';
import {
  generatePin, generateUUID, generateFileKey, calculateExpiry,
  generateDeleteToken, generateOtp, hashOtp, hashIp,
  validateFileExtension, MAX_FILE_SIZE_BYTES, formatBytes,
} from './crypto-utils.js';
import { handleAdmin } from './admin.js';
import { sendOtpEmail } from './email.js';

// ============================================================
// IN-MEMORY SECURITY MECHANISMS (100% Free, Zero D1 Reads/Writes!)
// ============================================================
const memoryRateLimits = new Map();
const memoryOtpAttempts = new Map();
const memoryExpiredPins = new Set();
const MAX_EXPIRY_SECONDS = 7 * 24 * 60 * 60;
const MAX_DOWNLOADS = 10;
const MAX_EMAIL_RECIPIENTS = 3;

function checkMemoryRateLimit(ipHash, action, maxCount, windowMs = 3600000) {
  const now = Date.now();
  const key = `${ipHash}:${action}`;
  const record = memoryRateLimits.get(key);

  if (!record) {
    memoryRateLimits.set(key, { count: 1, resetTime: now + windowMs });
    return true;
  }

  if (now > record.resetTime) {
    memoryRateLimits.set(key, { count: 1, resetTime: now + windowMs });
    return true;
  }

  if (record.count >= maxCount) {
    return false; // Rate limited
  }

  record.count += 1;
  return true;
}

function checkMemoryOtpAttempts(pin, ipHash, maxAttempts = 5, windowMs = 900000) { // 15 mins
  const now = Date.now();
  const key = `${pin}:${ipHash}`;
  const record = memoryOtpAttempts.get(key);

  if (!record) return true;

  if (now > record.resetTime) {
    memoryOtpAttempts.delete(key);
    return true;
  }

  return record.attempts < maxAttempts;
}

function incrementMemoryOtpAttempts(pin, ipHash, windowMs = 900000) {
  const now = Date.now();
  const key = `${pin}:${ipHash}`;
  const record = memoryOtpAttempts.get(key);

  if (!record) {
    memoryOtpAttempts.set(key, { attempts: 1, resetTime: now + windowMs });
  } else {
    record.attempts += 1;
  }
}

function clearMemoryOtpAttempts(pin, ipHash) {
  const key = `${pin}:${ipHash}`;
  memoryOtpAttempts.delete(key);
}

// ============================================================
// MAIN WORKER ENTRY
// ============================================================

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return handleCors(request, env);

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/api/request-upload'  && request.method === 'POST') return withCors(await handleRequestUpload(request, env), request, env);
      if (path === '/api/confirm-upload'  && request.method === 'POST') return withCors(await handleConfirmUpload(request, env), request, env);
      if (path === '/api/validate-otp'    && request.method === 'POST') return withCors(await handleValidateOtp(request, env, ctx), request, env);
      if (path === '/api/resend-otp'      && request.method === 'POST') return withCors(await handleResendOtp(request, env), request, env);
      if (path === '/api/delete-upload'   && request.method === 'POST') return withCors(await handleDeleteUpload(request, env), request, env);
      if (path === '/api/health'          && request.method === 'GET')  return withCors(jsonOk({ status: 'ok', version: '2.0.0' }), request, env);
      if (path.startsWith('/api/resolve-pin/') && request.method === 'GET') {
        const pin = path.split('/api/resolve-pin/')[1];
        return withCors(await handleResolvePin(pin, request, env, ctx), request, env);
      }
      if (path.startsWith('/api/admin/')) return withCors(await handleAdmin(request, env), request, env);
      if (path === '/api/cron-cleanup' && request.method === 'GET') {
        const secret = url.searchParams.get('secret');
        if (!secret || secret !== env.ADMIN_SECRET) {
          return withCors(jsonError('Unauthorized', 401), request, env);
        }
        ctx.waitUntil(cleanupExpiredFiles(env));
        return withCors(jsonOk({ success: true, message: 'Cleanup task triggered.' }), request, env);
      }

      return withCors(jsonError('Route not found', 404), request, env);
    } catch (err) {
      console.error('Worker error:', err);
      return withCors(jsonError(`Internal server error: ${err.message}`, 500), request, env);
    }
  },

  // Cron: runs daily to clean up expired files and free storage
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanupExpiredFiles(env));
  },
};

// ============================================================
// POST /api/request-upload
//
// Handles BOTH file uploads and text uploads.
// Handles ALL delivery modes: 'pin', 'qr', 'email'.
//
// For FILE uploads:  returns presignedUploadUrl → browser uploads to R2 directly
// For TEXT uploads:  returns no presignedUploadUrl → text is sent in /confirm-upload
// ============================================================
async function handleRequestUpload(request, env) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400); }

  const {
    uploadType = 'file',       // 'file' or 'text'
    filename = 'file',
    fileSize = 0,
    contentType = 'application/octet-stream',
    expirySeconds = 600,
    maxDownloads = 3,
    iv,
    salt,
    viewOption = 'download',
    blockScreenshots = false,
    watermark = false,
    deliveryMode = 'pin',      // 'pin', 'qr', 'email'
    recipientEmails = [],
    otpLength = 6,
    otpType = 'numeric',
    // For text uploads, the encrypted text is sent here:
    encryptedText = null,
    decryptionKey = null,
  } = body;

  if (!iv || !salt) return jsonError('Missing required fields: iv, salt', 400);
  const modes = parseDeliveryModes(deliveryMode);
  if (modes.length === 0) return jsonError('Select at least one delivery mode.', 400);
  if (!env.RATE_LIMIT_SALT || !env.OTP_SECRET) {
    return jsonError('Server security secrets are not configured.', 503);
  }

  const safeExpirySeconds = clampNumber(expirySeconds, 60, MAX_EXPIRY_SECONDS, 600);
  const safeMaxDownloads = clampNumber(maxDownloads, 1, MAX_DOWNLOADS, 3);
  const safeOtpLength = clampNumber(otpLength, 4, 12, 6);
  const safeOtpType = otpType === 'alphanumeric' ? 'alphanumeric' : 'numeric';

  // ── File-specific validations ────────────────────────────────────────────────
  if (uploadType === 'file') {
    if (!filename || filename === 'file') {} // OK — default name is fine
    const extCheck = validateFileExtension(filename);
    if (!extCheck.ok) {
      return jsonError(`File type ".${extCheck.extension}" is not allowed for security reasons.`, 415);
    }
    if (fileSize > MAX_FILE_SIZE_BYTES) {
      return jsonError(`File size exceeds the 2 GB limit. Your file: ${formatBytes(fileSize)}.`, 413);
    }
  }

  // ── Email mode validation ────────────────────────────────────────────────────
  if (modes.includes('email')) {
    if (!recipientEmails || recipientEmails.length === 0) {
      return jsonError('Email delivery mode requires at least one recipient email.', 400);
    }
    if (recipientEmails.length > MAX_EMAIL_RECIPIENTS) {
      return jsonError(`Free tier allows up to ${MAX_EMAIL_RECIPIENTS} recipients per upload.`, 400);
    }
    if (!recipientEmails.every(isValidEmail)) {
      return jsonError('One or more recipient email addresses are invalid.', 400);
    }
    if (!env.RESEND_API_KEY && !env.BREVO_API_KEY) {
      return jsonError('Email delivery is not configured on this server. Use PIN mode instead.', 503);
    }
  }

  // ── Rate limiting: 20 uploads per IP per hour ────────────────────────────────
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '0.0.0.0';
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = checkMemoryRateLimit(ipHash, 'upload', 20);
  if (!allowed) return jsonError('Too many uploads. You have reached the limit of 20 uploads per hour. Please try again later.', 429);

  // ── Generate IDs and tokens ──────────────────────────────────────────────────
  const file_id      = generateUUID();
  const pin          = generatePin();
  const deleteToken  = generateDeleteToken();
  const expires_at   = calculateExpiry(safeExpirySeconds);

  // ── OTP for email mode ───────────────────────────────────────────────────────
  let otp_hash = null;
  let rawOtp   = null;
  if (modes.includes('email')) {
    rawOtp   = generateOtp(safeOtpLength, safeOtpType);
    otp_hash = await hashOtp(rawOtp, pin, env.OTP_SECRET);
  }

  // ── Handle TEXT upload ───────────────────────────────────────────────────────
  if (uploadType === 'text') {
    if (!encryptedText) return jsonError('Text upload requires encryptedText field.', 400);

    await saveFile(env.DB, {
      file_id, pin, delete_token: deleteToken,
      node_id: null, file_key: null,
      upload_type: 'text', text_content: encryptedText,
      original_filename: filename || 'text_snippet',
      file_size: new TextEncoder().encode(encryptedText).length,
      content_type: 'text/plain',
      iv, salt, expires_at, max_downloads: safeMaxDownloads,
      view_option: viewOption, block_screenshots: blockScreenshots, watermark,
      delivery_mode: deliveryMode, recipient_emails: recipientEmails,
      otp_hash, otp_length: safeOtpLength, otp_type: safeOtpType,
      decryption_key: decryptionKey,
    });

    // For email mode, we'll send the email in confirm-upload with the full shareUrl
    return jsonOk({
      uploadType: 'text',
      file_id,
      pin,
      deleteToken,
      expires_at,
      needsConfirm: modes.includes('email'),
      rawOtp,
    });
  }

  // ── Handle FILE upload ───────────────────────────────────────────────────────
  const node = await getActiveUploadNode(env.DB, fileSize);
  if (!node) return jsonError('All storage nodes are currently full. Please contact the administrator to add more storage capacity.', 507);

  const fileKey = generateFileKey(filename);
  const presignedUploadUrl = await getPresignedUploadUrl(node, fileKey, contentType, 3600);

  await saveFile(env.DB, {
    file_id, pin, delete_token: deleteToken,
    node_id: node.node_id, file_key: fileKey,
    upload_type: 'file', text_content: null,
    original_filename: filename,
    file_size: fileSize, content_type: contentType,
    iv, salt, expires_at, max_downloads: safeMaxDownloads,
    view_option: viewOption, block_screenshots: blockScreenshots, watermark,
    delivery_mode: deliveryMode, recipient_emails: recipientEmails,
    otp_hash, otp_length: safeOtpLength, otp_type: safeOtpType,
    decryption_key: decryptionKey,
  });

  return jsonOk({
    uploadType: 'file',
    presignedUploadUrl,   // Browser uploads encrypted bytes directly to this URL
    file_id,
    pin,
    node_id: node.node_id,
    deleteToken,
    expires_at,
    rawOtp,
  });
}

// ============================================================
// POST /api/confirm-upload
//
// Called AFTER the browser has uploaded the encrypted file to R2.
// - Updates storage usage counter
// - Sends email with OTP if delivery mode is 'email'
// ============================================================
async function handleConfirmUpload(request, env) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400); }

  const { file_id, node_id, actualFileSize, shareUrl } = body;

  if (!file_id) return jsonError('Missing required field: file_id', 400);

  // Update node storage usage (for file uploads)
  if (node_id && actualFileSize) {
    await updateNodeUsage(env.DB, node_id, actualFileSize);
  }

  // Check if this file uses email delivery — if so, send the OTP email
  const file = await env.DB
    .prepare(`SELECT delivery_mode, recipient_emails, otp_hash, pin, expires_at, original_filename FROM files WHERE file_id = ?`)
    .bind(file_id)
    .first();

  if (!file) return jsonError('File record not found.', 404);

  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (allowedModes.includes('email') && shareUrl) {
    // Get the raw OTP from the DB — wait, we only store the HASH.
    // The OTP was generated in request-upload. Problem: we need the RAW OTP to send in email.
    // Solution: regenerate OTP using a deterministic approach... actually we can't.
    // Better solution: store raw OTP temporarily and clear it after email is sent.
    // Since we stored the hash only (secure), we need the shareUrl from frontend.
    // The frontend sends us the shareUrl which already includes the OTP as a query param.
    // Actually... let's store the raw OTP temporarily in D1 and delete after sending.
    // SIMPLER: generate OTP in confirm-upload (not request-upload), store raw temporarily.
    // For now: the frontend sends back the raw OTP for us to include in the email.
    const { rawOtp } = body;

    const emails = JSON.parse(file.recipient_emails || '[]');
    const emailPromises = emails.map(email => {
      let personalizedUrl = shareUrl;
      const hashIndex = shareUrl.indexOf('#');
      if (hashIndex !== -1) {
        const urlPart = shareUrl.substring(0, hashIndex);
        const hashPart = shareUrl.substring(hashIndex);
        personalizedUrl = `${urlPart}&email=${encodeURIComponent(email)}${hashPart}`;
      } else {
        personalizedUrl = `${shareUrl}&email=${encodeURIComponent(email)}`;
      }

      return sendOtpEmail({
        to: email,
        otp: rawOtp || '------',
        pin: file.pin,
        shareUrl: personalizedUrl,
        filename: file.original_filename,
        expiresAt: file.expires_at,
        env,
      });
    });

    const results = await Promise.allSettled(emailPromises);
    const sent = results.filter(r => r.status === 'fulfilled' && r.value?.success).length;
    const failed = emails.length - sent;

    return jsonOk({
      success: true,
      emailsSent: sent,
      emailsFailed: failed,
      message: sent > 0
        ? `File secured! OTP sent to ${sent} recipient${sent > 1 ? 's' : ''}.`
        : 'Upload saved but email delivery failed. Please share the PIN manually.',
    });
  }

  return jsonOk({ success: true, message: 'Upload confirmed.' });
}

// ============================================================
// GET /api/resolve-pin/:pin
//
// Used for PIN and QR mode.
// Returns presigned download URL + all file metadata for decryption.
// ============================================================
async function handleResolvePin(pin, request, env, ctx) {
  if (!pin || !/^\d{4,12}$/.test(pin)) {
    return jsonError('Invalid PIN format.', 400);
  }

  // ── Rate limiting: 100 PIN resolutions per IP per hour (100% Free V8 Memory) ──
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '0.0.0.0';
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = checkMemoryRateLimit(ipHash, 'resolve_pin', 100);
  if (!allowed) {
    return jsonError('Too many attempts. You have reached the limit of 100 PIN lookups per hour. Please try again later.', 429);
  }

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (memoryExpiredPins.has(pin)) {
    return jsonError('This file has expired and is no longer available.', 404);
  }

  const result = await getFileByPin(env.DB, pin);
  if (result.error) {
    // If the file is expired or deleted, cache it in memory to block repeat spammers
    if (result.error.includes('expired') || result.error.includes('limit') || result.error.includes('not found')) {
      memoryExpiredPins.add(pin);
    }
    return jsonError(result.error, 404);
  }

  const { file } = result;

  // ── Block PIN-mode resolution for Email-only delivery files ──────────────────────
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('pin') && !allowedModes.includes('qr')) {
    return jsonError('This file was sent via Email and requires OTP verification. Please use the Email tab.', 403);
  }

  // Real-time deletion: if this download increments the count past the maximum, trigger a delayed delete!
  // Note: D1 getFileByPin returns the OLD download_count, so we add 1 to check if it's the last download.
  if (file.download_count + 1 >= file.max_downloads && ctx) {
    memoryExpiredPins.add(pin); // Block immediately in memory
    ctx.waitUntil(deleteFromR2WithDelay(file, env));
  }

  return buildDownloadResponse(file, env);
}

// ============================================================
// POST /api/validate-otp
//
// Used for EMAIL delivery mode.
// Validates email + OTP, then returns the download URL.
// ============================================================
async function handleValidateOtp(request, env, ctx) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400); }

  const { pin, file_id, email, otp } = body;
  const lookupValue = pin || file_id;
  if (!lookupValue || !email || !otp) return jsonError('Missing required fields: pin or file_id, email, otp', 400);

  // Rate limit: 10 OTP validation attempts per IP per hour
  const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = checkMemoryRateLimit(ipHash, 'validate_otp', 10);
  if (!allowed) return jsonError('Too many validation attempts. Please wait before trying again.', 429);

  // OTP brute force check: 5 attempts per 15 minutes per lookupValue per IP
  const canAttempt = checkMemoryOtpAttempts(lookupValue, ipHash);
  if (!canAttempt) return jsonError('Too many incorrect OTP attempts. Please wait 15 minutes.', 429);

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (memoryExpiredPins.has(lookupValue)) {
    return jsonError('This file has expired and is no longer available.', 404);
  }

  // Get file record (without incrementing download count yet)
  const result = await getFileByPinNoIncrement(env.DB, lookupValue);
  if (result.error) {
    if (result.error.includes('expired') || result.error.includes('limit') || result.error.includes('not found')) {
      memoryExpiredPins.add(lookupValue);
    }
    return jsonError(result.error, 404);
  }

  const { file } = result;
  const canonicalPin = file.pin;

  // Validate delivery mode
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('email')) {
    return jsonError('This file uses PIN mode, not email OTP.', 400);
  }

  // Validate that email is in the recipient list
  const recipientEmails = JSON.parse(file.recipient_emails || '[]');
  const normalizedEmail = email.trim().toLowerCase();
  if (!recipientEmails.map(e => e.toLowerCase()).includes(normalizedEmail)) {
    incrementMemoryOtpAttempts(lookupValue, ipHash);
    return jsonError('This email address is not a recipient of this file.', 403);
  }

  // Validate OTP
  const expectedHash = await hashOtp(otp.trim(), canonicalPin, env.OTP_SECRET);
  if (expectedHash !== file.otp_hash) {
    incrementMemoryOtpAttempts(lookupValue, ipHash);
    return jsonError('Incorrect OTP. Please check and try again.', 401);
  }

  // OTP is correct! Clear brute-force attempts
  clearMemoryOtpAttempts(lookupValue, ipHash);

  // Now increment download count and return the download URL
  await env.DB.prepare(`UPDATE files SET download_count = download_count + 1 WHERE file_id = ?`).bind(file.file_id).run();

  // Check if max downloads reached after increment
  if (file.download_count + 1 >= file.max_downloads) {
    await env.DB.prepare(`UPDATE files SET is_deleted = 1 WHERE file_id = ?`).bind(file.file_id).run();
    memoryExpiredPins.add(lookupValue); // Block immediately in memory
    memoryExpiredPins.add(canonicalPin); // Block by both lookupValue and PIN
    if (ctx) {
      ctx.waitUntil(deleteFromR2WithDelay(file, env));
    }
  }

  return buildDownloadResponse(file, env);
}

// ============================================================
// POST /api/resend-otp
//
// Regenerates and resends the OTP email.
// Has rate limiting and resend count limits.
// ============================================================
async function handleResendOtp(request, env) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400); }

  const { pin, file_id, email, shareUrl } = body;
  const lookupValue = pin || file_id;
  if (!lookupValue || !email) return jsonError('Missing required fields: pin or file_id, email', 400);

  // Rate limit: 5 resend attempts per IP per hour
  const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = checkMemoryRateLimit(ipHash, 'resend_otp', 5);
  if (!allowed) return jsonError('Too many resend attempts. Please wait before trying again.', 429);

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (memoryExpiredPins.has(lookupValue)) {
    return jsonError('This file has expired and is no longer available.', 404);
  }

  // Check resend limits and cooldown
  const resendCheck = await checkOtpResendAllowed(env.DB, lookupValue);
  if (!resendCheck.allowed) return jsonError(resendCheck.reason, 429);

  // Get the file record
  const file = await env.DB
    .prepare(`SELECT pin, file_id, delivery_mode, recipient_emails, expires_at, original_filename, otp_length, otp_type FROM files WHERE (pin = ? OR file_id = ?) AND is_deleted = 0`)
    .bind(lookupValue, lookupValue)
    .first();

  if (!file) return jsonError('File not found or has expired.', 404);
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('email')) return jsonError('This file does not use email delivery.', 400);

  const recipientEmails = JSON.parse(file.recipient_emails || '[]');
  const normalizedEmail = email.trim().toLowerCase();
  if (!recipientEmails.map(e => e.toLowerCase()).includes(normalizedEmail)) {
    return jsonError('This email is not a recipient of this file.', 403);
  }

  // Generate a NEW OTP
  const newOtp   = generateOtp(file.otp_length || 6, file.otp_type || 'numeric');
  const newHash  = await hashOtp(newOtp, file.pin, env.OTP_SECRET);

  // Update the OTP hash in the DB
  await env.DB
    .prepare(`UPDATE files SET otp_hash = ?, otp_resend_count = otp_resend_count + 1, last_resend_at = datetime('now') WHERE file_id = ?`)
    .bind(newHash, file.file_id)
    .run();

  // Send the new OTP email
  const emailResult = await sendOtpEmail({
    to: normalizedEmail,
    otp: newOtp,
    pin: file.pin,
    shareUrl: shareUrl || '',
    filename: file.original_filename,
    expiresAt: file.expires_at,
    env,
  });

  if (!emailResult.success) return jsonError('Failed to send email. Please try again.', 503);

  return jsonOk({ success: true, message: 'New OTP sent to your email.' });
}

// ============================================================
// POST /api/delete-upload
//
// Deletes a file using the secret deleteToken returned at upload time.
// Frees storage on the node and removes the R2 object.
// ============================================================
async function handleDeleteUpload(request, env) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400); }

  const { deleteToken } = body;
  if (!deleteToken) return jsonError('Missing required field: deleteToken', 400);

  const file = await getFileByDeleteToken(env.DB, deleteToken);
  if (!file) return jsonError('Invalid token or file already deleted.', 404);

  // Mark as deleted in D1
  await markFileDeleted(env.DB, file.file_id);

  // Free storage on the node (if it's a file upload)
  if (file.node_id && file.file_size) {
    await decrementNodeUsage(env.DB, file.node_id, file.file_size);
  }

  // Delete the actual file from R2 (best-effort — don't fail if this errors)
  if (file.file_key && file.node_id) {
    try {
      await deleteFromR2({ file_id: file.file_id, file_key: file.file_key }, env);
    } catch (e) {
      console.error('R2 delete failed (non-fatal):', e);
    }
  }

  return jsonOk({ success: true, message: 'File deleted successfully.' });
}

// ============================================================
// SHARED: Build download response for both resolve-pin and validate-otp
// ============================================================
async function buildDownloadResponse(file, env) {
  // Text uploads: return encrypted text content directly
  if (file.upload_type === 'text') {
    return jsonOk({
      uploadType: 'text',
      textContent: file.text_content,  // Encrypted base64 — frontend decrypts it
      filename: file.original_filename,
      iv: file.iv,
      salt: file.salt,
      expiresAt: file.expires_at,
      downloadsRemaining: Math.max(0, file.max_downloads - file.download_count),
      viewOption: file.view_option,
      blockScreenshots: !!file.block_screenshots,
      watermark: !!file.watermark,
      decryptionKey: file.decryption_key,
    });
  }

  // File uploads: generate presigned download URL from the correct node
  const nodeCredentials = {
    account_id: file.account_id,
    access_key_id: file.access_key_id,
    secret_access_key: file.secret_access_key,
    bucket_name: file.bucket_name,
  };

  const presignedDownloadUrl = await getPresignedDownloadUrl(
    nodeCredentials,
    file.file_key,
    file.original_filename,
    300  // URL valid for 5 minutes
  );

  return jsonOk({
    uploadType: 'file',
    presignedDownloadUrl,
    filename: file.original_filename,
    fileSize: file.file_size,
    contentType: file.content_type,
    iv: file.iv,
    salt: file.salt,
    expiresAt: file.expires_at,
    downloadsRemaining: Math.max(0, file.max_downloads - file.download_count),
    viewOption: file.view_option,         // 'download' or 'open' — frontend handles DRM
    blockScreenshots: !!file.block_screenshots,
    watermark: !!file.watermark,
    decryptionKey: file.decryption_key,
  });
}

// ============================================================
// CLEANUP: Daily cron trigger — cleans up expired files
// ============================================================
async function cleanupExpiredFiles(env) {
  console.log('Running daily cleanup...');

  const result = await env.DB
    .prepare(`
      SELECT f.file_id, f.node_id, f.file_key, f.file_size,
             sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
      FROM files f
      LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
      WHERE (f.expires_at < datetime('now') OR f.download_count >= f.max_downloads)
        AND f.is_deleted = 0
      LIMIT 100
    `)
    .all();

  if (!result.results?.length) return;

  for (const file of result.results) {
    try {
      if (file.file_key && file.account_id) await deleteFromR2(file, env);
      await markFileDeleted(env.DB, file.file_id);
      if (file.node_id && file.file_size) await decrementNodeUsage(env.DB, file.node_id, file.file_size);
      console.log(`Cleaned up file ${file.file_id}`);
    } catch (err) {
      console.error(`Failed to clean up ${file.file_id}:`, err);
    }
  }

  // Also clean up old rate limit and OTP attempt records
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 13);
  await env.DB.prepare(`DELETE FROM rate_limits WHERE hour_bucket < ?`).bind(cutoff).run();
  const otpCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  await env.DB.prepare(`DELETE FROM otp_attempts WHERE window_start < ?`).bind(otpCutoff).run();
}

// Helper to delete from R2 with a delay (so browser can finish downloading bytes)
function deleteFromR2WithDelay(file, env, delayMs = 120000) { // 2 minutes
  return new Promise((resolve) => {
    setTimeout(async () => {
      try {
        await deleteFromR2(file, env);
        console.log(`Delayed physical cleanup complete for file ${file.file_id}`);
      } catch (e) {
        console.error('Delayed R2 delete failed:', e);
      }
      resolve();
    }, delayMs);
  });
}

async function deleteFromR2(file, env) {
  // Get node credentials from DB if not already on the file object
  let node = file;
  if (!node.account_id && node.node_id) {
    node = await env.DB.prepare(`SELECT * FROM storage_nodes WHERE node_id = ?`).bind(file.node_id).first() || file;
  }
  if (!node.account_id) return;

  const url = await getPresignedDeleteUrl(node, file.file_key, 300);
  const res = await fetch(url, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) {
    throw new Error(`R2 DELETE failed: ${res.status}`);
  }
}

// ============================================================
// CORS helpers
// ============================================================
function handleCors(request, env) {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}

function withCors(response, request, env) {
  const headers = corsHeaders(request, env);
  const newResponse = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) newResponse.headers.set(k, v);
  return newResponse;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = env.FRONTEND_URL || '*';
  
  let finalAllowed = allowed;
  if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
    finalAllowed = origin;
  } else if (allowed === '*') {
    finalAllowed = origin;
  }
  
  return {
    'Access-Control-Allow-Origin': finalAllowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function parseDeliveryModes(deliveryMode = '') {
  return String(deliveryMode)
    .split(',')
    .map(mode => mode.trim().toLowerCase())
    .filter(Boolean);
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim().toLowerCase());
}

// ============================================================
// JSON helpers
// ============================================================
function jsonOk(data)              { return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
function jsonError(msg, status=400){ return new Response(JSON.stringify({ error: msg }), { status, headers: { 'Content-Type': 'application/json' } }); }
