# ShareMate Deployment

This project uses the Cloudflare Worker backend and the Vite React frontend.

## 1. Deploy Cloudflare Backend

```bash
cd cloudflare-backend
npm install
npx wrangler login
npx wrangler d1 create sharemate-db
```

Copy the created D1 `database_id` into `cloudflare-backend/wrangler.toml`, then initialize the schema:

```bash
npm run db:init
```

Set required Worker secrets:

```bash
npx wrangler secret put OTP_SECRET
npx wrangler secret put RATE_LIMIT_SALT
npx wrangler secret put BREVO_API_KEY
```

Optional fallback email provider:

```bash
npx wrangler secret put RESEND_API_KEY
```

Deploy:

```bash
npm run deploy
```

After deploy, copy your Worker URL, for example:

```text
https://sharemate-backend.your-account.workers.dev
```

Update these values in `cloudflare-backend/wrangler.toml` before the final deploy:

```toml
WORKER_URL = "https://your-worker-url.workers.dev"
FRONTEND_URL = "https://your-vercel-app.vercel.app"
FROM_EMAIL = "ShareMate <your-verified-sender@example.com>"
ADMIN_SECRET = "use-a-long-random-password"
```

## 2. Deploy Frontend To Vercel

In Vercel, import the `frontend` folder as the project root.

Use these settings:

```text
Framework: Vite
Build command: npm install && npm run build
Output directory: dist
```

Add environment variables in Vercel:

```text
VITE_CF_WORKER_URL=https://your-worker-url.workers.dev
VITE_ADSTERRA_MOBILE_KEY=your-mobile-banner-key
VITE_ADSTERRA_DESKTOP_KEY=your-desktop-banner-key
```

The ad keys are optional because defaults exist in the code, but setting them in Vercel is cleaner.

## 3. Ad Placement Notes

The ad gate is intentionally attached only to:

- Upload & Secure
- Validate
- Get Files

Do not force fake ad clicks or hide buttons behind ads. Ad networks can ban the account for deceptive clicks. The current flow shows a timed ad gate and then lets the user continue with a clear button.

## 4. Free-Tier Limits

The Worker has built-in free-tier guardrails:

- Max expiry: 7 days
- Max downloads/views: 10
- Max email recipients per upload: 3
- Hourly cleanup cron for expired files
- In-memory rate limits for upload, PIN lookup, OTP validation, and resend

See `FREE_TIER_SECURITY.md` for the full architecture notes.

## 5. Local Checks

Frontend:

```bash
cd frontend
npm install
npm run build
npm run dev
```

Backend:

```bash
cd cloudflare-backend
npm install
npm run dev
```
