/**
 * crypto-utils.js — Utility functions for PINs, UUIDs, OTPs, tokens
 * All use the built-in Web Crypto API (no npm packages needed)
 */

// Blocked file extensions — comprehensive list to prevent malware uploads
export const BLOCKED_EXTENSIONS = [
  // Executables & installers
  'exe', 'bat', 'sh', 'cmd', 'ps1', 'vbs', 'msi', 'jar',
  'dll', 'scr', 'pif', 'com', 'cpl', 'img', 'dmg', 'ipa',
  'bin', 'reg', 'hta', 'wsf', 'lnk', 'appx', 'msix',
  // Package formats
  'apk', 'deb', 'rpm', 'snap', 'flatpak', 'pkg',
  // Script / macro formats
  'vb', 'vbe', 'js', 'jse', 'wsh', 'msp', 'mst',
  'cpl', 'inf', 'scf', 'sct', 'cab',
  // Office macros
  'docm', 'xlsm', 'pptm', 'dotm', 'xltm',
];

// Max file size: 2 GB (matching Flask backend)
export const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Generates a cryptographically random 8-digit numeric PIN.
 * Uses rejection sampling to eliminate modulo bias.
 */
export function generatePin(digits = 8) {
  let result = '';
  while (result.length < digits) {
    const bytes = new Uint8Array(digits * 2);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 250 && result.length < digits) { // reject values >= 250 to eliminate bias
        const start = result.length === 0 ? 1 : 0; // first digit 1-9
        const val = (b % (result.length === 0 ? 9 : 10)) + start;
        result += val;
      }
    }
  }
  return result;
}

/**
 * Generates a random UUID v4 for file IDs.
 */
export function generateUUID() {
  return crypto.randomUUID();
}

/**
 * Generates a long random delete token (2x UUID, no dashes = 64 hex chars).
 * This is the secret the uploader uses to delete their file.
 */
export function generateDeleteToken() {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
}

/**
 * Generates a random file storage key (path inside the R2 bucket).
 * Format: "uuid/sanitized-filename.enc"
 */
export function generateFileKey(originalFilename) {
  const uuid = crypto.randomUUID();
  const safeName = originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  return `${uuid}/${safeName}.enc`;
}

/**
 * Generates a One-Time Password (OTP) for email delivery mode.
 * 
 * @param {number} length - Length of OTP (4–12)
 * @param {string} type - 'numeric' or 'alphanumeric'
 * @returns {string} - e.g. "847291" or "A7K3X9"
 */
export function generateOtp(length = 6, type = 'numeric') {
  // Alphanumeric: avoids ambiguous chars (0/O, 1/I/l)
  const chars = type === 'alphanumeric'
    ? 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    : '0123456789';

  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array).map(b => chars[b % chars.length]).join('');
}

/**
 * Hashes an OTP using HMAC-SHA256 with a server secret.
 * This means even if the DB is leaked, the raw OTP cannot be recovered.
 * 
 * Format hashed: "PIN:OTP_UPPERCASE"
 * 
 * @param {string} otp - The raw OTP
 * @param {string} pin - The file's PIN (adds uniqueness per file)
 * @param {string} secret - The OTP_SECRET from env
 * @returns {Promise<string>} - Hex string hash
 */
export async function hashOtp(otp, pin, secret) {
  if (!secret) {
    throw new Error('OTP_SECRET is not configured.');
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const data = encoder.encode(`${pin}:${otp.toUpperCase().trim()}`);
  const sig = await crypto.subtle.sign('HMAC', key, data);
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Calculates the expiry ISO datetime string from seconds offset.
 * If expirySeconds is 0, returns null (no expiry / persistent).
 * 
 * @param {number} expirySeconds 
 * @returns {string} - ISO datetime string
 */
export function calculateExpiry(expirySeconds) {
  if (!expirySeconds || expirySeconds <= 0) {
    // No expiry: set to 30 days from now (stricter security default)
    return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(Date.now() + expirySeconds * 1000).toISOString();
}

/**
 * Formats bytes into a human-readable string.
 */
export function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * Hashes an IP address for rate limiting (privacy-safe — original IP not stored).
 * 
 * @param {string} ip
 * @param {string} salt - RATE_LIMIT_SALT from env
 * @returns {Promise<string>} - Short hex string (first 32 chars of SHA-256)
 */
export async function hashIp(ip, salt) {
  if (!salt) {
    throw new Error('RATE_LIMIT_SALT is not configured.');
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(`${ip}:${salt}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32); // 32 chars is enough for uniqueness
}

/**
 * Hashes an email address to store in D1 for privacy-safe fast lookups.
 * @param {string} email
 * @returns {Promise<string>}
 */
export async function hashEmail(email) {
  const encoder = new TextEncoder();
  const data = encoder.encode(email.trim().toLowerCase());
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Validates a filename's extension against the blocked list.
 * Checks ALL parts of the filename to prevent double-extension bypasses
 * like "malware.exe.pdf" or "payload.ps1.txt".
 *
 * @param {string} filename
 * @returns {{ ok: boolean, extension?: string }}
 */
export function validateFileExtension(filename) {
  const parts = filename.split('.');
  // Check every extension segment (skip the first part which is the name)
  for (let i = 1; i < parts.length; i++) {
    const ext = parts[i].toLowerCase();
    if (BLOCKED_EXTENSIONS.includes(ext)) {
      return { ok: false, extension: ext };
    }
  }
  return { ok: true };
}

/**
 * Gets the current hour bucket string for rate limiting.
 * Format: "2025-05-23T14" — resets every hour.
 */
export function getCurrentHourBucket() {
  return new Date().toISOString().slice(0, 13); // "YYYY-MM-DDTHH"
}

/**
 * Verifies the Cloudflare Turnstile token from the client.
 */
export async function verifyTurnstileToken(token, secretKey, isDevelopment = false, isLocalhost = false) {
  if (isDevelopment || isLocalhost) return true;
  if (!secretKey) return false;
  if (!token) return false;

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `secret=${encodeURIComponent(secretKey)}&response=${encodeURIComponent(token)}`,
    });
    const result = await response.json();
    return !!result.success;
  } catch (error) {
    console.error('Turnstile verification request error:', error);
    return false;
  }
}

/**
 * Compares two strings in constant time to prevent timing side-channel attacks.
 */
export async function timingSafeEqual(a, b) {
  const encoder = new TextEncoder();
  const aKey = await crypto.subtle.importKey('raw', encoder.encode(a), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bKey = await crypto.subtle.importKey('raw', encoder.encode(b), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const [aSig, bSig] = await Promise.all([
    crypto.subtle.sign('HMAC', aKey, encoder.encode('compare')),
    crypto.subtle.sign('HMAC', bKey, encoder.encode('compare')),
  ]);
  // Compare hashes of hashes
  const aHex = Array.from(new Uint8Array(aSig)).map(b => b.toString(16).padStart(2,'0')).join('');
  const bHex = Array.from(new Uint8Array(bSig)).map(b => b.toString(16).padStart(2,'0')).join('');
  return aHex === bHex;
}
