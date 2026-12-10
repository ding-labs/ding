import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import QRCode from "qrcode";
import {
  DingApiError,
  DingClient,
  EXIT_APPROVED,
  EXIT_CANCELED,
  EXIT_ERROR,
  exitCodeForGate,
  generateVapidKeyPair,
  parseOptionsFlag,
  randomHex,
} from "@ding-ing/core";
import { DEFAULT_BASE_URL, resolveRuntimeConfig, saveConfigFile } from "./config.js";
import { collectContext, detectSourceMeta, parseDurationSeconds } from "./context.js";
import { runMcpServer } from "./mcp.js";
import { CLI_VERSION } from "./version.js";

const HELP_TEXT = `ding — Fail-closed Human-in-the-Loop gates & alerts for AI agents and CI/CD

Usage:
  ding init [--url <endpoint>]                 Pair phone/browser & save local API key
  ding notify <title> [flags]                  Send fire-and-forget notification
  ding gate <title> [flags]                    Block until human approves/denies/replies
  ding cancel <gate-id>                        Cancel a pending gate
  ding history [--json]                        Show recent inbox items
  ding mcp [--agent <name>]                    Run stdio MCP server (Antigravity/Codex/Claude)
  ding vapid-keygen                            Generate VAPID + ENCRYPTION_KEY for Worker secrets
  ding --version                               Print CLI version

Common Flags:
  --body <text>                                Concise description
  --options <a,b[,c,d]>                        Gate choices (default: Approve,Deny)
  --timeout <dur>                              Gate timeout (e.g. 30s, 10m, 1h; default: 10m)
  --on-timeout <deny|expire>                   Timeout policy (default: deny)
  --no-reply                                   Disable free-text reply box on gate
  --diff                                       Attach scrubbed git diff
  --context-file <path>                        Attach scrubbed file content
  --context-command <cmd>                      Run command and attach scrubbed output
  --stdin                                      Attach scrubbed stdin content
  --idempotency-key <key>                      Deduplicate retries (409 on payload mismatch)
  --severity <info|warn|error>                 Severity for notify (default: info)
  --print-card-url                             Print full card URL with #t= token even in non-TTY logs
  --url <endpoint>                             Override Ding edge URL (or DING_URL env)
  --json                                       Print structured JSON output

Exit Codes (ding gate):
  0   Approved
  10  Denied
  11  Custom option selected
  124 Timed out (fail-closed)
  130 Canceled (SIGINT/SIGTERM)
  1   Error
`;

async function cmdVapidKeygen(): Promise<number> {
  const kp = await generateVapidKeyPair();
  const encKey = randomHex(32);

  process.stdout.write(`VAPID_PUBLIC_KEY=${kp.publicKey}\n`);
  process.stdout.write(`VAPID_PRIVATE_KEY=${kp.privateKey}\n`);
  process.stdout.write(`ENCRYPTION_KEY=${encKey}\n`);
  return EXIT_APPROVED;
}

