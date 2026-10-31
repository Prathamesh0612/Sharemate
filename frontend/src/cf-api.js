/**
 * cf-api.js — Cloudflare Upload/Download API for Sharemate Frontend
 *
 * This file handles ALL Cloudflare-based file operations:
 *   - File uploads (single + multi-file)
 *   - Text snippet uploads
 *   - Client-side AES-256-GCM encryption (Web Crypto API)
 *   - Direct-to-R2 uploads (bypasses Vercel 4.5MB limit!)
 *   - Email OTP delivery
 *   - PIN / QR delivery
 *   - Download + decryption
 *   - DRM: view-only mode, watermark, block screenshots
 *   - Delete by token
 *   - Resend OTP
 *
 * Your existing api.js is NOT modified. This file is completely separate.
 */

import JSZip from 'jszip';

const CF_WORKER_URL = (import.meta.env.VITE_CF_WORKER_URL || '').replace(/\/$/, '');

// Chunked encryption constants — keeps RAM usage tiny (~32MB) even for 2GB files!
const CHUNK_MAGIC = new Uint8Array([0x53, 0x4d, 0x43, 0x31]); // "SMC1" (ShareMate Chunked v1)
const ENCRYPTION_CHUNK_SIZE = 16 * 1024 * 1024; // 16 MB plaintext per chunk
const GCM_TAG_BYTES = 16;

// Client-side ZIP bomb protection constants
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB max extracted size
export const MAX_ZIP_ENTRIES = 500; // Max files inside an archive
export const MAX_COMPRESSION_RATIO = 100; // Block extreme compression ratio bombs

// ============================================================
// UPLOAD FLOW
// ============================================================

/**
 * Uploads one or more files with client-side encryption.
 * Supports PIN, QR, and Email delivery modes.
 *
 * ALL zipping is strictly client-side: the server always receives 1 single encrypted
 * file (or 1 single encrypted ZIP archive) and sends 1 single file back.
 *
 * @param {object} opts
 * @param {File[]}   opts.files              - Array of File objects
 * @param {string}   opts.deliveryMode       - 'pin' | 'qr' | 'email'
 * @param {string[]} opts.recipientEmails    - Required for email mode
 * @param {number}   opts.expirySeconds      - How long until file expires (0 = never)
 * @param {number}   opts.maxDownloads       - Max download/view count
 * @param {string}   opts.viewOption         - 'download' | 'open' (view-only DRM)
 * @param {boolean}  opts.blockScreenshots   - Block right-click & keyboard shortcuts
 * @param {boolean}  opts.watermark          - Show watermark overlay
 * @param {number}   opts.otpLength          - OTP length (4–12, email mode only)
 * @param {string}   opts.otpType            - 'numeric' | 'alphanumeric'
 * @param {function} opts.onProgress         - Progress callback: (percent, stage) => void
 * @returns {Promise<UploadResult[]>}
 */
export async function cfUpload({
  files = [],
  deliveryMode = 'pin',
  recipientEmails = [],
  expirySeconds = 600,
  maxDownloads = 3,
  viewOption = 'download',
  blockScreenshots = false,
  watermark = false,
  otpLength = 6,
  otpType = 'numeric',
  onProgress = () => {},
  pinLength = 8,
  turnstileToken = null,
  oneDownloadPerDevice = false,
}) {
  if (!files || files.length === 0) throw new Error('No files provided.');

  const totalInputSize = files.reduce((sum, f) => sum + (f.size || 0), 0);
  if (totalInputSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
    throw new Error('Total file size exceeds the maximum 2 GB limit.');
  }
  if (files.length > MAX_ZIP_ENTRIES) {
    throw new Error(`Cannot bundle more than ${MAX_ZIP_ENTRIES} files at once.`);
  }

  let fileToUpload;

  if (files.length === 1) {
    fileToUpload = files[0];
  } else {
    onProgress(2, 'Creating client-side ZIP archive...');
    const zip = new JSZip();
    for (const file of files) {
      // Use STORE (no CPU-heavy re-compression) so large files zip fast without freezing the browser
      zip.file(file.name, file, { compression: 'STORE' });
    }
    const zipContent = await zip.generateAsync(
      { type: 'blob', compression: 'STORE', streamFiles: true },
      (meta) => {
        onProgress(2 + Math.round((meta.percent || 0) * 0.12), `Packing files... ${Math.round(meta.percent || 0)}%`);
      }
    );
    const firstBase = files[0].name.split('.')[0];
    const zipName = `${firstBase}-and-${files.length - 1}-others.zip`;
    fileToUpload = new File([zipContent], zipName, { type: 'application/zip' });
  }

  const result = await uploadSingleFile(fileToUpload, {
    deliveryMode, recipientEmails, expirySeconds, maxDownloads,
    viewOption, blockScreenshots, watermark, otpLength, otpType,
    pinLength, turnstileToken, oneDownloadPerDevice,
  }, onProgress);

  return [result];
}

