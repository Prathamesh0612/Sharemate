# Free-tier cloud benchmark

This staging Worker handles random encrypted objects only. It uses a private KV namespace and a D1 metadata table. It has no ShareMate production bindings, routes or user accounts. Use a fresh checkout, Node 26, Wrangler 4.94.0 and a Cloudflare account with available free quota. The client needs about 1.1 GiB each way for both full runs. Run the two paths sequentially from the same host.

## Setup

From this directory, with Wrangler on PATH, run the following in PowerShell. The generated Worker accepts the random local bearer token for one hour. Keep .dev.vars, d1.json and wrangler.json local.

    node init.mjs
    $name = (Get-Content wrangler.json -Raw | ConvertFrom-Json).name
    wrangler d1 create $name
    wrangler kv namespace create $name

Decline automatic configuration edits. Pass the new database UUID and namespace ID to bind.mjs in that order. Confirm the IDs belong to newly created, empty staging resources before proceeding.

    node bind.mjs DATABASE_UUID NAMESPACE_ID
    wrangler d1 execute DB --remote --file schema.sql --yes -c d1.json
    wrangler deploy -c d1.json --secrets-file .dev.vars

## Collect

Use a separate checkout for replication because d1.ps1 replaces the D1 report. It sends 25 write, lookup and delete cycles in five batches. For direct KV measurements point WRANGLER_JS to the installed wrangler/bin/wrangler.js entry point. For the Worker path use only your own account subdomain label from the deployment output, without the Worker name or workers.dev suffix.

    ./d1.ps1
    $env:WRANGLER_JS = (Resolve-Path ../../backend/node_modules/wrangler/bin/wrangler.js).Path
    node run.mjs cli pilot
    node run.mjs cli collect
    node run.mjs YOUR_SUBDOMAIN pilot
    node run.mjs YOUR_SUBDOMAIN collect
    node run.mjs YOUR_SUBDOMAIN check

Only start a full run after the corresponding pilot succeeds. Stop if a run fails. Inspect the partial JSON in benchmarks/results and verify both storage and database cleanup. KV writes expire after ten minutes. A failed DELETE can leave a database row. Do not reuse a nonempty namespace. Each complete matrix performs 50 uploads, 50 downloads and 50 deletes. Each pilot adds one of each. No retries are hidden.

Review results before copying completed JSON into documentation/cloud-benchmarks. The report script recomputes summary statistics from raw measurements. Run node report.mjs to rebuild the tables and chart. Remove the dedicated test Worker, namespace and database after confirming they are empty. Retain only the anonymized reports.

The archived CLI and HTTPS files are kv-transfers.json and worker-transfers.json. The generator validates the observed failure pattern for this study. For independent replications retain new raw reports separately and update the interpretation to match the new observations.
