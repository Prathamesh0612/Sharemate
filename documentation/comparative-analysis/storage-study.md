# Controlled study of storage placement

**Question.** With identical total free space, how does node selection affect the amount of a fixed workload that ShareMate can admit?

## Design

The [runner](../../benchmarks/compare-storage.mjs) calls the production [allocator and release functions](../../backend/src/db.js) through the [SQLite adapter](../../benchmarks/storage.mjs) and the production schema. The application baseline is commit 3160ccf. Node 26.13.1 on Windows ran the experiment. Each trial starts empty. One reservation must fit entirely on one node. A rejected request does not stop later requests. Reservations remain live until the end of the trial, then the runner releases every accepted record and verifies zero outstanding usage.

All configurations have 8 GiB of total capacity. The first three use four 2 GiB nodes.

| Policy | Placement rule |
| --- | --- |
| Fixed cyclic | Assign request i to node i modulo 4. Reject if it cannot fit there. |
| Cyclic with retry | Start at the same node, then try each other node once in circular order. |
| ShareMate | Let the active production allocator see all four nodes and use its priority order. |
| Pooled | Give the same allocator one 8 GiB node to isolate the effect of partitioning. |

The two cyclic controls restrict node visibility through separate in-memory databases. Only reservation outcomes are compared, since their query counts and execution costs differ. The allocator's 9 GiB preference threshold never triggers in these trials. The separate [Worker admission checks](../../backend/src/index.js), including its daily byte cap, are outside the experiment.

**Accounting.** Payload is measured in MiB (2²⁰ bytes). Node usage includes the [file format](../../frontend/src/file-crypto.js) overhead of four header bytes plus a 16-byte tag per 16 MiB chunk. No payloads are generated or transferred. The acceptance rate is the sum of admitted plaintext bytes divided by all offered plaintext bytes, including rejected requests. File counts are reported separately.

## Workloads

- **Balanced control.** Twelve 640 MiB files. Three fit per node.
- **Mixed sizes.** One sequence contains 1,536, 1,280, 1,024, 960, 768, 640, 512, 448, 384, 256, 128 and 64 MiB. The runner shuffles it with seeds 1 through 30. Each policy receives identical orders. Total demand across trials is 360 files and 240,000 MiB. Each individual run offers 8,000 MiB.
- **Fragmentation control.** Five 1,536 MiB files. Two cannot share a 2 GiB node even though all five fit into 8 GiB.

## Results

| Policy | Balanced files | Mixed files | Mixed payload accepted | Share of demand | Fragmentation files |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed cyclic | 12/12 | 294/360 | 174,144 MiB | 72.56% | 4/5 |
| Cyclic with retry | 12/12 | 324/360 | 198,976 MiB | 82.91% | 4/5 |
| ShareMate | 12/12 | 329/360 | 208,000 MiB | 86.67% | 4/5 |
| Pooled | 12/12 | 360/360 | 240,000 MiB | 100.00% | 5/5 |

The main comparison is against cyclic placement with retry because both policies can use any node. ShareMate accepted 9,024 additional MiB and five additional files across the 30 paired orders. Its relative payload gain was 9,024 / 198,976 = 4.54%. Relative to fixed cyclic, the gain was 19.44%. Simply retrying on other nodes accounted for 24,832 MiB of the 33,856 MiB difference between fixed cyclic and ShareMate.

| Paired outcome for ShareMate | More payload | Equal payload | Less payload |
| --- | ---: | ---: | ---: |
| Against fixed cyclic | 28 | 2 | 0 |
| Against cyclic with retry | 11 | 17 | 2 |

Order mattered. At seed 12, ShareMate accepted 6,208 MiB and retry accepted 6,464 MiB. At seed 18 the totals were 6,720 and 6,976 MiB. No four-node policy admitted all 12 files in any mixed trial. The pooled control admitted them every time. Combining the spare bytes across nodes would require a different storage design.

These are deterministic observations on one synthetic mix. The permutations measure sensitivity to order, not 30 independent user populations. There is no statistical claim about arbitrary traffic. No storage latency, real R2 bandwidth, billing, uptime, replication, failure recovery or concurrent reservation throughput is inferred.

## Reproduction

Run from the repository root with Node 26. No credentials or additional packages are required.

```sh
node benchmarks/compare-storage.mjs
```

This reruns all 128 trials, checks capacity and release invariants, prints the aggregates and compares the generated CSV against the [recorded data](./storage-trials.csv). It exits with an error if the results differ. Use the optional --write flag only to intentionally replace the recorded CSV.

Each row identifies workload, seed, policy, input order, accepted file count, admitted MiB, zero-based rejected request indices, and encrypted bytes used on each node before release. A vertical bar separates list entries. An empty rejectedIndices field means every request succeeded.