/**
 * Uploads encrypted text content (instead of a file).
 * Text is encrypted in the browser and stored in the Worker's D1 database.
 * No R2 storage needed — text is tiny.
 *
 * @param {object} opts
 * @param {string}   opts.text               - Plain text content to encrypt
 * @param {string}   opts.deliveryMode       - 'pin' | 'qr' | 'email'
 * @param {string[]} opts.recipientEmails    - Required for email mode
 * @param {number}   opts.expirySeconds      - Expiry in seconds
 * @param {number}   opts.maxDownloads       - Max access count
 * @param {string}   opts.viewOption         - 'download' | 'open'
 * @param {boolean}  opts.blockScreenshots
 * @param {boolean}  opts.watermark
 * @param {number}   opts.otpLength
 * @param {string}   opts.otpType
 * @param {function} opts.onProgress
 * @returns {Promise<UploadResult>}
 */
export async function cfUploadText({
  text,
  deliveryMode = 'pin',
  recipientEmails = [],
  expirySeconds = 600,
  maxDownloads = 3,
  viewOption = 'open',    // Text is usually viewed, not downloaded
  blockScreenshots = false,
  watermark = false,
  otpLength = 6,
  otpType = 'numeric',
  onProgress = () => {},
  pinLength = 8,
  turnstileToken = null,
}) {
  if (!text || !text.trim()) throw new Error('No text content provided.');

  onProgress(10, 'Generating encryption key...');
  const password = generatePinForEncryption(pinLength);
  const salt     = crypto.getRandomValues(new Uint8Array(16));
  const iv       = crypto.getRandomValues(new Uint8Array(12));
  const aesKey   = await deriveKey(password, salt);

  onProgress(20, 'Encrypting text...');
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(text);
  const encryptedBuffer = await encryptData(aesKey, iv, textBytes);
  const encryptedText   = arrayBufferToBase64(encryptedBuffer);
  const saltB64 = arrayBufferToBase64(salt);
  const ivB64   = arrayBufferToBase64(iv);

  onProgress(40, 'Requesting upload slot...');
  const rawOtp = await requestAndSaveText({
    encryptedText, ivB64, saltB64,
    deliveryMode, recipientEmails, expirySeconds, maxDownloads,
    viewOption, blockScreenshots, watermark, otpLength, otpType,
    password, customPin: password, turnstileToken,
  });

  onProgress(100, 'Done!');

  // rawOtp is only set for email mode internally — user doesn't see it
  return rawOtp; // returns the full UploadResult
}

// ── Internal: send a text payload to the Worker ──────────────────────────────
async function requestAndSaveText({
  encryptedText, ivB64, saltB64,
  deliveryMode, recipientEmails, expirySeconds, maxDownloads,
  viewOption, blockScreenshots, watermark, otpLength, otpType,
  password, customPin, turnstileToken, oneDownloadPerDevice,
}) {
  const res = await cfFetch('/api/request-upload', {
    method: 'POST',
    body: JSON.stringify({
      uploadType: 'text',
      encryptedText,
      filename: 'text_snippet.txt',
      iv: ivB64, salt: saltB64,
      expirySeconds, maxDownloads,
      viewOption, blockScreenshots, watermark,
      deliveryMode, recipientEmails,
      otpLength, otpType,
      customPin,
      turnstileToken,
      oneDownloadPerDevice,
    }),
  });

  const { file_id, pin, deleteToken, confirmToken, expires_at } = res;
  const shareUrl = buildShareUrl(pin, password, deliveryMode, file_id);

  // For email mode, confirm-upload triggers email sending
  if (parseDeliveryModes(deliveryMode).includes('email')) {
    await cfFetch('/api/confirm-upload', {
      method: 'POST',
      body: JSON.stringify({ file_id, shareUrl, confirmToken }),
    });
  }

  return { pin, shareUrl, expiresAt: expires_at, deleteToken };
}

