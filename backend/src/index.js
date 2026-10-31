/**
 * index.js — Sharemate Cloudflare Worker (Master Node) v2 — Full Feature Set (Direct Download Support)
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
  checkAndIncrementRateLimit, checkAndIncrementDailyRateLimit,
  checkOtpAttempts, incrementOtpAttempts, clearOtpAttempts,
  logAdminAction, getDailyStats, incrementUploadStats, incrementEmailStats,
  recordWrongPinAttempt, checkWrongPinBanned, getIpRule,
  checkGlobalRateLimit, getWrongPinCount,
} from './db.js';
import { getPresignedUploadUrl, getPresignedDownloadUrl, getPresignedDeleteUrl, getR2ObjectMetadata, mockStorageStore } from './storage.js';
import {
  generatePin, generateUUID, generateFileKey, calculateExpiry,
  generateDeleteToken, generateOtp, hashOtp, hashIp,
  validateFileExtension, MAX_FILE_SIZE_BYTES, formatBytes, verifyTurnstileToken,
  timingSafeEqual,
} from './crypto-utils.js';
import { handleAdmin } from './admin.js';
import { sendOtpEmail } from './email.js';

// ============================================================
// CONSTANTS & IN-MEMORY CACHES
// ============================================================
// Expired-PIN cache survives cold starts for DDoS protection (best-effort)
const memoryExpiredPins = new Set();
const MAX_EXPIRY_SECONDS = 15 * 24 * 60 * 60;
const MAX_DOWNLOADS = 100;
const MAX_EMAIL_RECIPIENTS = 10;

// Validation patterns
const PIN_REGEX = /^\d{4,12}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOOKUP_REGEX = /^(\d{4,12}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

// (Rate limiting and OTP brute-force protection now use D1 — see db.js)

// ============================================================
// MAIN WORKER ENTRY
// ============================================================

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return handleCors(request, env);

    const url = new URL(request.url);
    const path = url.pathname;

    const requestId = crypto.randomUUID().slice(0, 8);
    const logPrefix = `[${requestId}]`;

    // ── IP Firewall Block List Check (Excluding Admin routes & OPTIONS) ──
    const isAdminPath = path === '/admin' || path.startsWith('/admin/') || path.startsWith('/api/admin/');
    let ip = '0.0.0.0';
    try {
      ip = env.ENVIRONMENT === 'development' ? '127.0.0.1' : (request.headers.get('CF-Connecting-IP') || '0.0.0.0');
    } catch {}

    if (!isAdminPath && request.method !== 'OPTIONS') {
      try {
        const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
        const rule = await getIpRule(env.DB, ipHash);
        if (rule && rule.rule_type === 'blacklist') {
          return withCors(jsonError('Your IP address is blocked by the administrator.', 403, requestId), request, env);
        }
      } catch (err) {
        console.error(`${logPrefix} Firewall rule error:`, err);
      }
    }

    // ── User-Agent Filtering ──
    const ua = request.headers.get('User-Agent') || '';
    const isSuspiciousUA = !ua || /^(curl|python|go-http|java|axios\/0\.|node-fetch|wget)/i.test(ua);
    const isSensitivePath = ['/api/resolve-pin', '/api/validate-otp', '/api/request-upload'].some(p => path.startsWith(p));
    
    if (isSensitivePath && isSuspiciousUA && env.ENVIRONMENT !== 'development') {
      return withCors(jsonError('Automated access is not permitted.', 403, requestId), request, env);
    }

    // ── Content-Type Check for POST requests ──
    if (request.method === 'POST' && path !== '/api/mock-storage') {
      const ct = request.headers.get('Content-Type') || '';
      if (!ct.includes('application/json')) {
        return withCors(jsonError('Content-Type must be application/json', 415, requestId), request, env);
      }
    }

    try {
      if (path === '/api/limits'          && request.method === 'GET')  return withCors(await handleGetLimits(request, env, ip, logPrefix, requestId), request, env);
      if (path === '/api/request-upload'  && request.method === 'POST') return withCors(await handleRequestUpload(request, env, ip, logPrefix, requestId), request, env);
      if (path === '/api/confirm-upload'  && request.method === 'POST') return withCors(await handleConfirmUpload(request, env, ctx, ip, logPrefix, requestId), request, env);
      if (path === '/api/validate-otp'    && request.method === 'POST') return withCors(await handleValidateOtp(request, env, ctx, ip, logPrefix, requestId), request, env);
      if (path === '/api/resend-otp'      && request.method === 'POST') return withCors(await handleResendOtp(request, env, ip, logPrefix, requestId), request, env);
      if (path === '/api/delete-upload'    && request.method === 'POST') return withCors(await handleDeleteUpload(request, env, ip, logPrefix, requestId), request, env);
      if ((path === '/api/consume-download' || path === '/api/record-download') && request.method === 'POST') {
        return withCors(await handleConsumeDownload(request, env, ctx, ip, logPrefix, requestId), request, env);
      }
      if (path === '/api/health'           && request.method === 'GET')  return withCors(jsonOk({ status: 'ok', version: '2.0.0' }), request, env);
      if (path.startsWith('/api/resolve-pin/') && request.method === 'GET') {
        const pin = path.split('/api/resolve-pin/')[1];
        return withCors(await handleResolvePin(pin, request, env, ctx, ip, logPrefix, requestId), request, env);
      }
      if (path.startsWith('/api/mock-storage/')) {
        if (env.ENVIRONMENT !== 'development') {
          return withCors(jsonError('Not available in production.', 404, requestId), request, env);
        }
        const fileKey = decodeURIComponent(path.replace('/api/mock-storage/', ''));
        if (request.method === 'PUT') {
          const buffer = await request.arrayBuffer();
          mockStorageStore.set(fileKey, buffer);
          return withCors(new Response(null, { status: 200 }), request, env);
        }
        if (request.method === 'GET' || request.method === 'HEAD') {
          const data = mockStorageStore.get(fileKey);
          if (!data) return withCors(jsonError('Not found in mock storage', 404), request, env);
          return withCors(new Response(data, {
            status: 200,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(data.byteLength),
            }
          }), request, env);
        }
        if (request.method === 'DELETE') {
          mockStorageStore.delete(fileKey);
          return withCors(new Response(null, { status: 204 }), request, env);
        }
      }
      if (path === '/admin' || path.startsWith('/admin/') || path.startsWith('/api/admin/')) return withCors(await handleAdmin(request, env), request, env);
      if (path === '/api/cron-cleanup' && request.method === 'POST') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        if (!token || token !== env.ADMIN_SECRET) {
          return withCors(jsonError('Unauthorized', 401, requestId), request, env);
        }
        
        // Rate limit cron
        const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
        const cronAllowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'cron_trigger', 5);
        if (!cronAllowed) return withCors(jsonError('Rate limited.', 429, requestId), request, env);
        ctx.waitUntil(cleanupExpiredFiles(env));
        return withCors(jsonOk({ success: true, message: 'Cleanup task triggered.' }), request, env);
      }

      return withCors(jsonError('Route not found', 404, requestId), request, env);
    } catch (err) {
      console.error(`${logPrefix} Worker error:`, err);
      return withCors(jsonError('An internal error occurred. Please try again later.', 500, requestId), request, env);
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
async function handleRequestUpload(request, env, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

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
    turnstileToken = null, // Cloudflare Turnstile token from client
    customPin = null,
    oneDownloadPerDevice = false,
  } = body;

  if (!iv || !salt) return jsonError('Missing required fields: iv, salt', 400, requestId);
  const modes = parseDeliveryModes(deliveryMode);
  if (modes.length === 0) return jsonError('Select at least one delivery mode.', 400, requestId);
  if (!env.RATE_LIMIT_SALT || !env.OTP_SECRET) {
    return jsonError('Server security secrets are not configured.', 503, requestId);
  }

  // ── File Size Validation ──
  if (fileSize > MAX_FILE_SIZE_BYTES) {
    return jsonError(`File size exceeds the maximum allowed size of 2 GB.`, 413, requestId);
  }
  if (fileSize <= 0 && uploadType === 'file') {
    return jsonError('Invalid file size.', 400, requestId);
  }

  // ── Custom PIN Validation ──
  let pin;
  if (customPin) {
    if (!PIN_REGEX.test(String(customPin))) {
      return jsonError('Custom PIN must be 4–12 digits only.', 400, requestId);
    }
    const existing = await env.DB.prepare(`SELECT 1 FROM files WHERE pin = ? AND is_deleted = 0 AND expires_at >= datetime('now')`).bind(customPin).first();
    if (existing) return jsonError('This PIN is already in use. Please choose a different one.', 409, requestId);
    pin = String(customPin);
  } else {
    pin = generatePin();
  }

  // ── Global Daily Caps Verification ──
  const dailyStats = await getDailyStats(env.DB);
  if (dailyStats.global_uploads >= 10000) {
    return jsonError('Daily global upload count limit reached. Please try again tomorrow.', 429, requestId);
  }
  if (dailyStats.global_upload_bytes + fileSize > 9 * 1024 * 1024 * 1024) {
    return jsonError('Daily global upload bandwidth limit (9 GB) reached. Please try again tomorrow.', 429, requestId);
  }

  const safeExpirySeconds = clampNumber(expirySeconds, 60, MAX_EXPIRY_SECONDS, 600);
  const safeMaxDownloads = clampNumber(maxDownloads, 1, MAX_DOWNLOADS, 3);
  const safeOtpLength = clampNumber(otpLength, 4, 12, 6);
  const safeOtpType = otpType === 'alphanumeric' ? 'alphanumeric' : 'numeric';

  // ── IP Anti-Abuse Limits (generous for normal users, blocks bots/DDoS) ──
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  
  const origin = request.headers.get('Origin') || request.headers.get('Referer') || request.headers.get('Host') || '';
  const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1') || env.ENVIRONMENT === 'development' || !env.TURNSTILE_SECRET_KEY || String(env.TURNSTILE_SECRET_KEY).startsWith('1x0000');

  const allowedHour = await checkAndIncrementRateLimit(env.DB, ipHash, 'upload_hour', 50);
  if (!allowedHour) return jsonError('Unusual upload activity detected from your IP. Please try again later.', 429);
  const allowedDay = await checkAndIncrementDailyRateLimit(env.DB, ipHash, 'upload_day', 200);
  if (!allowedDay) return jsonError('Daily upload limit reached from your IP. Please try again tomorrow.', 429);

  // ── Email Protections & Limits ──
  if (modes.includes('email')) {
    if (dailyStats.global_emails_sent >= 295) {
      return jsonError('Daily email delivery limit reached for this server. Please use PIN or QR code mode instead.', 429);
    }
    if (dailyStats.global_emails_sent + recipientEmails.length > 305) {
      return jsonError('Sending these emails would exceed the daily server limits. Please use PIN or QR code mode.', 429);
    }

    // Turnstile is strictly required for email mode in production to block spam bots
    if (!turnstileToken && env.ENVIRONMENT !== 'development') {
      return jsonError('Turnstile verification is required for email delivery to prevent email spam.', 401, requestId);
    }
    if (turnstileToken) {
      const isHuman = await verifyTurnstileToken(turnstileToken, env.TURNSTILE_SECRET_KEY, env.ENVIRONMENT === 'development', env.ENVIRONMENT === 'development');
      if (!isHuman) {
        return jsonError('Turnstile verification failed. Please try again.', 401, requestId);
      }
    }

    // Email uploads/IP/hour: 10, Email uploads/IP/day: 50
    const allowedEmailHour = await checkAndIncrementRateLimit(env.DB, ipHash, 'email_upload_hour', 10);
    if (!allowedEmailHour) return jsonError('Email delivery is limited to 10 uploads per hour per IP.', 429);
    const allowedEmailDay = await checkAndIncrementDailyRateLimit(env.DB, ipHash, 'email_upload_day', 50);
    if (!allowedEmailDay) return jsonError('Email delivery is limited to 50 uploads per day per IP.', 429);

    if (recipientEmails.length > MAX_EMAIL_RECIPIENTS) {
      return jsonError(`Free tier allows up to ${MAX_EMAIL_RECIPIENTS} recipients per upload.`, 400);
    }
    if (!recipientEmails.every(isValidEmail)) {
      return jsonError('One or more recipient email addresses are invalid.', 400);
    }
    if (!env.RESEND_API_KEY && !env.BREVO_API_KEY && !isLocalhost) {
      return jsonError('Email delivery is not configured on this server. Use PIN mode instead.', 503);
    }
  }

  // ── File-specific validations ──
  let isLargeFile = false;
  if (uploadType === 'file') {
    const extCheck = validateFileExtension(filename);
    if (!extCheck.ok) {
      return jsonError(`File type ".${extCheck.extension}" is not allowed for security reasons.`, 415);
    }

    // Verified upload rules: files > 250MB (up to 2GB) require Turnstile verification
    if (fileSize > 250 * 1024 * 1024) {
      if (fileSize > 2 * 1024 * 1024 * 1024) {
        return jsonError(`File size exceeds the 2 GB verified upload limit.`, 413);
      }
      isLargeFile = true;

      // Only verify Turnstile here if not already verified in the email block above
      if (!modes.includes('email')) {
        if (!turnstileToken && env.ENVIRONMENT !== 'development') {
          return jsonError('Turnstile verification is required for files larger than 250 MB.', 401, requestId);
        }
        if (turnstileToken) {
          const isHuman = await verifyTurnstileToken(turnstileToken, env.TURNSTILE_SECRET_KEY, env.ENVIRONMENT === 'development', env.ENVIRONMENT === 'development');
          if (!isHuman) {
            return jsonError('Turnstile verification failed for large file upload. Please complete the captcha.', 401, requestId);
          }
        }
      }

      // Large file anti-abuse: 10 per IP per day
      const allowedLargeDay = await checkAndIncrementDailyRateLimit(env.DB, ipHash, 'large_upload_day', 10);
      if (!allowedLargeDay) return jsonError('Large file uploads are limited to 10 per day per IP.', 429);
    }
  }

  // ── Text-specific validations ──
  if (uploadType === 'text') {
    if (!encryptedText) return jsonError('Text upload requires encryptedText field.', 400);
    const textLength = new TextEncoder().encode(encryptedText).length;
    if (textLength > 100 * 1024) { // 100 KB limit
      return jsonError('Text uploads are limited to a maximum of 100 KB.', 413);
    }
  }

  // ── Generate IDs and tokens ──
  const file_id      = generateUUID();
  // pin is generated above
  const deleteToken  = generateDeleteToken();
  const confirmToken = generateUUID();
  const hashedConfirmToken = await hashOtp(confirmToken, file_id, env.OTP_SECRET);
  // Start with a generous window during upload; actual expiry countdown is finalized on /api/confirm-upload
  const expires_at   = calculateExpiry(safeExpirySeconds);

  // ── OTP for email mode ──
  let otp_hash = null;
  let rawOtp   = null;
  let recipient_email_hash = null;
  if (modes.includes('email')) {
    rawOtp   = generateOtp(safeOtpLength, safeOtpType);
    otp_hash = await hashOtp(rawOtp, pin, env.OTP_SECRET);
    
    // Hash emails together (e.g. joined by comma) to store for lookup without saving plaintext
    const normalizedEmails = recipientEmails.map(e => e.trim().toLowerCase()).sort().join(',');
    const { hashEmail } = await import('./crypto-utils.js');
    recipient_email_hash = await hashEmail(normalizedEmails);
  }

  const isQrOnly = modes.includes('qr') && !modes.includes('email');
  const safeOneDownloadPerDevice = (isQrOnly && oneDownloadPerDevice) ? 1 : 0;

  // ── Handle TEXT upload ──
  if (uploadType === 'text') {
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
      confirm_token: hashedConfirmToken, recipient_email_hash,
      one_download_per_device: safeOneDownloadPerDevice,
    });

    await incrementUploadStats(env.DB, new TextEncoder().encode(encryptedText).length, false);

    return jsonOk({
      uploadType: 'text',
      file_id,
      pin,
      deleteToken,
      confirmToken,
      expires_at,
      needsConfirm: modes.includes('email'),
    });
  }

  // ── Handle FILE upload ──
  const node = await getActiveUploadNode(env.DB, fileSize);
  if (!node) {
    return jsonError('All storage nodes are currently full or daily storage/bandwidth quotas have been exceeded. Please try again tomorrow.', 507);
  }

  const fileKey = generateFileKey(filename);

  await saveFile(env.DB, {
    file_id, pin, delete_token: deleteToken,
    node_id: node.node_id, file_key: fileKey,
    upload_type: 'file', text_content: null,
    original_filename: filename || 'file',
    file_size: fileSize,
    content_type: contentType || 'application/octet-stream',
    iv, salt, expires_at, max_downloads: safeMaxDownloads,
    view_option: viewOption, block_screenshots: blockScreenshots, watermark,
    delivery_mode: deliveryMode, recipient_emails: recipientEmails,
    otp_hash, otp_length: safeOtpLength, otp_type: safeOtpType,
    confirm_token: hashedConfirmToken, recipient_email_hash,
    one_download_per_device: safeOneDownloadPerDevice,
  });

  // Give large uploads up to 2 hours to finish uploading to R2 regardless of how short the post-upload expiry is
  const uploadUrlValidSeconds = Math.max(7200, safeExpirySeconds);
  const presignedUploadUrl = await getPresignedUploadUrl(node, fileKey, contentType, fileSize, uploadUrlValidSeconds);

  return jsonOk({
    uploadType: 'file',
    presignedUploadUrl,   // Browser uploads encrypted bytes directly to this URL
    file_id,
    pin,
    node_id: node.node_id,
    deleteToken,
    confirmToken,
    expires_at,
  });
}

// ============================================================
// POST /api/confirm-upload
//
// Called AFTER the browser has uploaded the encrypted file to R2.
// - Updates storage usage counter
// - Sends email with OTP if delivery mode is 'email'
// ============================================================
async function handleConfirmUpload(request, env, ctx, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

  const { file_id, node_id, shareUrl, confirmToken } = body;

  if (!file_id) return jsonError('Missing required field: file_id', 400);
  if (!confirmToken) return jsonError('Missing required field: confirmToken', 401);
  if (!UUID_REGEX.test(file_id)) return jsonError('Invalid file_id format.', 400);

  // Look up the file to get its TRUSTED file_size and tokens from DB
  const file = await env.DB
    .prepare(`SELECT upload_type, delivery_mode, recipient_emails, otp_hash, otp_length, otp_type, pin, expires_at, created_at, original_filename, file_size, node_id, file_key, confirm_token, confirmed_at FROM files WHERE file_id = ?`)
    .bind(file_id)
    .first();

  if (!file) return jsonError('File record not found.', 404);

  // 1. Authenticate confirmation request using confirm_token
  const expectedHash = await hashOtp(confirmToken, file_id, env.OTP_SECRET);
  if (!await timingSafeEqual(expectedHash, file.confirm_token)) {
    return jsonError('Invalid upload confirmation token.', 401, requestId);
  }

  // 2. Idempotency Check: if already confirmed, skip storage accounting/emails and return success
  if (file.confirmed_at) {
    return jsonOk({ success: true, message: 'Upload already confirmed.' });
  }

  // 3. Verify actual uploaded file size in Cloudflare R2 before confirming (only for R2 files)
  if (file.upload_type === 'file' && file.node_id && file.file_key) {
    try {
      const node = await env.DB.prepare(`SELECT * FROM storage_nodes WHERE node_id = ?`).bind(file.node_id).first();
      if (!node) {
        return jsonError('Storage node credentials not found.', 500);
      }
      const r2Meta = await getR2ObjectMetadata(node, file.file_key);
      if (r2Meta.contentLength !== file.file_size) {
        // Size mismatch! Delete the mismatch physically, free reserved node space, and mark deleted in DB
        if (ctx) {
          ctx.waitUntil(deleteFromR2(file, env));
        } else {
          await deleteFromR2(file, env);
        }
        await decrementNodeUsage(env.DB, file.node_id, file.file_size, file_id);
        await env.DB.prepare(`UPDATE files SET is_deleted = 1 WHERE file_id = ?`).bind(file_id).run();
        return jsonError('Uploaded file size mismatch. Upload rejected.', 400);
      }
    } catch (e) {
      console.error('Error verifying R2 object size:', e);
      return jsonError('Could not verify uploaded file in storage. Please try again.', 500);
    }
  }

  // Update node storage usage using TRUSTED DB file_size
  if (file.node_id && file.file_size) {
    await updateNodeUsage(env.DB, file.node_id, file.file_size);
  }

  await incrementUploadStats(env.DB, file.file_size || 0, file.file_size > 250 * 1024 * 1024);

  // Refresh expires_at so the expiry timer starts from when the upload actually finished confirming
  let updatedExpiresAt = file.expires_at;
  if (file.created_at && file.expires_at) {
    const intendedDurationMs = new Date(file.expires_at).getTime() - new Date(file.created_at).getTime();
    if (intendedDurationMs > 0) {
      updatedExpiresAt = new Date(Date.now() + intendedDurationMs).toISOString();
    }
  }

  // Mark as confirmed and record timestamp
  await env.DB
    .prepare(`UPDATE files SET confirmed_at = datetime('now'), status = 'active', expires_at = ? WHERE file_id = ?`)
    .bind(updatedExpiresAt, file_id)
    .run();

  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (allowedModes.includes('email') && shareUrl) {
    const emails = JSON.parse(file.recipient_emails || '[]');

    await incrementEmailStats(env.DB, emails.length);

    // Generate OTP server-side (never receive from frontend)
    const otpLength = file.otp_length || 6;
    const otpType = file.otp_type || 'numeric';
    const rawOtp = generateOtp(otpLength, otpType);
    const otpHash = await hashOtp(rawOtp, file.pin, env.OTP_SECRET);

    // Update the OTP hash in the database
    await env.DB
      .prepare(`UPDATE files SET otp_hash = ? WHERE file_id = ?`)
      .bind(otpHash, file_id)
      .run();

    const emailPromises = emails.map(async (email) => {
      const bypassToken = await hashOtp('BYPASS', file_id + email.toLowerCase(), env.OTP_SECRET);
      let personalizedUrl = shareUrl;
      const hashIndex = shareUrl.indexOf('#');
      if (hashIndex !== -1) {
        const urlPart = shareUrl.substring(0, hashIndex);
        const hashPart = shareUrl.substring(hashIndex);
        personalizedUrl = `${urlPart}&email=${encodeURIComponent(email)}&token=${encodeURIComponent(bypassToken)}${hashPart}`;
      } else {
        personalizedUrl = `${shareUrl}&email=${encodeURIComponent(email)}&token=${encodeURIComponent(bypassToken)}`;
      }

      return sendOtpEmail({
        to: email,
        otp: rawOtp,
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
async function handleResolvePin(pin, request, env, ctx, ip, logPrefix, requestId) {
  if (!pin || !PIN_REGEX.test(pin)) {
    return jsonError('Invalid PIN format.', 400, requestId);
  }

  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);

  // Global limit: max 5000 PIN lookups per hour across all IPs
  const globalAllowed = await checkGlobalRateLimit(env.DB, 'resolve_pin_global', 5000);
  if (!globalAllowed) return jsonError('Server is under high load. Please try again later.', 503, requestId);

  // Check if banned due to too many wrong PIN attempts (8 failed attempts = 1 hour ban)
  const isBanned = await checkWrongPinBanned(env.DB, ipHash);
  if (isBanned) {
    return jsonError('Too many wrong PIN attempts. You are temporarily banned for 1 hour.', 403, requestId);
  }

  const wrongPinCount = await getWrongPinCount(env.DB, ipHash);
  if (wrongPinCount >= 3) {
    const url = new URL(request.url);
    const turnstileToken = url.searchParams.get('t') || request.headers.get('X-Turnstile-Token');
    if (!turnstileToken && env.ENVIRONMENT !== 'development') {
      return jsonError('Too many wrong PINs. Complete captcha to continue.', 428, requestId);
    }
    if (turnstileToken) {
      const isHuman = await verifyTurnstileToken(turnstileToken, env.TURNSTILE_SECRET_KEY, env.ENVIRONMENT === 'development', env.ENVIRONMENT === 'development');
      if (!isHuman) return jsonError('Captcha verification failed.', 403, requestId);
    }
  }

  const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'resolve_pin', 100);
  if (!allowed) {
    return jsonError('Too many attempts. Please try again later.', 429, requestId);
  }

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (memoryExpiredPins.has(pin)) {
    return jsonError('This file has expired and is no longer available.', 404, requestId);
  }

  const result = await getFileByPinNoIncrement(env.DB, pin);
  if (result.error) {
    // Record wrong PIN attempt
    await recordWrongPinAttempt(env.DB, ipHash);

    // If the file is expired or deleted, cache it in memory + trigger background R2 cleanup
    if (result.error.includes('expired') || result.error.includes('limit') || result.error.includes('not found')) {
      memoryExpiredPins.add(pin);
      // Opportunistic cleanup: delete from R2 in background without blocking response
      if (ctx) ctx.waitUntil(cleanupSingleExpiredFile(env, pin));
    }
    return jsonError(result.error, 404, requestId);
  }

  const { file } = result;

  // ── Block PIN-mode resolution for Email-only delivery files ──────────────────────
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('pin') && !allowedModes.includes('qr')) {
    return jsonError('This file was sent via Email and requires OTP verification. Please use the Email tab.', 403, requestId);
  }

  // ── Per-Device Download Check (QR mode - read-only on resolve) ──────────────────
  if (file.one_download_per_device === 1) {
    const url = new URL(request.url);
    const userAgent = request.headers.get('User-Agent') || '';
    const deviceId = request.headers.get('X-Device-Id') || url.searchParams.get('device_id') || `${ipHash}_${userAgent.slice(0, 32)}`;
    const { checkDeviceDownloadAllowed } = await import('./db.js');
    const devCheck = await checkDeviceDownloadAllowed(env.DB, file.file_id, deviceId);
    if (!devCheck.allowed) {
      return jsonError('This file has already been downloaded on this device.', 403, requestId);
    }
  }

  return buildDownloadResponse(file, env);
}

// ============================================================
// POST /api/consume-download & POST /api/record-download
//
// Increments download_count on each file/zip download action.
// When max_downloads is reached, triggers immediate physical R2 deletion.
// ============================================================
async function handleConsumeDownload(request, env, ctx, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

  const { pin, file_id, count = 1, device_id: bodyDeviceId } = body;
  const lookup = pin || file_id;
  if (!lookup) return jsonError('Missing required field: pin or file_id', 400, requestId);

  const safeCount = Math.max(1, Math.min(20, parseInt(count, 10) || 1));
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'consume_download', 300);
  if (!allowed) return jsonError('Too many download requests.', 429, requestId);

  const userAgent = request.headers.get('User-Agent') || '';
  const deviceId = request.headers.get('X-Device-Id') || bodyDeviceId || `${ipHash}_${userAgent.slice(0, 32)}`;

  // If file is 1-download-per-device, verify and record download for this device
  const fileCheck = await env.DB.prepare(`SELECT file_id, one_download_per_device FROM files WHERE pin = ? OR file_id = ?`).bind(String(lookup), String(lookup)).first();
  if (fileCheck && fileCheck.one_download_per_device === 1) {
    const { checkDeviceDownloadAllowed, recordDeviceDownload } = await import('./db.js');
    const devCheck = await checkDeviceDownloadAllowed(env.DB, fileCheck.file_id, deviceId);
    if (!devCheck.allowed) {
      return jsonError('This file has already been downloaded on this device.', 403, requestId);
    }
    await recordDeviceDownload(env.DB, fileCheck.file_id, deviceId);
  }

  const updated = await env.DB
    .prepare(`
      UPDATE files
      SET download_count = download_count + ?,
          is_deleted = CASE WHEN download_count + ? >= max_downloads THEN 1 ELSE is_deleted END
      WHERE (pin = ? OR file_id = ?)
        AND is_deleted = 0
        AND expires_at >= datetime('now')
      RETURNING file_id, pin, node_id, file_key, upload_type, download_count, max_downloads, is_deleted
    `)
    .bind(safeCount, safeCount, String(lookup), String(lookup))
    .first();

  if (!updated) {
    const existing = await env.DB.prepare(`SELECT download_count, max_downloads, is_deleted, expires_at FROM files WHERE pin = ? OR file_id = ?`).bind(String(lookup), String(lookup)).first();
    if (!existing || existing.is_deleted === 1 || (existing.download_count >= existing.max_downloads)) {
      memoryExpiredPins.add(String(lookup));
      return jsonError('This file has reached its maximum download limit.', 410, requestId);
    }
    return jsonError('File not found.', 404, requestId);
  }

  const limitReached = updated.download_count >= updated.max_downloads;
  if (limitReached) {
    if (updated.pin) memoryExpiredPins.add(String(updated.pin));
    if (updated.file_id) memoryExpiredPins.add(String(updated.file_id));
    if (ctx) {
      ctx.waitUntil(deleteFromR2AndMarkDeleted(updated, env));
    }
  }

  return jsonOk({
    success: true,
    downloadCount: updated.download_count,
    maxDownloads: updated.max_downloads,
    downloadsRemaining: Math.max(0, updated.max_downloads - updated.download_count),
    limitReached,
  });
}

// ============================================================
// POST /api/validate-otp
//
// Used for EMAIL delivery mode.
// Validates email + OTP, then returns the download URL.
// ============================================================
async function handleValidateOtp(request, env, ctx, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

  const { pin, file_id, email, otp, token, bypassToken, turnstileToken } = body;
  const actualBypassToken = bypassToken || (token && !token.startsWith('0.') && !token.includes('.') && token.length === 64 ? token : null);
  const lookupValue = pin || file_id;
  if (!email || (!otp && !actualBypassToken)) return jsonError('Missing required fields: email and OTP code', 400, requestId);
  if (lookupValue && !LOOKUP_REGEX.test(lookupValue)) return jsonError('Invalid PIN or file ID format.', 400, requestId);

  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  
  // Global limit: max 5000 validate_otp per hour across all IPs
  const globalAllowed = await checkGlobalRateLimit(env.DB, 'validate_otp_global', 5000);
  if (!globalAllowed) return jsonError('Server is under high load. Please try again later.', 503, requestId);

  const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'validate_otp', 10);
  if (!allowed) return jsonError('Too many validation attempts. Please wait before trying again.', 429, requestId);

  const normalizedEmail = email.trim().toLowerCase();
  const trackingKey = lookupValue || normalizedEmail;

  // OTP brute force check: 5 attempts per 15 minutes per trackingKey per IP (D1-backed)
  const canAttempt = await checkOtpAttempts(env.DB, trackingKey, ipHash);
  if (!canAttempt) return jsonError('Too many incorrect OTP attempts. Please wait 15 minutes.', 429, requestId);

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (lookupValue && memoryExpiredPins.has(lookupValue)) {
    return jsonError('This file has expired and is no longer available.', 404, requestId);
  }

  let file;
  if (lookupValue) {
    // Get file record (without incrementing download count yet)
    const result = await getFileByPinNoIncrement(env.DB, lookupValue);
    if (result.error) {
      if (result.error.includes('expired') || result.error.includes('limit') || result.error.includes('not found')) {
        memoryExpiredPins.add(lookupValue);
      }
      return jsonError(result.error, 404, requestId);
    }
    file = result.file;
  } else {
    // Lookup by email and OTP!
    const { hashEmail } = await import('./crypto-utils.js');
    const recipient_email_hash = await hashEmail(normalizedEmail);
    const queryResult = await env.DB.prepare(`
      SELECT f.*,
             sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
      FROM files f
      LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
      WHERE f.is_deleted = 0 
        AND f.expires_at >= datetime('now')
        AND (f.recipient_email_hash = ? OR f.recipient_emails LIKE ? OR f.recipient_emails LIKE ?)
      ORDER BY f.created_at DESC
      LIMIT 20
    `)
    .bind(recipient_email_hash, `%"${normalizedEmail}"%`, `%${normalizedEmail}%`)
    .all();

    if (!queryResult.results || queryResult.results.length === 0) {
      await incrementOtpAttempts(env.DB, trackingKey, ipHash);
      return jsonError('No active files found for this email address.', 404, requestId);
    }

    const cleanOtp = otp ? String(otp).trim() : '';
    const digitsOnlyOtp = cleanOtp.replace(/\D/g, '');

    // Find the file that matches the OTP
    for (const candidate of queryResult.results) {
      const expectedHash = await hashOtp(cleanOtp, candidate.pin, env.OTP_SECRET);
      const expectedDigitsHash = digitsOnlyOtp ? await hashOtp(digitsOnlyOtp, candidate.pin, env.OTP_SECRET) : null;
      if (expectedHash === candidate.otp_hash || (expectedDigitsHash && expectedDigitsHash === candidate.otp_hash)) {
        file = candidate;
        break;
      }
    }

    if (!file) {
      await incrementOtpAttempts(env.DB, trackingKey, ipHash);
      return jsonError('Incorrect OTP. Please check your inbox or click "Resend OTP".', 401, requestId);
    }
  }

  const canonicalPin = file.pin;
  const lookupToUse = lookupValue || file.file_id;

  // Check OTP expiry (30 mins)
  const otpIssuedTime = file.otp_issued_at || file.created_at;
  const otpAge = Date.now() - new Date(otpIssuedTime).getTime();
  if (otpAge > 30 * 60 * 1000) {
    return jsonError('Your OTP has expired (30 minute validity). Please click "Resend OTP" to receive a new code.', 401, requestId);
  }

  // Validate delivery mode
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('email')) {
    return jsonError('This file uses PIN mode, not email OTP.', 400, requestId);
  }

  // Validate that email is in the recipient list
  const recipientEmails = JSON.parse(file.recipient_emails || '[]');
  if (!recipientEmails.map(e => e.toLowerCase()).includes(normalizedEmail)) {
    await incrementOtpAttempts(env.DB, trackingKey, ipHash);
    return jsonError('This email is not authorized for this package.', 403, requestId);
  }

  // Validate OTP (or secure token bypass)
  let isBypassed = false;
  if (actualBypassToken) {
    const expectedBypassToken = await hashOtp('BYPASS', file.file_id + normalizedEmail, env.OTP_SECRET);
    if (await timingSafeEqual(actualBypassToken, expectedBypassToken)) {
      isBypassed = true;
    } else if (!otp) {
      await incrementOtpAttempts(env.DB, trackingKey, ipHash);
      return jsonError('Invalid or expired direct link. Please enter your email and OTP code.', 403, requestId);
    }
  }

  if (!isBypassed) {
    const cleanOtp = otp ? String(otp).trim() : '';
    const digitsOnlyOtp = cleanOtp.replace(/\D/g, '');
    if (!cleanOtp) return jsonError('Missing OTP code.', 400, requestId);
    
    const expectedHash = await hashOtp(cleanOtp, canonicalPin, env.OTP_SECRET);
    const expectedDigitsHash = digitsOnlyOtp ? await hashOtp(digitsOnlyOtp, canonicalPin, env.OTP_SECRET) : null;
    
    const match1 = await timingSafeEqual(expectedHash, file.otp_hash);
    const match2 = expectedDigitsHash ? await timingSafeEqual(expectedDigitsHash, file.otp_hash) : false;

    if (!match1 && !match2) {
      await incrementOtpAttempts(env.DB, trackingKey, ipHash);
      return jsonError('Incorrect OTP. Please check your inbox or click "Resend OTP".', 401, requestId);
    }
  }

  // OTP is correct or bypassed! Clear brute-force attempts
  await clearOtpAttempts(env.DB, trackingKey, ipHash);

  // Return download URL and metadata without incrementing yet.
  // Download count will be consumed when the user clicks the Download or View button.
  return buildDownloadResponse(file, env);
}

// ============================================================
// POST /api/resend-otp
//
// Regenerates and resends the OTP email.
// Has rate limiting and resend count limits.
// ============================================================
async function handleResendOtp(request, env, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

  const { pin, file_id, email, shareUrl, turnstileToken } = body;
  const lookupValue = pin || file_id;
  if (!email) return jsonError('Missing required field: email', 400, requestId);
  if (lookupValue && !LOOKUP_REGEX.test(lookupValue)) return jsonError('Invalid PIN or file ID format.', 400, requestId);

  const dailyStats = await getDailyStats(env.DB);
  if (dailyStats.global_emails_sent >= 240) {
    return jsonError('Daily email delivery limit reached for this server. Please use the existing OTP or PIN/QR mode.', 429, requestId);
  }

  if (!turnstileToken && env.ENVIRONMENT !== 'development') {
    return jsonError('Turnstile verification is required before resending OTP emails.', 401, requestId);
  }
  if (turnstileToken) {
    const isHuman = await verifyTurnstileToken(turnstileToken, env.TURNSTILE_SECRET_KEY, env.ENVIRONMENT === 'development', env.ENVIRONMENT === 'development');
    if (!isHuman) {
      return jsonError('Turnstile verification failed. Please try again.', 401, requestId);
    }
  }

  // Rate limit: 5 resend attempts per IP per hour (D1-backed)
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'resend_otp', 5);
  if (!allowed) return jsonError('Too many resend attempts. Please wait before trying again.', 429, requestId);
  const allowedDay = await checkAndIncrementDailyRateLimit(env.DB, ipHash, 'resend_otp_day', 2);
  if (!allowedDay) return jsonError('OTP resend is limited to 2 requests per day per IP.', 429, requestId);

  // Get the file record
  let file;
  const normalizedEmail = email.trim().toLowerCase();

  if (lookupValue) {
    file = await env.DB
      .prepare(`SELECT pin, file_id, delivery_mode, recipient_emails, expires_at, original_filename, otp_length, otp_type FROM files WHERE (pin = ? OR file_id = ?) AND is_deleted = 0`)
      .bind(lookupValue, lookupValue)
      .first();
  } else {
    // Fetch latest active file sent to this email address!
    const { hashEmail } = await import('./crypto-utils.js');
    const recipient_email_hash = await hashEmail(normalizedEmail);
    file = await env.DB
      .prepare(`
        SELECT pin, file_id, delivery_mode, recipient_emails, expires_at, original_filename, otp_length, otp_type 
        FROM files 
        WHERE is_deleted = 0 
          AND expires_at >= datetime('now')
          AND recipient_email_hash = ?
        ORDER BY created_at DESC
        LIMIT 1
      `)
      .bind(recipient_email_hash)
      .first();
  }

  if (!file) return jsonError('File not found or has expired.', 404, requestId);

  const trackingKey = lookupValue || file.file_id;

  // ── DDoS Protection: Check in-memory blocklist first (0 D1 Reads!) ──────────
  if (memoryExpiredPins.has(trackingKey)) {
    return jsonError('This file has expired and is no longer available.', 404, requestId);
  }

  // Check resend limits and cooldown
  const resendCheck = await checkOtpResendAllowed(env.DB, trackingKey);
  if (!resendCheck.allowed) return jsonError(resendCheck.reason, 429, requestId);
  const allowedModes = parseDeliveryModes(file.delivery_mode);
  if (!allowedModes.includes('email')) return jsonError('This file does not use email delivery.', 400, requestId);

  const recipientEmails = JSON.parse(file.recipient_emails || '[]');
  if (!recipientEmails.map(e => e.toLowerCase()).includes(normalizedEmail)) {
    return jsonError('This email is not a recipient of this file.', 403, requestId);
  }

  // Generate a NEW OTP
  const newOtp   = generateOtp(file.otp_length || 6, file.otp_type || 'numeric');
  const newHash  = await hashOtp(newOtp, file.pin, env.OTP_SECRET);

  // Update the OTP hash in the DB
  await env.DB
    .prepare(`UPDATE files SET otp_hash = ?, otp_resend_count = otp_resend_count + 1, last_resend_at = datetime('now'), otp_issued_at = datetime('now') WHERE file_id = ?`)
    .bind(newHash, file.file_id)
    .run();

  const requestOrigin = new URL(request.url).origin;
  const correctShareUrl = `${requestOrigin}/receive?id=${file.file_id}&mode=email#key=${file.pin}`;

  // Send the new OTP email
  const emailResult = await sendOtpEmail({
    to: normalizedEmail,
    otp: newOtp,
    pin: file.pin,
    shareUrl: correctShareUrl,
    filename: file.original_filename,
    expiresAt: file.expires_at,
    env,
  });

  if (!emailResult.success) return jsonError('Failed to send email. Please try again.', 503, requestId);

  await incrementEmailStats(env.DB, 1);

  return jsonOk({ success: true, message: 'New OTP sent to your email.' });
}

// ============================================================
// POST /api/delete-upload
//
// Deletes a file using the secret deleteToken returned at upload time.
// Frees storage on the node and removes the R2 object.
// ============================================================
async function handleDeleteUpload(request, env, ip, logPrefix, requestId) {
  let body;
  try { body = await request.json(); }
  catch { return jsonError('Request body must be valid JSON', 400, requestId); }

  const { deleteToken } = body;
  if (!deleteToken) return jsonError('Missing required field: deleteToken', 400, requestId);

  // Rate limiting for delete endpoint
  const ipHash = await hashIp(ip, env.RATE_LIMIT_SALT);
  const allowed = await checkAndIncrementRateLimit(env.DB, ipHash, 'delete_upload', 20);
  if (!allowed) return jsonError('Too many delete attempts from your IP.', 429, requestId);

  const file = await getFileByDeleteToken(env.DB, deleteToken);
  if (!file) return jsonError('Invalid token or file already deleted.', 404, requestId);

  // Mark as deleted in D1
  await markFileDeleted(env.DB, file.file_id);

  // Free storage on the node (if it's a file upload)
  if (file.node_id && file.file_size) {
    await decrementNodeUsage(env.DB, file.node_id, file.file_size, file.file_id);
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
      maxDownloads: file.max_downloads,
      downloadCount: file.download_count,
      downloadsRemaining: Math.max(0, file.max_downloads - file.download_count),
      viewOption: file.view_option,
      blockScreenshots: !!file.block_screenshots,
      watermark: !!file.watermark,
      decryptionKey: file.pin,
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
    3600  // URL valid for 1 hour so large files up to 2GB can finish downloading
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
    maxDownloads: file.max_downloads,
    downloadCount: file.download_count,
    downloadsRemaining: Math.max(0, file.max_downloads - file.download_count),
    viewOption: file.view_option,         // 'download' or 'open' — frontend handles DRM
    blockScreenshots: !!file.block_screenshots,
    watermark: !!file.watermark,
    decryptionKey: file.pin,
  });
}

// ============================================================
// CLEANUP: Daily cron trigger — cleans up expired files
// ============================================================
// CLEANUP HELPERS
// ============================================================

/**
 * Full cleanup for a single file: delete from R2 + mark deleted in DB + decrement node usage.
 * Safe to call with ctx.waitUntil() — no setTimeout, no blocking.
 */
