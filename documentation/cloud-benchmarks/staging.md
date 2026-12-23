# Isolated cloud transfer procedure

**R2 status — pending.** The [Step 5 staging experiment](./step-5.md) used Workers KV and D1. R2 was disabled on the test account. The [runner](../../benchmarks/staging-r2.mjs) has only been exercised with [offline fixtures](../../benchmarks/staging-r2.test.mjs). The KV results cannot be used to estimate R2 throughput.

## R2 component measurement

Use an empty, disposable R2 bucket with object read and write access restricted to that bucket. The name must start with sharemate-bench-. A name check prevents accidental selection of unrelated buckets but cannot verify isolation. Check the actual account and bucket permissions first. Configure short lifecycle cleanup for synthetic/ in case of interruption. Do not use the production account credentials, production Worker URLs or user files.

Supply BENCH_R2_ACCOUNT, BENCH_R2_BUCKET, BENCH_R2_ACCESS_KEY and BENCH_R2_SECRET to the local process via your secret manager. Keep values out of source control, command history and reports. Run the following from the repository root only when the test resources and associated costs are approved.

```sh
node benchmarks/staging-r2.mjs --collect
```

The fixed matrix uses 1 and 20 MiB payloads with one and four concurrent clients, five batches per cell, and no discarded warm-up. A complete pilot performs 50 PUTs, 50 GETs and 50 DELETEs. It sends and retrieves 525 MiB of plaintext equivalent in each direction plus encryption and protocol overhead. Treat tail statistics as exploratory at these sample sizes.

The runner uses the application's signing helpers, local Web Crypto and randomly named objects. It times uploads and downloads separately, decrypts the result, checks byte equality and requests deletion even on a failed PUT. Total time includes signing and key derivation. Batch time includes verification and cleanup. A successful DELETE response is recorded as acknowledged cleanup. Independently confirm the prefix is empty after the run. A timeout or interrupted process can leave objects behind.

On the first failed batch, the script writes partial results under benchmarks/results and stops. It omits credentials, object names and signed URLs. Record region, client network conditions, run time and commit alongside the results. Review the output before publishing.

## Application-level measurement still required

This pilot isolates storage. It does not measure the Worker, D1, Turnstile, mail or browser interaction. For an end-to-end study, provision a separate Worker, D1 database and test frontend connected only to isolated storage. Use test recipients and synthetic files. Validate access, expiration, object cleanup and quota release with a single transfer before increasing concurrency. Keep abuse protections enabled. Record authorization, upload, confirmation, retrieval, decryption and failure counts separately. Do not use the live deployment for load testing.