async function cmdInit(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { url: { type: "string" } },
    strict: false,
  });
  const baseUrl = (
    (typeof values.url === "string" ? values.url : undefined) ||
    process.env.DING_URL ||
    DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

  const startRes = await fetch(`${baseUrl}/v1/pair`, { method: "POST" });
  if (!startRes.ok) {
    process.stderr.write(`Failed to start pairing at ${baseUrl}: HTTP ${startRes.status}\n`);
    return EXIT_ERROR;
  }
  const start = (await startRes.json()) as {
    workspaceId: string;
    pairCode: string;
    pairUrl: string;
    pollToken: string;
    expiresAt: string;
  };

  const qr = await QRCode.toString(start.pairUrl, { type: "terminal", small: true });
  process.stdout.write(`\nScan with your iPhone or open this URL to pair:\n\n${qr}\n${start.pairUrl}\n\n`);
  process.stdout.write("Waiting for browser pairing (expires in 10 minutes)...\n");

  let interrupted = false;
  const onSignal = () => {
    interrupted = true;
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  const deadline = Date.now() + 10 * 60 * 1000;
  try {
    while (Date.now() < deadline && !interrupted) {
      await new Promise((r) => setTimeout(r, 2_000));
      if (interrupted) break;

      let pollRes: Response;
      try {
        pollRes = await fetch(`${baseUrl}/v1/pair/${encodeURIComponent(start.pairCode)}/status`, {
          headers: { "X-Ding-Poll-Token": start.pollToken },
        });
      } catch {
        // Retry cleanly on transient Wi-Fi/DNS blips
        continue;
      }

      if (pollRes.status === 410) {
        process.stderr.write("Pairing link expired. Run `ding init` again.\n");
        return EXIT_ERROR;
      }
      if (pollRes.status === 401 || pollRes.status === 404) {
        process.stderr.write(`Pairing poll rejected: HTTP ${pollRes.status}\n`);
        return EXIT_ERROR;
      }
      if (!pollRes.ok) {
        continue;
      }

      const poll = (await pollRes.json()) as { status: string; apiKey?: string };
      if (poll.status === "completed" && poll.apiKey) {
        const savedPath = saveConfigFile({ baseUrl, token: poll.apiKey, workspaceId: start.workspaceId });
        process.stdout.write(`\nPaired! Saved credentials (0600) to ${savedPath}\n`);

        const client = new DingClient({ baseUrl, token: poll.apiKey });
        try {
          const testRes = await client.notify({
            title: "Ding CLI paired",
            body: "Your terminal is connected.",
            source: detectSourceMeta("cli"),
          });
          process.stdout.write(
            `Test notification sent (Web Push: ${testRes.channels.webPush.sent}, Slack: ${testRes.channels.slack.sent}).\n`,
          );
        } catch {
          process.stdout.write("Paired successfully (open /inbox on your phone to finish enabling Web Push or Slack).\n");
        }

        const binPath = resolve(fileURLToPath(import.meta.url), "../bin.js");
        process.stdout.write(`\nMCP config snippet (Antigravity / Codex / Claude Code):\n`);
        process.stdout.write(
          `${JSON.stringify(
            {
              mcpServers: {
                ding: {
                  command: process.execPath,
                  args: [binPath, "mcp"],
                },
              },
            },
            null,
            2,
          )}\n`,
        );
        return EXIT_APPROVED;
      }
    }
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  if (interrupted) {
    process.stderr.write("\nPairing canceled.\n");
    return EXIT_CANCELED;
  }
  process.stderr.write("Timed out waiting for pairing.\n");
  return EXIT_ERROR;
}

async function cmdNotify(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      body: { type: "string" },
      severity: { type: "string", default: "info" },
      diff: { type: "boolean", default: false },
      "context-file": { type: "string" },
      "context-command": { type: "string" },
      stdin: { type: "boolean", default: false },
      "idempotency-key": { type: "string" },
      url: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });

  const title = positionals.join(" ").trim();
  if (!title) {
    process.stderr.write("Usage: ding notify <title> [--body ...] [--severity info|warn|error]\n");
    return EXIT_ERROR;
  }

  const rawSeverity = values.severity ?? "info";
  if (rawSeverity !== "info" && rawSeverity !== "warn" && rawSeverity !== "error") {
    process.stderr.write(`Invalid --severity "${rawSeverity}". Expected one of: info, warn, error.\n`);
    return EXIT_ERROR;
  }

  const cfg = resolveRuntimeConfig({ url: values.url });
  if (!cfg.token) {
    process.stderr.write("Not configured. Run `ding init` or set DING_TOKEN.\n");
    return EXIT_ERROR;
  }

  const context = await collectContext({
    diff: values.diff,
    contextFile: values["context-file"],
    contextCommand: values["context-command"],
    stdin: values.stdin,
  });

  const client = new DingClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  const res = await client.notify({
    title,
    body: values.body,
    severity: rawSeverity,
    context,
    idempotencyKey: values["idempotency-key"],
    source: detectSourceMeta("cli"),
  });

  if (values.json) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else {
    process.stdout.write(
      `Sent ${res.id} (Web Push: ${res.channels.webPush.sent}, Slack: ${res.channels.slack.sent})\n`,
    );
  }
  return EXIT_APPROVED;
}