async function deleteFromR2AndMarkDeleted(file, env) {
  try {
    // Skip R2 delete for text uploads (no physical file stored)
    if (file.upload_type !== 'text' && file.file_key) {
      await deleteFromR2(file, env);
    }
    await markFileDeleted(env.DB, file.file_id);
    if (file.node_id && file.file_size) {
      await decrementNodeUsage(env.DB, file.node_id, file.file_size, file.file_id);
    }
    console.log(`[cleanup] File ${file.file_id} deleted from R2 + DB.`);
  } catch (err) {
    console.error(`[cleanup] Failed for file ${file.file_id}:`, err);
  }
}

/**
 * Opportunistic cleanup: called when an expired file is accessed by PIN.
 * Looks up the file (even if is_deleted=0 but expired) and cleans it up.
 */
async function cleanupSingleExpiredFile(env, pin) {
  try {
    const file = await env.DB.prepare(`
      SELECT f.file_id, f.file_key, f.file_size, f.node_id, f.upload_type,
             sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
      FROM files f
      LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
      WHERE f.pin = ? AND f.is_deleted = 0
    `).bind(pin).first();
    if (!file) return; // Already deleted or not found
    await deleteFromR2AndMarkDeleted(file, env);
  } catch (err) {
    console.error(`[opportunistic-cleanup] Failed for pin ${pin}:`, err);
  }
}