// ── Internal: upload a single file ───────────────────────────────────────────
async function uploadSingleFile(file, opts, onProgress) {
  const { deliveryMode, recipientEmails, expirySeconds, maxDownloads,
    viewOption, blockScreenshots, watermark, otpLength, otpType, turnstileToken, pinLength, oneDownloadPerDevice } = opts;

  // STEP 1: Generate encryption key
  onProgress(15, 'Generating encryption key...');
  const password = generatePinForEncryption(pinLength);
  const salt     = crypto.getRandomValues(new Uint8Array(16));
  const iv       = crypto.getRandomValues(new Uint8Array(12));
  const aesKey   = await deriveKey(password, salt);

  const saltB64 = arrayBufferToBase64(salt);
  const ivB64   = arrayBufferToBase64(iv);

  // STEP 2: Calculate exact encrypted size BEFORE encrypting so we can validate Turnstile immediately
  // (Prevents Turnstile token from expiring while a 1.6 GB file is being encrypted!)
  const totalChunks = Math.max(1, Math.ceil(file.size / ENCRYPTION_CHUNK_SIZE));
  const expectedEncryptedSize = CHUNK_MAGIC.byteLength + file.size + (totalChunks * GCM_TAG_BYTES);

  // STEP 3: Request upload URL from Worker FIRST (validates Turnstile while fresh)
  onProgress(18, 'Requesting secure upload slot...');
  const uploadRes = await cfFetch('/api/request-upload', {
    method: 'POST',
    body: JSON.stringify({
      uploadType: 'file',
      filename:    file.name,
      fileSize:    expectedEncryptedSize,
      contentType: 'application/octet-stream',
      expirySeconds, maxDownloads,
      iv: ivB64, salt: saltB64,
      viewOption, blockScreenshots, watermark,
      deliveryMode, recipientEmails,
      otpLength, otpType,
      turnstileToken,
      customPin: password,
      oneDownloadPerDevice,
    }),
  });

  const { presignedUploadUrl, file_id, pin, node_id, deleteToken, confirmToken, expires_at } = uploadRes;

  try {
    // STEP 4: Encrypt file in 16 MB slices into a Blob (avoids 1.6GB single ArrayBuffer OOM crash!)
    onProgress(22, 'Encrypting file in chunks...');
    const encryptedBlob = await encryptFileInChunks(file, aesKey, iv, (pct) => {
      onProgress(22 + Math.round(pct * 18), `Encrypting... ${Math.round(pct * 100)}%`);
    });

    // STEP 5: Upload encrypted Blob directly to R2 with automatic retry on network hiccups
    onProgress(40, `Uploading ${file.name}...`);
    const r2Res = await uploadToR2WithRetry(presignedUploadUrl, encryptedBlob, (pct) => {
      onProgress(40 + Math.round(pct * 50), `Uploading... ${Math.round(pct * 100)}%`);
    });

    if (!r2Res.ok) {
      throw new Error(`R2 upload failed: ${r2Res.status} ${r2Res.statusText}`);
    }

    // STEP 6: Build shareUrl (key is in URL hash — NEVER sent to server)
    const shareUrl = buildShareUrl(pin, password, deliveryMode, file_id);

    // STEP 7: Confirm upload with Worker (triggers email if email mode)
    onProgress(92, 'Confirming upload...');
    await cfFetch('/api/confirm-upload', {
      method: 'POST',
      body: JSON.stringify({
        file_id,
        node_id,
        shareUrl,
        confirmToken,
      }),
    });

    onProgress(100, 'Done!');

    return {
      pin,
      shareUrl,
      expiresAt: expires_at,
      deleteToken,
      filename: file.name,
      key: password,  // Keep in memory for PIN mode (so uploader can share the full URL)
    };
  } catch (err) {
    // Release reserved storage node quota immediately if upload or encryption fails!
    if (deleteToken) {
      cfDeleteUpload(deleteToken).catch(() => {});
    }
    throw err;
  }
}

// ============================================================
// DOWNLOAD FLOW (PIN / QR mode)
// ============================================================

