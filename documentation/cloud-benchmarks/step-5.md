# Step 5 — Isolated Cloudflare measurements

The staging Worker verified **47 of 50** transfers. Direct KV through Wrangler verified **50 of 50**. All 25 separate D1 metadata cycles passed. No production requests were made during either experiment.

All rates are medians in MiB/s. Upload and download include verified files only. Batch goodput counts each verified plaintext once over the entire batch, including encryption, download, verification and deletion.

## HTTPS through a staging Worker

![Worker upload and download rates](08-worker.svg)

| Payload / clients | Verified | upload | download | Batch goodput | Local upload | Local download |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 MiB / 1 | 5/5 | 0.93 | 6.36 | 0.52 | 160.82 | 156.76 |
| 1 MiB / 4 | 20/20 | 0.74 | 6.25 | 1.70 | 33.85 | 37.48 |
| 20 MiB / 1 | 5/5 | 2.52 | 6.73 | 1.75 | 301.49 | 317.15 |
| 20 MiB / 4 | 17/20 | 1.21 | 3.57 | 2.64 | 107.20 | 83.52 |

**Three concurrent uploads failed.** In the final 20 MiB batch, one upload succeeded and three returned HTTP 500. The client stopped without retrying. The underlying cause is unknown. All five batches contribute to goodput, including the partial batch. The runner saved the raw samples before stopping. The final row was therefore computed from those samples without a stored summary.

All DELETE requests received success responses. A follow-up listing found one remaining synthetic object and no D1 rows. An explicit second deletion cleared it. Independent KV and Worker checks then confirmed empty storage. The raw cleanupConfirmed field records the HTTP acknowledgement only.

At 1 MiB, moving from one to four clients changed median aggregate goodput from 0.52 to 1.70 MiB/s. At 20 MiB it changed from 1.75 to 2.64 MiB/s. All clients share a single host and its network capacity. Five batches per setting give a descriptive comparison only.

The HTTPS run started at 2026-12-23T12:43:00.450Z. PUT inserts a D1 reservation and streams ciphertext into KV. GET checks the reservation and streams the response. DELETE removes both. The staging Worker uses a temporary test token. It omits the production sharing, email, Turnstile and R2 flows.

## Direct KV through Wrangler

![Transfer rates by payload and concurrency](07-cloud.svg)

| Payload / clients | Verified | KV upload | KV download | Batch goodput | Local upload | Local download |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 MiB / 1 | 5/5 | 0.49 | 0.75 | 0.20 | 160.82 | 156.76 |
| 1 MiB / 4 | 20/20 | 0.41 | 0.74 | 0.69 | 33.85 | 37.48 |
| 20 MiB / 1 | 5/5 | 2.54 | 4.03 | 1.33 | 301.49 | 317.15 |
| 20 MiB / 4 | 20/20 | 1.10 | 1.98 | 2.50 | 107.20 | 83.52 |

The client ran v26.13.1 on Windows with Wrangler 4.94.0, starting at 2026-12-23T12:37:45.887Z. Each path began with its own 1 MiB pilot excluded from the tables, followed by five batches per setting in the listed order. One Node process launched one or four asynchronous clients with unique keys. Each encrypted a synthetic buffer with ShareMate's frontend routines, uploaded the ciphertext, retrieved it and compared every decrypted byte. The offered payload was 525 MiB per path. The verified payload was 465 MiB over HTTPS and 525 MiB through Wrangler. Each object had a 600-second expiry and an explicit delete. The CLI namespace checks passed after each setting.

The KV timers include CLI startup, authentication, temporary file handling and network time. The earlier local HTTP baseline uses a filesystem and SQLite with different warm-up and repetition counts. These columns provide context only. The difference cannot isolate network latency or storage overhead. Client bandwidth was uncontrolled. These results do not measure R2, the production Worker or a browser session.

## D1 metadata

| Operation | Samples | Median SQL ms | p95 SQL ms |
| --- | ---: | ---: | ---: |
| insert | 25 | 0.0331 | 0.1145 |
| lookup | 25 | 0.0393 | 0.0717 |
| delete | 25 | 0.0337 | 0.0516 |

Five sequential batches of five cycles inserted a random identifier and an integer size, checked that size, then deleted the row. Every batch ended at zero rows. The size field represents 1 MiB. File contents never entered D1. Values are server SQL timings from SIN excluding network and CLI overhead. The p95 is exploratory given the sample count.

## Evidence

[HTTPS samples](worker-transfers.json) · [CLI samples](kv-transfers.json) · [D1 samples](d1-pilot.json) · [Local baseline](local-repeat.json) · [Reproduction guide](../../benchmarks/stage/README.md) · [R2 follow-up](staging.md)
