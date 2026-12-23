# ShareMate local performance baseline

[Full report](./report.json) · [Raw transfer samples](./samples.csv)

All 200 transfers passed byte-for-byte verification across 80 measured batches at commit a3bed09. This local run used 20 batches per configuration. Cloudflare and internet performance were outside the scope of this run. The separate storage-only trials are outside these two data files.

Run from the checkout root with Node 24 or 26. No credentials, browser, npm install or cloud accounts are required.

    node --test benchmarks/benchmark.test.mjs
    node benchmarks/run.mjs --sizes 1,20 --concurrency 1,4 --runs 20
    node benchmarks/storage-run.mjs

The first command runs regression checks. The second creates a timestamped folder under benchmarks/results with report.json, samples.csv and batches.csv. The third writes a separate storage JSON in results. Results are ignored by Git. A nonzero exit code signals failed transfers or an invalid run. A warm-up failure, storage leak or cleanup failure aborts the run. Node may warn that the Worker source lacks a module type.

## Transfer method

Each size (MiB) and concurrency combination gets one discarded warm-up batch followed by the requested measured batches. Each batch launches N asynchronous clients together in one Node process. The clients use a deterministic synthetic input, independent ephemeral secrets, the frontend's Web Crypto routines, the backend's reservation/release logic, HTTP PUT and GET on IPv4 loopback, and a temporary file per transfer. Every recovered byte must match. Files are removed after use. Inputs are limited to 1–256 MiB, 1–32 clients, 1–100 runs, with at most 256 MiB of plaintext per batch. Copies and encrypted data require additional RAM. Start small.

- uploadMs covers PUT through acknowledgement after the write. downloadMs covers GET through body consumption. Rates are plaintext MiB divided by seconds. wireBytes is the encrypted payload excluding HTTP headers.
- writeMs and readMs cover the server stream pipelines including backpressure. They overlap the HTTP timers. OS caching is enabled and there is no fsync. These are not isolated physical disk speeds.
- totalMs runs from sender key derivation through completed decryption. Reservation occurs after encryption to measure the actual payload. Verification and cleanup are excluded from individual totals but included in batch elapsed time. Batch goodput counts each successfully verified plaintext once.
- Per-transfer summaries include successful samples only. The report includes failure counts and failedStage. Statistics use arithmetic mean, median, nearest-rank P95 and sample standard deviation. At ten samples P95 equals the maximum. Use more batches for tail latency and repeat on an idle machine, recording power mode, CPU and disk separately.
- Storage trials use the production schema in fresh in-memory SQLite databases for 1, 4 and 16 nodes. All except the last lack capacity for 1 MiB. Each trial times selection, reservation and insertion of a minimal file record together, checks full-capacity rejection, times release, then verifies zero outstanding usage. Each configuration discards 10 trials and retains 100.

## Scope

This baseline measures local component costs. It excludes Worker HTTP authorization, OTP, browser rendering, ZIP, network shaping, cloud latency, production rate limits, D1 replication, R2 and WebRTC. The SQLite adapter covers only the methods needed for allocation and release. Concurrent clients share a CPU, event loop and database. Avoid extrapolating to independent users, large files or internet service levels. For comparisons, use the same machine, Node version, settings and workloads. Treat staging measurements as a separate dataset.