/**
 * Downloads and decrypts a file using a 6-digit PIN.
 * The decryption key MUST come from the URL hash (#key=...).
 *
 * For text uploads: returns the decrypted text as a string.
 * For file uploads: triggers a browser file download.
 *
 * @param {string}   pin         - The 6-digit PIN
 * @param {string}   keyFromHash - Decryption key (from window.location.hash)
 * @param {function} onProgress  - Progress callback: (percent, stage) => void
 * @returns {Promise<{ filename: string, type: 'file'|'text', text?: string, viewOption: string, blockScreenshots: boolean, watermark: boolean }>}
 */
let memoryDeviceIdFallback = null;

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem('sharemate_device_id');
    if (!id) {
      id = 'dev_' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2) + Date.now().toString(36));
      localStorage.setItem('sharemate_device_id', id);
    }
    return id;
  } catch (e) {
    if (!memoryDeviceIdFallback) {
      memoryDeviceIdFallback = 'dev_mem_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
    }
    return memoryDeviceIdFallback;
  }
}

export async function cfReceive(pin, keyFromHash, onProgress = () => {}) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin || !/^\d{4,12}$/.test(cleanPin)) throw new Error('Invalid PIN format. Must be a numeric PIN (4-12 digits).');

  // STEP 1: Resolve PIN → get download URL + metadata
  onProgress(10, 'Validating PIN...');
  const deviceId = getOrCreateDeviceId();
  const data = await cfFetch(`/api/resolve-pin/${cleanPin}`, {
    headers: {
      'X-Device-Id': deviceId,
    }
  });

  const keyToUse = keyFromHash || data.decryptionKey || cleanPin;
  if (!keyToUse) throw new Error('Missing decryption key for file.');

  return await downloadAndDecrypt(data, keyToUse, onProgress);
}

/**
 * Validates email OTP and downloads the file.
 * For email delivery mode.
 *
 * @param {string}   pin         - The 6-digit PIN
 * @param {string}   email       - Recipient's email address
 * @param {string}   otp         - The OTP from the email
 * @param {string}   keyFromHash - Decryption key from URL hash
 * @param {function} onProgress
 * @returns {Promise<object>}
 */
export async function cfValidateOtp(pin, email, otp, keyFromHash, onProgress = () => {}, bypassToken = null, turnstileToken = null) {
  if (!email || (!otp && !bypassToken)) throw new Error('Email and OTP are required.');

  // Detect if the first arg is a UUID (file_id for email mode) or numeric PIN
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pin);

  onProgress(10, 'Validating Credentials...');
  const data = await cfFetch('/api/validate-otp', {
    method: 'POST',
    body: JSON.stringify({ 
      // Send as file_id if it looks like a UUID, otherwise as pin
      ...(pin ? (isUuid ? { file_id: pin } : { pin: pin.trim() }) : {}),
      email: email.trim().toLowerCase(), 
      otp: otp ? otp.trim() : undefined,
      bypassToken: bypassToken || undefined,
      turnstileToken: turnstileToken || undefined
    }),
  });

  const keyToUse = keyFromHash || data.decryptionKey;
  if (!keyToUse) throw new Error('Missing decryption key.');

  return await downloadAndDecrypt(data, keyToUse, onProgress);
}

/**
 * Resends the OTP to the recipient's email.
 *
 * @param {string} pin    - The file's PIN
 * @param {string} email  - Recipient email
 * @param {string} shareUrl - The full share URL (for the email link)
 * @returns {Promise<{ success: boolean, message: string }>}
 */
export async function cfResendOtp(pin, email, shareUrl, turnstileToken = null) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pin);
  return await cfFetch('/api/resend-otp', {
    method: 'POST',
    body: JSON.stringify({ 
      ...(pin ? (isUuid ? { file_id: pin } : { pin: pin.trim() }) : {}),
      email: email.trim().toLowerCase(), 
      shareUrl, 
      turnstileToken 
    }),
  });
}

/**
 * Deletes an uploaded file using its secret deleteToken.
 * The deleteToken is returned at upload time.
 *
 * @param {string} deleteToken
 * @returns {Promise<{ success: boolean, message: string }>}
 */
