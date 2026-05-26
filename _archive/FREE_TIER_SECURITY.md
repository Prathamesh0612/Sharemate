# Free-Tier Security And Cost Controls

ShareMate is optimized to keep Cloudflare usage low.

## Request Flow

Upload:

- `POST /api/request-upload`: creates encrypted metadata and a direct R2 upload URL.
- Browser uploads encrypted bytes directly to R2. File bytes do not pass through the Worker.
- `POST /api/confirm-upload`: confirms file uploads and sends email only when email delivery is enabled.

Text upload:

- Uses `POST /api/request-upload`.
- Skips confirm unless email delivery is enabled.

Download:

- PIN/QR uses one Worker lookup, then the browser downloads encrypted bytes directly from R2.
- Email uses one OTP validation call, then the browser downloads encrypted bytes directly from R2.

## Free-Tier Guardrails

The Worker enforces:

- Max expiry: 7 days
- Min expiry: 60 seconds
- Max downloads/views: 10
- Max email recipients per upload: 3
- Max file size: 2 GB
- Blocked dangerous extensions
- Required `OTP_SECRET` and `RATE_LIMIT_SALT`

## D1 Writes

D1 writes are kept to the minimum needed for correctness:

- Upload metadata write
- File upload confirm usage write
- Download/access counter write
- Delete/cleanup write
- OTP resend write only when requested

Expired-file lookups do not write to D1 anymore. They are blocked in memory and cleaned by the scheduled job.

## Cleanup

The Worker cron now runs hourly:

```toml
crons = ["0 * * * *"]
```

This cleans expired files from R2 and marks them deleted in D1. Files that hit max downloads are marked deleted immediately and physically removed from R2 after a short delay so the browser can finish downloading.

## Brute Force And DDoS Controls

The Worker uses in-memory limits to avoid extra D1 writes:

- Upload rate limit per IP
- PIN resolution rate limit per IP
- OTP validation rate limit per IP
- OTP failed-attempt lockout
- OTP resend cooldown and resend cap
- In-memory expired PIN blocklist

In-memory limits are free and fast, but Cloudflare may run multiple isolates. For very high attack traffic, add Cloudflare WAF/rate-limiting rules at the zone level.
