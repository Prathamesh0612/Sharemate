# What ShareMate contributes

ShareMate gives a sender two ways to move a file from a browser. People who are online together can join a live room. When a recipient needs to collect a file later, the sender can leave an encrypted copy in temporary storage and choose how to deliver access. **The research contribution is a working integration and a measurable account of its trade-offs.** The clearest result concerns how much data fits into separate storage quotas.

[Comparison with six systems](./related-work.md) · [Controlled experiment](./storage-study.md) · [Raw data](./storage-trials.csv) · [Reproduction script](../../benchmarks/compare-storage.mjs)

## Research questions and findings

### 1. What does the choice of delivery mode change?

The [Send page](../../frontend/src/pages/Send.jsx) offers temporary cloud sharing and entry to Connect. [Connect rooms](../../frontend/src/pages/ConnectRoom.jsx) use PeerJS data connections and can use TURN relays. Participants must be available together. No automatic switch to cloud delivery is claimed. The [cloud client](../../frontend/src/cf-api.js) encrypts before upload and confirms file storage with the Worker. The recipient can collect the object later, subject to access rules.

The sender also chooses who must be trusted. In a new QR-only transfer, the browser generates a secret separate from the numeric lookup. The recipient needs the full code or link. Choosing email alongside QR changes the trust model because the service receives the email link. PIN and legacy numeric QR transfers also depend on the service. This distinction matters even when two transfers show the same QR icon. See the [threat model](../security-evaluation/threat-model.md) and [recorded tests](../security-evaluation/results.json). The security checks cover cloud transfers. They do not establish security properties of live rooms.

### 2. What does capacity-aware placement buy?

Across 30 orders of the same 12 synthetic files, ShareMate accepted 208,000 of 240,000 MiB offered to four equal storage nodes. A rotating assignment that retried on other nodes accepted 198,976 MiB. ShareMate accepted **4.54% more payload** relative to that baseline, a difference of **3.76 percentage points** of offered bytes. It tied on 17 orders and lost on two. A single pooled quota accepted everything. The [experiment](./storage-study.md) shows where the benefit ends and how fragmentation can prevent an upload.

### 3. How does concurrency affect user experience?

In the [Step 1 local benchmark](../performance-benchmarks/report.json), increasing concurrent clients from one to four for 20 MiB files increased median aggregate useful throughput from 83.21 to 118.56 MiB/s. Median individual transfer time also rose from 222 to 604 ms. More total data moved per second while each user waited longer. This run used commit a3bed09, before the Step 2 changes. It measured loopback HTTP, temporary files and SQLite. It cannot establish internet speeds or rank other products.

## Suggested passage for the project report

> We implemented ShareMate to study how browser-based file sharing can accommodate simultaneous and delayed recipients while making the trust requirements of different delivery modes explicit. We evaluated the storage allocator using paired request sequences under a fixed aggregate quota. Across 30 permutations of one mixed-size workload, ShareMate admitted 86.67% of offered payload, compared with 82.91% for cyclic placement with retry and 72.56% for fixed cyclic placement. A pooled quota admitted 100%. These findings quantify the cost of dividing capacity across independent nodes and show that placement order matters. The experiment measures reservation decisions and does not estimate network throughput or establish superiority over other products.

## What would change the conclusion?

- **Placement generality.** Repeat on independently sampled file-size distributions, uneven node occupancy and interleaved deletions. Report paired results per workload and count concurrency conflicts separately.
- **Live versus delayed delivery.** Use matched devices and files on isolated staging. Compare verified completion time, sender availability, failure rate and bytes relayed for direct WebRTC, TURN-relayed WebRTC and R2. Confirm the selected network path before grouping results.
- **Recipient experience.** With consent and synthetic files, measure task completion, time, and whether recipients understand which codes must be kept private. Compare QR-only, PIN and email workflows. No usability result has been measured yet.

This is a scoped product comparison and an internal experiment. Neither establishes invention of WebRTC, encrypted links, PIN delivery or first-fit placement. No competing service was load-tested.
