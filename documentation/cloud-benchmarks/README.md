# ShareMate performance evaluation

**Production reads succeeded. Production transfer speeds remain unmeasured.** On 23 December 2026, the public homepage, Worker health response and a homepage image each returned ten HTTP 200 responses. A separate local run verified all 200 encrypted transfers. No files were sent to the production Worker or R2.

[Step 5 — Isolated Cloudflare transfer and D1 results](./step-5.md)

[Live response samples](./public-read.json) · [Local transfer samples and batches](./local-repeat.json) · [Storage trials](../comparative-analysis/storage-trials.csv) · [Staging procedure](./staging.md)

## Live deployment

The public entry point [sharemate.live](https://sharemate.live/) returned a 307 redirect to [www.sharemate.live](https://www.sharemate.live/). The sampled page referenced the frontend bundle [index-D5zXejRZ.js](https://www.sharemate.live/assets/index-D5zXejRZ.js). The configured [Worker health endpoint](https://sharemate-backend.noreply-sharemate.workers.dev/api/health) reported status ok and version 2.0.0 in a separate preflight check.

| Resource | Bytes | Median first byte | Median complete | Complete range |
| --- | ---: | ---: | ---: | ---: |
| Canonical homepage HTML | 1,026 | 124.02 ms | 124.10 ms | 104.41–209.75 ms |
| Worker health JSON | 33 | 161.19 ms | 161.26 ms | 139.44–284.21 ms |
| Homepage image | 1,034,259 | 53.81 ms | 96.42 ms | 75.94–236.53 ms |

![Median first-byte and total response time for the three public resources](./01-public.svg)

The [collector](../../benchmarks/public-read.mjs) made ten sequential rounds in the order shown, from 12:04:55 to 12:05:44 UTC. Each GET used a new curl process on Windows, HTTP/1.1, normal certificate checks and a 12-second timeout, with a 1.5-second pause after each response. Times include connection setup but exclude the initial domain redirect. The collector checked status, media type and nonempty body length. It discarded the bodies. Edge caches and network conditions were uncontrolled. An unexpected response aborts collection, so completed reports cannot estimate availability.

The HTML timing excludes scripts, rendering and interaction. The image is a public static asset. The [health handler](../../backend/src/index.js) returns a status object without exercising the transfer workflow. These three measurements cannot establish file transfer start time, D1 or R2 latency, or long-term uptime.

## How the live site changes the earlier conclusions

- **Step 1.** Keep the original [benchmark](../performance-benchmarks/README.md) as a local baseline. Cite the live reads separately. The homepage displays 99.9% uptime and a sub-second transfer start. Neither is substantiated by this sample. For publication, omit both until continuous monitoring and upload-specific timing exist.
- **Step 2.** The sampled bundle contained the responsive headline but lacked both the QR-only secret prefix and the new private-link warning used in the private checkout. This suggests a release mismatch. It does not identify the exact deployed commit or establish any backend configuration. Attribute the [security results](../security-evaluation/README.md) to the tested branch only. Verify deployment provenance and QR interoperability before extending them to the site.
- **Step 3.** The [placement study](../comparative-analysis/storage-study.md) still measures accepted reservations in SQLite. A successful public health response provides no evidence of cloud storage placement, throughput or superiority over another service.

## Local repeat after Step 2

The repeat used the unchanged Step 1 runner at 4c6fd19 on Node 26.13.1, Windows x64. Its metadata marks the checkout as dirty because the Step 4 collector, staging script and results were untracked. No tracked files differed. Each cell has one excluded warm-up and 20 measured batches. Clients shared one process. Verification compared every recovered byte with the input. No measured transfer failed.

| Size | Clients | Transfers | Median upload | Median download | Median total | P95 total | Median batch goodput |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 MiB | 1 | 20 | 160.82 MiB/s | 156.76 MiB/s | 56.58 ms | 70.24 ms | 17.11 MiB/s |
| 1 MiB | 4 | 80 | 33.85 MiB/s | 37.48 MiB/s | 156.55 ms | 240.19 ms | 23.99 MiB/s |
| 20 MiB | 1 | 20 | 301.49 MiB/s | 317.15 MiB/s | 238.97 ms | 337.07 ms | 76.28 MiB/s |
| 20 MiB | 4 | 80 | 107.20 MiB/s | 83.52 MiB/s | 658.03 ms | 824.27 ms | 106.16 MiB/s |

For 20 MiB transfers, four clients completed more useful work per second than one client, while each transfer took longer. The original baseline also showed this trade-off. Absolute results varied, especially for four clients moving small files. These two runs do not isolate a software change. The harness exercises the shared file codec, not QR delivery, email, WebRTC or actual remote storage.

![Per-client loopback upload and download rates](./02-transfer.svg)

![Encryption and decryption times, excluding key derivation](./03-crypto.svg)

![Median and 95th percentile completion times](./04-latency.svg)

![Batch goodput in the original baseline and repeat](./05-goodput.svg)

## Storage placement

With equal total capacity, ShareMate admitted 86.67% of offered payload across 30 mixed file orders. Cyclic placement with retry admitted 82.91%. A single pool admitted all files. The result measures fragmentation and placement decisions, not transfer speed.

![Share of offered payload accepted under four placement strategies](./06-storage.svg)

## Reproduce

From the checkout root, use Node 26. The first three commands run offline. Regenerating the figures reads the committed reports and checks the transfer summaries against the raw data. The last two commands collect new observations under the ignored benchmarks/results directory. The public command makes 30 sequential reads, including approximately 10 MiB of static images. Keep new runs separate from the recorded sample.

```sh
node --test tests/access.test.mjs tests/transfers.test.mjs benchmarks/benchmark.test.mjs benchmarks/staging-r2.test.mjs
node benchmarks/compare-storage.mjs
node benchmarks/figures.mjs
node benchmarks/run.mjs --sizes 1,20 --concurrency 1,4 --runs 20
node benchmarks/public-read.mjs --collect
```