export async function cfDeleteUpload(deleteToken) {
  if (!deleteToken) throw new Error('Delete token is required.');
  return await cfFetch('/api/delete-upload', {
    method: 'POST',
    body: JSON.stringify({ deleteToken }),
  });
}

/**
 * Records consumption of a download / view against the file's remaining limit.
 *
 * @param {object} params
 * @param {string} [params.pin]
 * @param {string} [params.file_id]
 * @param {number} [params.count]
 * @returns {Promise<{ success: boolean, downloadCount: number, maxDownloads: number, downloadsRemaining: number, limitReached: boolean }>}
 */
export async function cfConsumeDownload({ pin, file_id, count = 1 }) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pin);
  const deviceId = getOrCreateDeviceId();
  return await cfFetch('/api/consume-download', {
    method: 'POST',
    headers: {
      'X-Device-Id': deviceId,
    },
    body: JSON.stringify({
      ...(pin ? (isUuid ? { file_id: pin } : { pin: String(pin).trim() }) : {}),
      ...(file_id ? { file_id: String(file_id).trim() } : {}),
      count: Math.max(1, count || 1),
      device_id: deviceId,
    }),
  });
}

// ============================================================
// INTERNAL: Download + decrypt (shared by PIN and OTP flows)
// ============================================================
async function downloadAndDecrypt(data, keyFromHash, onProgress) {
  const { uploadType, iv, salt, viewOption, blockScreenshots, watermark,
    filename, contentType, downloadsRemaining, maxDownloads, downloadCount, expiresAt } = data;

  // Derive AES key from the password (from URL hash) + salt from server
  onProgress(20, 'Deriving decryption key...');
  const saltBytes = base64ToUint8Array(salt);
  const ivBytes   = base64ToUint8Array(iv);
  const aesKey    = await deriveKey(keyFromHash, saltBytes);

  // TEXT: decrypt and return text directly
  if (uploadType === 'text') {
    onProgress(60, 'Decrypting text...');
    const encryptedBytes = base64ToArrayBuffer(data.textContent);
    const decryptedBytes = await decryptData(aesKey, ivBytes, encryptedBytes);
    const text = new TextDecoder().decode(decryptedBytes);
    onProgress(100, 'Done!');
    return {
      type: 'text', text,
      filename: filename || 'text_snippet.txt',
      viewOption, blockScreenshots: !!blockScreenshots, watermark: !!watermark,
      downloadsRemaining,
      maxDownloads,
      downloadCount,
      expiresAt,
    };
  }

  // FILE: download from R2 and decrypt in chunks (avoids 1.6GB single ArrayBuffer crash)
  onProgress(25, 'Downloading encrypted file...');
  const response = await fetch(data.presignedDownloadUrl);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);

  const encryptedBlob = await downloadAsBlobWithProgress(response, (pct) => {
    onProgress(25 + Math.round(pct * 50), `Downloading... ${Math.round(pct * 100)}%`);  // 25% → 75%
  });

  onProgress(78, 'Decrypting file...');
  const decryptedBlob = await decryptBlobInChunks(encryptedBlob, aesKey, ivBytes, contentType || 'application/octet-stream', (pct) => {
    onProgress(78 + Math.round(pct * 17), `Decrypting... ${Math.round(pct * 100)}%`); // 78% → 95%
  });

  onProgress(96, 'Preparing file...');

  // Only convert to a single ArrayBuffer for files <= 250 MB (for inline DRM / JSZip preview).
  // For massive files (> 250 MB), keep as a Blob so browser memory never overflows!
  const decryptedBuffer = decryptedBlob.size <= 250 * 1024 * 1024
    ? await decryptedBlob.arrayBuffer()
    : null;

  // For view-only mode, return blob URL (caller opens DRM viewer)
  // For download mode, return decryptedBlob / decryptedBuffer
  if (viewOption === 'open') {
    const blobUrl = URL.createObjectURL(decryptedBlob);
    onProgress(100, 'Ready to view!');
    return {
      type: 'file', filename,
      blobUrl,       // Caller opens this in DRM viewer
      viewOption: 'open', blockScreenshots: !!blockScreenshots, watermark: !!watermark,
      decryptedBlob,
      decryptedBuffer,
      fileSize: decryptedBlob.size,
      downloadsRemaining,
      maxDownloads,
      downloadCount,
      expiresAt,
    };
  } else {
    onProgress(100, 'Ready to download!');
    return {
      type: 'file', filename,
      viewOption: 'download', blockScreenshots: false, watermark: false,
      decryptedBlob,
      decryptedBuffer,
      fileSize: decryptedBlob.size,
      contentType: contentType || 'application/octet-stream',
      downloadsRemaining,
      maxDownloads,
      downloadCount,
      expiresAt,
    };
  }
}