async function cmdGate(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      body: { type: "string" },
      options: { type: "string" },
      timeout: { type: "string", default: "10m" },
      "on-timeout": { type: "string", default: "deny" },
      "no-reply": { type: "boolean", default: false },
      diff: { type: "boolean", default: false },
      "context-file": { type: "string" },
      "context-command": { type: "string" },
      stdin: { type: "boolean", default: false },
      "idempotency-key": { type: "string" },
      "print-card-url": { type: "boolean", default: false },
      url: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });

  const title = positionals.join(" ").trim();
  if (!title) {
    process.stderr.write('Usage: ding gate "<title>" [--options Approve,Deny] [--timeout 10m] [--diff]\n');
    return EXIT_ERROR;
  }

  const rawOnTimeout = values["on-timeout"] ?? "deny";
  if (rawOnTimeout !== "deny" && rawOnTimeout !== "expire") {
    process.stderr.write(`Invalid --on-timeout "${rawOnTimeout}". Expected one of: deny, expire.\n`);
    return EXIT_ERROR;
  }

  const cfg = resolveRuntimeConfig({ url: values.url });
  if (!cfg.token) {
    process.stderr.write("Not configured. Run `ding init` or set DING_TOKEN.\n");
    return EXIT_ERROR;
  }

  const options = values.options ? parseOptionsFlag(values.options) : undefined;
  const timeoutSeconds = parseDurationSeconds(values.timeout ?? "10m");
  const context = await collectContext({
    diff: values.diff,
    contextFile: values["context-file"],
    contextCommand: values["context-command"],
    stdin: values.stdin,
  });

  const client = new DingClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  const created = await client.createGate({
    title,
    body: values.body,
    context,
    options,
    allowReply: !values["no-reply"],
    timeoutSeconds,
    onTimeout: rawOnTimeout,
    idempotencyKey: values["idempotency-key"],
    source: detectSourceMeta("cli"),
  });

  if (!values.json) {
    process.stderr.write(`Gate ${created.gate.id} waiting (timeout ${timeoutSeconds}s)...\n`);
    if (process.stderr.isTTY || values["print-card-url"]) {
      process.stderr.write(`Card: ${created.cardUrl}\n`);
    } else {
      const safeBase = created.cardUrl.split("#")[0] ?? created.cardUrl;
      process.stderr.write(`Card: ${safeBase} (token redacted in non-TTY logs; open via Push/Slack or pass --print-card-url)\n`);
    }
  }

  if (created.gate.status !== "pending") {
    if (values.json) process.stdout.write(`${JSON.stringify(created.gate, null, 2)}\n`);
    return exitCodeForGate(created.gate);
  }

  const abortController = new AbortController();
  let interrupted = false;
  const onSignal = () => {
    if (interrupted) return;
    interrupted = true;
    abortController.abort();
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    const finalGate = await client.waitForGate(created.gate.id, {
      waitToken: created.waitToken || undefined,
      signal: abortController.signal,
    });

    if (values.json) {
      process.stdout.write(`${JSON.stringify(finalGate, null, 2)}\n`);
    } else if (finalGate.status === "resolved" && finalGate.decision) {
      const label = finalGate.decision.optionLabel ?? finalGate.decision.optionId ?? "resolved";
      process.stdout.write(finalGate.decision.reply ? `${label}: ${finalGate.decision.reply}\n` : `${label}\n`);
    } else {
      process.stderr.write(`Gate ${finalGate.id}: ${finalGate.status}\n`);
    }
    return interrupted ? EXIT_CANCELED : exitCodeForGate(finalGate);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

async function cmdCancel(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { url: { type: "string" }, json: { type: "boolean", default: false } },
  });
  const gateId = positionals[0];
  if (!gateId) {
    process.stderr.write("Usage: ding cancel <gate-id>\n");
    return EXIT_ERROR;
  }
  const cfg = resolveRuntimeConfig({ url: values.url });
  if (!cfg.token) {
    process.stderr.write("Not configured. Run `ding init` or set DING_TOKEN.\n");
    return EXIT_ERROR;
  }
  const client = new DingClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  const gate = await client.cancelGate(gateId);
  if (values.json) {
    process.stdout.write(`${JSON.stringify(gate, null, 2)}\n`);
  } else {
    process.stdout.write(`Gate ${gate.id}: ${gate.status}\n`);
  }
  return EXIT_APPROVED;
}

async function cmdHistory(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { url: { type: "string" }, json: { type: "boolean", default: false } },
  });
  const cfg = resolveRuntimeConfig({ url: values.url });
  if (!cfg.token) {
    process.stderr.write("Not configured. Run `ding init` or set DING_TOKEN.\n");
    return EXIT_ERROR;
  }
  const client = new DingClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  const data = await client.listInbox();
  if (values.json) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else {
    for (const item of data.items.slice(0, 20)) {
      process.stdout.write(`${item.createdAt}  [${item.status}]  ${item.id}  ${item.title}\n`);
    }
  }
  return EXIT_APPROVED;
}

export async function runCli(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
    process.stdout.write(HELP_TEXT);
    return EXIT_APPROVED;
  }
  if (cmd === "-v" || cmd === "--version" || cmd === "version") {
    process.stdout.write(`${CLI_VERSION}\n`);
    return EXIT_APPROVED;
  }

  try {
    if (cmd === "init") return await cmdInit(rest);
    if (cmd === "notify") return await cmdNotify(rest);
    if (cmd === "gate") return await cmdGate(rest);
    if (cmd === "cancel") return await cmdCancel(rest);
    if (cmd === "history") return await cmdHistory(rest);
    if (cmd === "vapid-keygen") return await cmdVapidKeygen();
    if (cmd === "mcp") {
      const { values } = parseArgs({
        args: rest,
        options: { url: { type: "string" }, agent: { type: "string" } },
        strict: false,
      });
      await runMcpServer({
        url: typeof values.url === "string" ? values.url : undefined,
        agent: typeof values.agent === "string" ? values.agent : undefined,
      });
      return EXIT_APPROVED;
    }
    process.stderr.write(`Unknown command: ${cmd}\nRun \`ding --help\` for usage.\n`);
    return EXIT_ERROR;
  } catch (err) {
    if (err instanceof DingApiError) {
      process.stderr.write(`ding error (${err.status} ${err.code}): ${err.message}\n`);
    } else {
      process.stderr.write(`ding error: ${err instanceof Error ? err.message : String(err)}\n`);
    }
    return EXIT_ERROR;
  }
}
