# ShareMate security evaluation

## Scope and result

13 security checks and 4 baseline regression checks passed in both UTC and Asia/Kolkata on Windows using Node 26.13.1. These are the same 17 tests repeated in two environments. See [recorded test outcomes](./results.json) and [trust boundaries](./threat-model.md). No production traffic, real email, or user data was involved.

| Check | Evidence | Limitation |
| --- | --- | --- |
| QR-only text and files | Round trips succeed with the full link. The numeric lookup alone fails decryption. Captured API requests omit the random secret. | HTTP and object storage are simulated in the frontend tests. |
| QR-only text integration | Frontend calls the actual Worker handlers in-process. SQLite retains the per-device policy flag and encrypted text, without the QR secret. | No physical QR scan or Cloudflare deployment. |
| File integrity | Short, altered, reordered and missing trailing chunks are rejected in the new QR flow. | The independent length check is specific to new QR file links. |
| Compatibility | Old single-buffer files, numeric PINs, legacy-style fragments, email and mixed delivery recover synthetic data. | Email confirmation is mocked. There is no live inbox test. |
| OTP controls | Five incorrect submissions block the next attempt. Expired windows reset, success clears failures, and stale OTPs and wrong recipients are denied. | Tests cover sequential requests per lookup and IP. Parallel enforcement requires staging tests. |
| Data lifecycle | Expired, deleted and exhausted records fail lookup. Invalid delete tokens are denied. Resend cooldown respects UTC. | These are application controls. Already downloaded copies are outside scope. |

## Reproduce

From the private checkout root, install the locked frontend dependencies once. In PowerShell use Node 26 and run these commands.

```powershell
npm.cmd --prefix frontend ci
foreach ($zone in 'UTC','Asia/Kolkata') {
  $env:TZ = $zone
  node --test tests/access.test.mjs tests/transfers.test.mjs benchmarks/benchmark.test.mjs
  if ($LASTEXITCODE) { throw "Failed in $zone" }
}
npm.cmd --prefix frontend run build
```

The tests use Web Crypto, the production database schema and a limited SQLite adapter. No test keys, links or user identifiers belong in the report. The frontend checks intercept fetch and XMLHttpRequest. The Worker checks use development mode and do not exercise Turnstile, real storage, or external mail providers.

## Before deployment

1. Review the delivery-mode and privacy wording with the project owner. Publish frontend and Worker changes together.
2. In isolated staging, verify scanning on Android and iOS, including the downloaded QR image and copied links. Check both new and existing transfers.
3. Verify D1 timestamp handling, R2 byte counts, OTP delivery, resend, access limits and deletion. Measure query costs on a representative database because timestamp conversion can change index usage.
4. Keep Step 1 as the historical baseline and repeat performance measurements on the revised code before comparing versions.