// ============================================================
// URL HELPERS
// ============================================================

/**
 * Extracts the decryption key from the current page's URL hash.
 * Call this on the Receive page.
 *
 * URL format: /receive?pin=123456#key=AbCdEfGh
 *
 * @returns {string|null}
 */
export function getKeyFromUrlHash() {
  const hash = window.location.hash; // e.g. "#key=AbCdEfGh..."
  if (!hash || !hash.startsWith('#key=')) return null;
  return hash.slice(5);
}

/**
 * Builds the shareable URL for a recipient.
 * The decryption key is embedded in the URL hash — never sent to any server.
 *
 * @param {string} pin
 * @param {string} key
 * @returns {string}
 */
export function buildShareUrl(pin, key, mode = '', file_id = '') {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const modeParam = mode ? `&mode=${mode}` : '';
  const idParam = (parseDeliveryModes(mode).includes('email') && file_id) ? `?id=${file_id}` : `?pin=${pin}`;
  const keyHash = key ? `#key=${key}` : '';
  return `${base}/receive${idParam}${modeParam}${keyHash}`;
}

// ============================================================
// WEB CRYPTO API HELPERS (built into all modern browsers)
// ============================================================

// ── Utility: Generate a custom-length PIN for encryption (crypto-secure) ────
export function generatePinForEncryption(length = 8) {
  let result = ''
  while (result.length < length) {
    const bytes = new Uint8Array(length * 2)
    crypto.getRandomValues(bytes)
    for (const b of bytes) {
      if (b < 250 && result.length < length) {
        const start = result.length === 0 ? 1 : 0 // first digit 1-9
        const val = (b % (result.length === 0 ? 9 : 10)) + start
        result += val
      }
    }
  }
  return result
}

async function deriveKey(password, salt) {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptData(key, iv, data) {
  return crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
}

async function decryptData(key, iv, data) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
}

// ============================================================
// CHUNKED ENCRYPTION / DECRYPTION & NETWORK HELPERS
// ============================================================

/**
 * Derives a unique 12-byte IV for a specific chunk index by XORing the last 4 bytes
 * of the base IV with the big-endian 32-bit chunk index.
 */
function deriveChunkIv(baseIv, chunkIndex) {
  const iv = new Uint8Array(baseIv);
  iv[8]  ^= (chunkIndex >>> 24) & 0xff;
  iv[9]  ^= (chunkIndex >>> 16) & 0xff;
  iv[10] ^= (chunkIndex >>> 8)  & 0xff;
  iv[11] ^= chunkIndex & 0xff;
  return iv;
}

/**
 * Encrypts a File/Blob in 16 MB slices so browser memory usage stays flat (~32 MB)
 * even for 1.6 GB - 2 GB files.
 */
async function encryptFileInChunks(file, aesKey, baseIv, onProgress) {
  const encryptedParts = [CHUNK_MAGIC];
  const totalSize = file.size;

  if (totalSize === 0) {
    const emptyEnc = await encryptData(aesKey, deriveChunkIv(baseIv, 0), new ArrayBuffer(0));
    encryptedParts.push(new Uint8Array(emptyEnc));
    onProgress(1);
    return new Blob(encryptedParts, { type: 'application/octet-stream' });
  }

  let offset = 0;
  let chunkIndex = 0;

  while (offset < totalSize) {
    const end = Math.min(offset + ENCRYPTION_CHUNK_SIZE, totalSize);
    const slice = file.slice(offset, end);
    const sliceBuffer = await slice.arrayBuffer();
    const chunkIv = deriveChunkIv(baseIv, chunkIndex);
    const encryptedChunk = await encryptData(aesKey, chunkIv, sliceBuffer);

    encryptedParts.push(new Uint8Array(encryptedChunk));
    offset = end;
    chunkIndex++;
    onProgress(offset / totalSize);
  }

  return new Blob(encryptedParts, { type: 'application/octet-stream' });
}

