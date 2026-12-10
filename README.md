# Ding (`ding.ing`)

Fail-closed **Human-in-the-Loop (HITL) gates and notifications** for interactive AI coding agents (Antigravity, Codex, Claude Code via MCP), CLI workflows, and headless CI/CD pipelines (GitHub Actions).

One canonical protocol (`notify` + blocking `gate`), zero local daemons, running on Cloudflare Workers + SQLite Durable Objects.

## Quick Start

```sh
npm install
npm run types:worker
npm run build
npm run test
```

### 1. Generate Worker secrets & deploy to Cloudflare Workers

```sh
# Generate VAPID keys (for iOS/Desktop Web Push) and AES-256 encryption key (for Slack tokens)
node packages/cli/dist/bin.js vapid-keygen

# Set secrets on Cloudflare Workers (never commit secrets)
npx --workspace=@ding-ing/worker wrangler secret put VAPID_PUBLIC_KEY
npx --workspace=@ding-ing/worker wrangler secret put VAPID_PRIVATE_KEY
npx --workspace=@ding-ing/worker wrangler secret put ENCRYPTION_KEY

# Deploy to *.workers.dev (keeps ding.ing custom domain untouched until ready)
npm run deploy:worker
```

### 2. Pair your iPhone (or browser) and terminal

```sh
node packages/cli/dist/bin.js init
```

On iPhone Safari, follow the 2-step **Share → Add to Home Screen** prompt to enable native iOS Web Push, then tap **Enable Push & Pair**.

### 3. Send a notification or blocking human gate

```sh
# Fire-and-forget notification
node packages/cli/dist/bin.js notify "Build passed" --body "All 24 tests green"

# Blocking gate with scrubbed git diff (exits 0=approve, 10=deny, 11=custom, 124=timeout, 130=canceled)
node packages/cli/dist/bin.js gate "Deploy migration?" --diff --options Ship,Abort --timeout 10m
```

### 4. Wire into Antigravity, Codex, or Claude Code (MCP)

Add the stdio MCP server exposing `ding_notify` and `ding_gate` (with 15s `notifications/progress` keepalives):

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

(Or from a local checkout before publishing: `"command": "node"`, `"args": ["<repo>/packages/cli/dist/bin.js", "mcp"]`.)

### 5. Optional Slack Interactive Block Kit Channel

1. Create a Slack App from [slack-app-manifest.yaml](slack-app-manifest.yaml) (update `request_url` to your deployed `/v1/slack/interactions` URL).
2. Install it to your workspace and invite the bot to your target channel (or use your DM channel ID).
3. Open `/inbox` in Ding, expand **Configure Slack Bot**, and paste your Bot Token, Signing Secret, and Channel ID.

### 6. Gate GitHub Actions deploys

See [action/action.yml](action/action.yml) and [.github/workflows/deploy.yml](.github/workflows/deploy.yml).