export async function cleanupExpiredFiles(env) {
  console.log('[cron] Running scheduled cleanup...');

  let hasMore = true;
  let iterations = 0;
  const MAX_ITERATIONS = 50; // Max 5000 files per cron run

  while (hasMore && iterations < MAX_ITERATIONS) {
    iterations++;
    const result = await env.DB
      .prepare(`
        SELECT f.file_id, f.node_id, f.file_key, f.file_size, f.upload_type,
               sn.account_id, sn.access_key_id, sn.secret_access_key, sn.bucket_name
        FROM files f
        LEFT JOIN storage_nodes sn ON f.node_id = sn.node_id
        WHERE (f.expires_at < datetime('now') OR f.download_count >= f.max_downloads)
          AND f.is_deleted = 0
        LIMIT 100
      `)
      .all();

    if (!result.results?.length) {
      hasMore = false;
      break;
    }

    console.log(`[cron] Found ${result.results.length} expired files to clean up.`);
    for (const file of result.results) {
      await deleteFromR2AndMarkDeleted(file, env);
    }
  }

  if (iterations >= MAX_ITERATIONS) {
    console.warn('[cron] Hit max iterations. Some files may need another cleanup pass.');
  }

  // Also clean up pending abandoned uploads (give large uploads 2 hours before treating as abandoned)
  const pending = await env.DB.prepare(`SELECT * FROM files WHERE status = 'pending' AND created_at < datetime('now', '-120 minutes')`).all();
  if (pending.results?.length) {
    console.log(`[cron] Found ${pending.results.length} abandoned uploads to clean up.`);
    for (const f of pending.results) {
      if (f.file_key && f.node_id) {
        try { await deleteFromR2(f, env); } catch {}
      }
      if (f.node_id && f.file_size) {
        await decrementNodeUsage(env.DB, f.node_id, f.file_size, f.file_id);
      }
      await env.DB.prepare(`DELETE FROM files WHERE file_id = ?`).bind(f.file_id).run();
    }
  }

  // Also clean up old rate limit and OTP attempt records
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 13);
  await env.DB.prepare(`DELETE FROM rate_limits WHERE hour_bucket < ?`).bind(cutoff).run();
  const otpCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  await env.DB.prepare(`DELETE FROM otp_attempts WHERE window_start < ?`).bind(otpCutoff).run();

  // Clean up admin audit log
  await env.DB.prepare(`DELETE FROM admin_audit_log WHERE created_at < datetime('now', '-30 days')`).run();

  console.log('[cron] Cleanup complete.');
}