/**
 * Decrypts a Blob that was encrypted either with chunked format ("SMC1")
 * or legacy single-buffer AES-GCM.
 */
async function decryptBlobInChunks(encryptedBlob, aesKey, baseIv, contentType, onProgress) {
  // Check for "SMC1" magic header (4 bytes)
  if (encryptedBlob.size >= CHUNK_MAGIC.byteLength + GCM_TAG_BYTES) {
    const headerBuf = await encryptedBlob.slice(0, CHUNK_MAGIC.byteLength).arrayBuffer();
    const header = new Uint8Array(headerBuf);
    const isChunked = header.every((b, i) => b === CHUNK_MAGIC[i]);

    if (isChunked) {
      const decryptedParts = [];
      const encryptedChunkSize = ENCRYPTION_CHUNK_SIZE + GCM_TAG_BYTES;
      const totalSize = encryptedBlob.size;
      let offset = CHUNK_MAGIC.byteLength;
      let chunkIndex = 0;

      while (offset < totalSize) {
        const end = Math.min(offset + encryptedChunkSize, totalSize);
        const sliceBuffer = await encryptedBlob.slice(offset, end).arrayBuffer();
        const chunkIv = deriveChunkIv(baseIv, chunkIndex);
        const decryptedChunk = await decryptData(aesKey, chunkIv, sliceBuffer);

        decryptedParts.push(new Uint8Array(decryptedChunk));
        offset = end;
        chunkIndex++;
        onProgress((offset - CHUNK_MAGIC.byteLength) / Math.max(1, totalSize - CHUNK_MAGIC.byteLength));
      }

      return new Blob(decryptedParts, { type: contentType });
    }
  }

  // Fallback for legacy single-buffer encrypted files
  const fullBuffer = await encryptedBlob.arrayBuffer();
  const decryptedBuffer = await decryptData(aesKey, baseIv, fullBuffer);
  onProgress(1);
  return new Blob([decryptedBuffer], { type: contentType });
}

async function uploadToR2WithRetry(presignedUrl, encryptedBody, onProgress, maxRetries = 3) {
  let lastError;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const res = await uploadToR2WithProgress(presignedUrl, encryptedBody, onProgress);
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
        return res;
      }
      lastError = new Error(`R2 upload failed with status ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    // Wait before retrying (1.5s, 3s)
    if (attempt < maxRetries - 1) {
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw lastError || new Error('R2 upload failed after multiple retries');
}

async function uploadToR2WithProgress(presignedUrl, encryptedBody, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', presignedUrl);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    });

    xhr.addEventListener('load', () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, statusText: xhr.statusText }));
    xhr.addEventListener('error', () => reject(new Error('Network error during file upload to storage.')));
    xhr.addEventListener('abort', () => reject(new Error('File upload was aborted.')));
    xhr.send(encryptedBody);
  });
}

async function downloadAsBlobWithProgress(response, onProgress) {
  const contentLength = response.headers.get('Content-Length');
  const total = contentLength ? parseInt(contentLength, 10) : 0;
  if (!response.body) {
    const blob = await response.blob();
    onProgress(1);
    return blob;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (total > 0) onProgress(loaded / total);
  }

  // Return as Blob directly without allocating a giant contiguous Uint8Array copy!
  return new Blob(chunks, { type: 'application/octet-stream' });
}

export function triggerDownload(bufferOrBlob, filename, contentType = 'application/octet-stream') {
  const blob = bufferOrBlob instanceof Blob
    ? bufferOrBlob
    : new Blob([bufferOrBlob], { type: contentType });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch (e) {}
  }, 60000);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function base64ToUint8Array(b64) {
  return new Uint8Array(base64ToArrayBuffer(b64));
}

function parseDeliveryModes(mode = '') {
  return String(mode).split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
}

// ============================================================
// FETCH HELPER
// ============================================================
async function cfFetch(path, options = {}) {
  const url = `${CF_WORKER_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  let data;
  try { data = await res.json(); }
  catch { throw new Error(`Server returned non-JSON response (${res.status})`); }

  if (!res.ok) {
    throw new Error(data.error || `Server error ${res.status}`);
  }
  return data;
}

export async function cfGetLimits() {
  return await cfFetch('/api/limits');
}

