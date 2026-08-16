// api.js — Centralized API helper for the React frontend
// All calls go through Vite proxy → Flask backend on port 5000

const API_BASE = import.meta.env.VITE_BACKEND_URL || '';

/**
 * Upload files via Email / Telegram / QR mode.
 * Sends multipart form data to POST /upload.
 */
export async function uploadFiles({
    files,
    textContent,
    uploadType = 'file',
    recipientMode = 'email',
    emails = [],
    telegramId = '',
    qrMode = 'normal',
    expiryHours = 0,
    expiryMinutes = 10,
    expirySeconds = 0,
    maxDownloads = 3,
    otpLength = 6,
    otpType = 'numeric',
    viewOption = 'download',
    sendEmail = true,
    blockScreenshots = false,
    watermark = false,
}) {
    const fd = new FormData();
    fd.append('upload-type', uploadType);
    fd.append('recipient_mode', recipientMode);
    fd.append('qr-mode', qrMode);
    fd.append('expiry-hours', String(expiryHours));
    fd.append('expiry-minutes', String(expiryMinutes));
    fd.append('expiry-seconds', String(expirySeconds));
    fd.append('max-downloads', String(maxDownloads));
    fd.append('otp-length', String(otpLength));
    fd.append('otp-type', otpType);
    fd.append('download', viewOption || 'download');
    if (blockScreenshots) fd.append('block-screenshots', 'on');
    if (watermark) fd.append('watermark', 'on');

    if (uploadType === 'text') {
        fd.append('text-content', textContent || '');
    } else {
        for (const f of files) {
            fd.append('file[]', f);
        }
    }

    if (recipientMode === 'email') {
        for (const email of emails) {
            fd.append('email[]', email);
        }
        if (sendEmail) fd.append('send_email', 'on');
    } else if (recipientMode === 'telegram') {
        fd.append('telegram_id', telegramId);
    }

    const res = await fetch(`${API_BASE}/upload`, { method: 'POST', body: fd, credentials: 'include' });
    return res.json();
}

/**
 * Upload files via PIN mode.
 * Sends multipart form data to POST /pin/upload.
 */
export async function uploadPin({
    files,
    textContent,
    uploadType = 'file',
    expirySeconds = 600,
    maxDownloads = 3,
    blockScreenshots = false,
}) {
    const fd = new FormData();
    fd.append('expiry_seconds', String(expirySeconds));
    fd.append('max_downloads', String(maxDownloads));
    fd.append('view_option', 'download');
    if (blockScreenshots) fd.append('block_screenshots', 'on');

    if (uploadType === 'text') {
        fd.append('upload_type', 'text');
        fd.append('text_content', textContent || '');
    } else {
        for (const f of files) {
            fd.append('file[]', f);
        }
    }

    const res = await fetch(`${API_BASE}/pin/upload`, { method: 'POST', body: fd, credentials: 'include' });
    return res.json();
}

/**
 * Validate OTP for email receive mode.
 * POST /validate with JSON body.
 */
export async function validateOtp(email, otp, token = null) {
    const res = await fetch(`${API_BASE}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, token }),
        credentials: 'include',
    });
    return res.json();
}

/**
 * Validate a PIN and get file metadata.
 */
export async function validatePin(pin) {
    const res = await fetch(`${API_BASE}/pin/${pin}`, { credentials: 'include' });
    return res.json();
}

/**
 * Resend OTP to an email address.
 * POST /resend-otp with JSON body.
 */
export async function resendOtp(email, token = null) {
    const body = { email };
    if (token) body.token = token;
    const res = await fetch(`${API_BASE}/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'include',
    });
    return res.json();
}

/**
 * Verify a Telegram username exists in the bot.
 * POST /api/verify_telegram_user with form data.
 */
export async function verifyTelegram(telegramId) {
    const fd = new FormData();
    fd.append('telegram_id', telegramId);
    const res = await fetch(`${API_BASE}/api/verify_telegram_user`, { method: 'POST', body: fd, credentials: 'include' });
    return res.json();
}

/**
 * Create a new PIN tunnel session.
 * GET /pin/create
 */
export async function createPinSession(expiry) {
    const url = expiry ? `${API_BASE}/pin/create?expiry=${expiry}` : `${API_BASE}/pin/create`;
    const res = await fetch(url, { credentials: 'include' });
    return res.json();
}

/**
 * Join a PIN tunnel session.
 * POST /pin/<code>/join
 */
export async function joinPinSession(code, nodeId) {
    const fd = new FormData();
    fd.append('node_id', nodeId);
    const res = await fetch(`${API_BASE}/pin/${code}/join`, { method: 'POST', body: fd, credentials: 'include' });
    return res.json();
}

/**
 * Push a message/file to a PIN tunnel session.
 * POST /pin/<code>/push
 */
export async function pushToPinSession(code, nodeId, formData) {
    formData.append('node_id', nodeId);
    const res = await fetch(`${API_BASE}/pin/${code}/push`, { method: 'POST', body: formData, credentials: 'include' });
    return res.json();
}

/**
 * Disconnect from a PIN tunnel session.
 * POST /pin/<code>/disconnect
 */
export async function disconnectPinSession(code, nodeId) {
    const fd = new FormData();
    fd.append('node_id', nodeId);
    const res = await fetch(`${API_BASE}/pin/${code}/disconnect`, { method: 'POST', body: fd, credentials: 'include' });
    return res.json();
}

/**
 * Delete an uploaded file set by token.
 * POST /delete-upload
 */
export async function deleteUpload(token) {
    const res = await fetch(`${API_BASE}/delete-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        credentials: 'include',
    });
    return res.json();
}

/**
 * Receive files via email OTP — DEPRECATED (Moved to pure React)
 */
export function receiveViaEmailRedirect() {
    console.warn("receiveViaEmailRedirect is deprecated. Use pure React flow.");
}

/**
 * Get site stats.
 * GET /api/stats
 */
export async function getStats() {
    const res = await fetch(`${API_BASE}/api/stats`, { credentials: 'include' });
    return res.json();
}


export default {
    uploadFiles,
    uploadPin,
    validateOtp,
    validatePin,
    resendOtp,
    verifyTelegram,
    createPinSession,
    joinPinSession,
    pushToPinSession,
    disconnectPinSession,
    deleteUpload,
    getStats,
    defaults: { baseURL: API_BASE }
};