// deleteFromR2WithDelay kept for backward compat — now just calls deleteFromR2AndMarkDeleted immediately
// (setTimeout doesn't work reliably in CF Workers production — requests end after response is sent)
function deleteFromR2WithDelay(file, env) {
  return deleteFromR2AndMarkDeleted(file, env);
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
  const origin = request.headers.get('Origin') || '';
  const allowed = env.FRONTEND_URL;
  const requestedHeaders = request.headers.get('Access-Control-Request-Headers');

  let finalAllowedOrigin = '*';
  if (allowed) {
    const allowedOrigins = allowed.split(',').map(o => o.trim());
    if (env.ENVIRONMENT === 'development' && (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))) {
      allowedOrigins.push(origin);
    }
    if (allowedOrigins.includes('*')) {
      finalAllowedOrigin = origin || '*';
    } else if (allowedOrigins.includes(origin)) {
      finalAllowedOrigin = origin;
    } else {
      finalAllowedOrigin = origin || allowedOrigins[0];
    }
  } else if (origin) {
    finalAllowedOrigin = origin;
  }

  return {
    'Access-Control-Allow-Origin': finalAllowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS, HEAD',
    'Access-Control-Allow-Headers': requestedHeaders || 'Content-Type, Authorization, X-Device-Id, X-Turnstile-Token, *',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Type, ETag',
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
// JSON helpers (with security headers)
// ============================================================
const SECURITY_HEADERS = {
  'Content-Type': 'application/json',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function jsonOk(data) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function jsonError(message, status = 400, requestId = '') {
  const payload = { error: message };
  if (requestId) payload.requestId = requestId;
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function handleGetLimits(request, env) {
  try {
    const stats = await getDailyStats(env.DB);
    const nodes = await env.DB.prepare(`SELECT node_id, bytes_used, bytes_limit, is_active FROM storage_nodes`).all();
    
    const responseData = {
      global: {
        uploadsToday: stats.global_uploads || 0,
        uploadsBytesToday: stats.global_upload_bytes || 0,
        emailsSentToday: stats.global_emails_sent || 0,
        largeUploadsToday: stats.large_uploads || 0,
      },
      nodes: (nodes.results || []).map(n => ({
        nodeId: n.node_id,
        bytesUsed: n.bytes_used,
        bytesLimit: n.bytes_limit,
        isActive: !!n.is_active,
      })),
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA'
    };

    return new Response(JSON.stringify(responseData), {
      status: 200,
      headers: {
        ...SECURITY_HEADERS,
        'Access-Control-Allow-Origin': '*', // Public access
        'Cache-Control': 'public, max-age=3600', // Cache on CDN for 1 hour
      }
    });
  } catch (err) {
    console.error('Failed to load limits:', err);
    return jsonError('Failed to load system limits.', 500);
  }
}
