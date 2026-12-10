# `@ding-ing/core`

Shared protocol schemas, deterministic secret scrubbing, HMAC-SHA256 decision receipts, exit codes, and typed edge client for [Ding (`ding.ing`)](https://ding.ing).

## Install

```sh
npm install @ding-ing/core
```

## Usage

```ts
import { DingClient, scrubText, exitCodeForGate } from "@ding-ing/core";

const client = new DingClient({
  baseUrl: "https://ding-edge.zuchka.workers.dev",
  token: process.env.DING_TOKEN!,
});

const gate = await client.gate({
  title: "Deploy release?",
  options: [
    { id: "ship", label: "Ship", style: "primary", outcome: "approve" },
    { id: "abort", label: "Abort", style: "danger", outcome: "deny" },
  ],
  timeoutSeconds: 600,
});

process.exit(exitCodeForGate(gate));
```

## License

Apache-2.0 — see [github.com/ding-labs/ding](https://github.com/ding-labs/ding).
