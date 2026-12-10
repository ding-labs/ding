# `@ding-ing/cli`

Fail-closed **Human-in-the-Loop (HITL) approval gates**, CLI notifications, and a stdio MCP server for AI coding agents (Antigravity, Codex, Claude Code) and CI/CD pipelines.

Zero local daemons. Powered by [ding.ing](https://ding.ing) on Cloudflare Workers + SQLite Durable Objects.

## Quick Start

```sh
# 1. Pair your iPhone (iOS Web Push PWA) or browser and save a 0600 local token
npx @ding-ing/cli init

# 2. Send a fire-and-forget alert
npx @ding-ing/cli notify "Build passed" --body "All checks green"

# 3. Block until you tap Approve, Deny, or send a steering reply
npx @ding-ing/cli gate "Deploy 0.16.0 migration?" --diff --options Ship,Abort --timeout 10m
```

Or install globally so `ding` is on your `PATH`:

```sh
npm install -g @ding-ing/cli
ding init
```

## MCP Server (Antigravity / Codex / Claude Code)

Exposes `ding_notify` and `ding_gate` over stdio JSON-RPC with 15s `notifications/progress` keepalives so hosts never time out while waiting for human input:

```json
{
  "mcpServers": {
    "ding": {
      "command": "npx",
      "args": ["-y", "@ding-ing/cli", "mcp", "--agent", "antigravity"]
    }
  }
}
```

## Deterministic Exit Codes (`ding gate`)

| Exit | Meaning |
| --- | --- |
| `0` | Approved (primary option selected) |
| `10` | Denied (`Deny` / `Abort` selected) |
| `11` | Custom option selected (choice + reply on `stdout`) |
| `124` | Timed out (fail-closed Durable Object alarm) |
| `130` | Canceled (`SIGINT` / `SIGTERM`) |
| `1` | CLI or API error |

## Security & Secret Scrubbing

- Secrets (API keys, GitHub/AWS/Slack/Stripe/npm tokens, JWTs, PEM blocks, URI passwords) are scrubbed locally before upload and defensively at the edge.
- Approval capability tokens live strictly in URL `#fragments` so link-preview bots (Slack, iMessage) never see context or mutate gate state.
- Local config is written atomically to `~/.config/ding/config.json` with `0600` permissions.

## License

Apache-2.0 — see [github.com/ding-labs/ding](https://github.com/ding-labs/ding).
