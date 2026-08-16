/**
 * email.js — Email sending via Brevo (primary) with Resend fallback
 * 
 * Brevo:  300 emails/day free    (https://brevo.com)   ← PRIMARY
 * Resend: 3,000 emails/month free (https://resend.com)  ← FALLBACK
 * 
 * To use:
 *   Set BREVO_API_KEY as a Cloudflare Worker secret (primary)
 *   Set RESEND_API_KEY as a Cloudflare Worker secret (fallback)
 *   Set FROM_EMAIL as an env var (e.g. "ShareMate <noreply@yourdomain.com>")
 */

/**
 * Sends the OTP email to the file recipient.
 * Automatically falls back from Resend → Brevo if one fails.
 * 
 * @param {object} params
 * @param {string} params.to - Recipient email address
 * @param {string} params.otp - The one-time password to include
 * @param {string} params.pin - The 6-digit PIN
 * @param {string} params.shareUrl - Full download URL (includes #key= in hash)
 * @param {string} params.filename - Original filename
 * @param {string} params.expiresAt - ISO datetime of expiry
 * @param {object} params.env - Worker environment bindings
 * @returns {Promise<{ success: boolean, provider?: string, error?: string }>}
 */
const timeoutFetch = (url, options, ms = 5000) => {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ]);
};

export async function sendOtpEmail({ to, otp, pin, shareUrl, filename, expiresAt, env }) {
  const subject = 'Your secure ShareMate file is ready';
  const html = buildEmailHtml({ otp, pin, shareUrl, filename, expiresAt });

  // ── Try Brevo first (PRIMARY) ─────────────────────────────────────────────
  if (env.BREVO_API_KEY) {
    try {
      const res = await timeoutFetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.BREVO_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: {
            name: 'ShareMate',
            email: (env.FROM_EMAIL || 'noreply@sharemate.app').replace(/.*<(.+)>/, '$1'),
          },
          to: [{ email: to }],
          subject,
          htmlContent: html,
        }),
      }, 5000);

      if (res.ok) {
        console.log(`Email sent via Brevo to ${to}`);
        return { success: true, provider: 'brevo' };
      } else {
        const err = await res.text();
        console.error(`Brevo failed (${res.status}): ${err}`);
      }
    } catch (e) {
      console.error('Brevo network error:', e);
    }
  }

  // ── Fallback: Try Resend ─────────────────────────────────────────────────
  if (env.RESEND_API_KEY) {
    try {
      const res = await timeoutFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.FROM_EMAIL || 'ShareMate <noreply@sharemate.app>',
          to: [to],
          subject,
          html,
        }),
      }, 5000);

      if (res.ok) {
        console.log(`Email sent via Resend to ${to}`);
        return { success: true, provider: 'resend' };
      } else {
        const err = await res.text();
        console.error(`Resend failed (${res.status}): ${err}`);
      }
    } catch (e) {
      console.error('Resend network error:', e);
    }
  }

  return { success: false, error: 'No email provider configured or both providers failed.' };
}

/**
 * Builds the HTML email body.
 * Dark-themed, mobile-responsive, premium design.
 */
function buildEmailHtml({ otp, pin, shareUrl, filename, expiresAt }) {
  const expiryText = expiresAt
    ? new Date(expiresAt).toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      })
    : 'No expiry';

  const displayName = filename ? `"${escapeHtml(filename)}"` : 'A secure file';
  const safeShareUrl = escapeHtml(shareUrl || '');

  // Format OTP with spaces between pairs for readability
  const formattedOtp = otp.length === 6
    ? `${otp.slice(0, 3)} ${otp.slice(3)}`
    : otp;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Secure File Access</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1a1a1a; background-color: #f6f8fa; margin: 0; padding: 40px 20px; line-height: 1.6;">
  <div style="max-width: 500px; margin: 0 auto; background-color: #ffffff; border: 1px solid #d1d5da; border-radius: 8px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
    
    <h2 style="margin-top: 0; font-size: 20px; font-weight: 600; color: #111111;">Secure File Access</h2>
    
    <p style="font-size: 14px; color: #586069; margin-bottom: 24px;">
      Someone has sent you a secure file (${displayName}) via ShareMate. Use the verification code below to access your download:
    </p>
    
    <div style="background-color: #f6f8fa; border: 1px solid #d1d5da; border-radius: 6px; padding: 18px; text-align: center; margin-bottom: 24px;">
      <span style="font-size: 10px; text-transform: uppercase; letter-spacing: 2px; color: #586069; display: block; margin-bottom: 8px; font-weight: 700;">One-Time Password (OTP)</span>
      <span style="font-size: 34px; font-weight: 700; letter-spacing: 6px; color: #0366d6; font-family: SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace;">${formattedOtp}</span>
    </div>

    <p style="font-size: 13px; color: #24292e; margin-bottom: 24px;">
      To access and download your file, visit <a href="https://www.sharemate.live/receive" style="color: #0366d6; text-decoration: underline; font-weight: 600;">sharemate.live/receive</a>, select the <strong>Email</strong> tab, and enter your email address and this verification code.
    </p>

    <div style="border-top: 1px solid #e1e4e8; padding-top: 16px; font-size: 12px; color: #586069;">
      <table style="width:100%; border-collapse:collapse;">
        <tr>
          <td style="padding: 4px 0; color: #586069;">Expiry Time</td>
          <td style="padding: 4px 0; color: #111111; text-align: right; font-weight: 500;">${expiryText}</td>
        </tr>
      </table>
    </div>

    <p style="font-size: 11px; color: #959da5; text-align: center; margin-top: 32px; margin-bottom: 0; border-top: 1px solid #eaecef; padding-top: 16px;">
      This email is automatically generated by ShareMate.<br>
      Do not share this email or your OTP with anyone.
    </p>
  </div>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
