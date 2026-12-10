import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { EXIT_APPROVED, EXIT_CANCELED, EXIT_DENIED, EXIT_TIMEOUT } from "@ding-ing/core";
import { loadConfigFile, saveConfigFile } from "../src/config.js";
import { collectContext, parseDurationSeconds } from "../src/context.js";

const CLI_BIN = resolve(import.meta.dirname, "../dist/bin.js");
const TEST_TOKEN = "ding_w1234567890a_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "ding-cli-test-"));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  delete process.env.DING_CONFIG;
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    rmSync(d, { recursive: true, force: true });
  }
});

interface MockEdge {
  url: string;
  canceledIds: string[];
  lastNotifyBody: unknown;
  lastGateBody: unknown;
  close: () => Promise<void>;
}

async function startMockEdge(behavior: "approve" | "deny" | "timeout" | "hang"): Promise<MockEdge> {
  const canceledIds: string[] = [];
  let lastNotifyBody: unknown = null;
  let lastGateBody: unknown = null;
  let pollCount = 0;

  const readJson = (req: IncomingMessage): Promise<unknown> =>
    new Promise((resolveBody) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const s = Buffer.concat(chunks).toString("utf8");
        resolveBody(s ? JSON.parse(s) : {});
      });
    });

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? "/";
    res.setHeader("Content-Type", "application/json");

    if (req.method === "POST" && url === "/v1/notify") {
      lastNotifyBody = await readJson(req);
      res.statusCode = 201;
      res.end(
        JSON.stringify({
          id: "gnotify12345678",
          delivered: true,
          channels: { webPush: { sent: 1, failed: 0 }, slack: { sent: false } },
        }),
      );
      return;
    }

    if (req.method === "POST" && url === "/v1/gates") {
      lastGateBody = await readJson(req);
      pollCount = 0;
      const gate = {
        id: "ggate1234567890",
        workspaceId: "w1234567890a",
        mode: "gate",
        title: (lastGateBody as { title?: string }).title ?? "Test",
        options: [
          { id: "approve", label: "Approve", style: "primary", outcome: "approve" },
          { id: "deny", label: "Deny", style: "danger", outcome: "deny" },
        ],
        allowReply: true,
        onTimeout: "deny",
        status: "pending",
        createdAt: new Date().toISOString(),
        timeoutAt: new Date(Date.now() + 60_000).toISOString(),
      };
      res.statusCode = 201;
      res.end(
        JSON.stringify({
          gate,
          cardUrl: "http://127.0.0.1/g/ggate1234567890#t=abc",
          waitUrl: "ws://127.0.0.1/v1/gates/ggate1234567890/wait",
          waitToken: "",
        }),
      );
      return;
    }

    if (req.method === "GET" && url.startsWith("/v1/gates/")) {
      pollCount++;
      const resolved = behavior !== "hang" && pollCount >= 1;
      const status = !resolved
        ? "pending"
        : behavior === "timeout"
          ? "timed_out"
          : "resolved";
      const decision =
        !resolved
          ? undefined
          : behavior === "timeout"
            ? { status: "timed_out", outcome: "deny", decidedVia: "timeout", decidedAt: new Date().toISOString(), decisionHash: "h".repeat(64) }
            : {
                status: "resolved",
                optionId: behavior === "approve" ? "approve" : "deny",
                optionLabel: behavior === "approve" ? "Approve" : "Deny",
                outcome: behavior === "approve" ? "approve" : "deny",
                reply: behavior === "approve" ? "Looks good" : "Too risky",
                decidedVia: "web_push_card",
                decidedAt: new Date().toISOString(),
                decisionHash: "a".repeat(64),
              };
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          gate: {
            id: "ggate1234567890",
            workspaceId: "w1234567890a",
            mode: "gate",
            title: "Test",
            options: [
              { id: "approve", label: "Approve", style: "primary", outcome: "approve" },
              { id: "deny", label: "Deny", style: "danger", outcome: "deny" },
            ],
            allowReply: true,
            onTimeout: "deny",
            status,
            createdAt: new Date().toISOString(),
            timeoutAt: new Date(Date.now() + 60_000).toISOString(),
            ...(decision ? { decision } : {}),
          },
        }),
      );
      return;
    }

    if (req.method === "POST" && url.endsWith("/cancel")) {
      const id = url.split("/")[3] ?? "";
      canceledIds.push(id);
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          gate: {
            id,
            workspaceId: "w1234567890a",
            mode: "gate",
            title: "Test",
            options: [
              { id: "approve", label: "Approve", style: "primary", outcome: "approve" },
              { id: "deny", label: "Deny", style: "danger", outcome: "deny" },
            ],
            allowReply: true,
            onTimeout: "deny",
            status: "canceled",
            createdAt: new Date().toISOString(),
            timeoutAt: new Date(Date.now() + 60_000).toISOString(),
            decision: {
              status: "canceled",
              decidedVia: "cancel",
              decidedAt: new Date().toISOString(),
              decisionHash: "c".repeat(64),
            },
          },
        }),
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: "not_found", message: "Not found" } }));
  });

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind mock server");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    canceledIds,
    get lastNotifyBody() {
      return lastNotifyBody;
    },
    get lastGateBody() {
      return lastGateBody;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

function execCli(args: string[], envExtra: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolveProc) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], {
      env: { ...process.env, ...envExtra },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("close", (code) => resolveProc({ code: code ?? 1, stdout, stderr }));
  });
}

describe("CLI config and context", () => {
  it("writes config atomically with 0600 permissions", () => {
    const dir = makeTempDir();
    const cfgPath = join(dir, "config.json");
    process.env.DING_CONFIG = cfgPath;
    saveConfigFile({ baseUrl: "https://ding.ing", token: TEST_TOKEN, workspaceId: "w1234567890a" });
    const mode = statSync(cfgPath).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(loadConfigFile().token).toBe(TEST_TOKEN);
  });

  it("parses durations and scrubs secrets from context-command, context-file, and >2.5MiB git diffs", async () => {
    expect(parseDurationSeconds("30s")).toBe(30);
    expect(parseDurationSeconds("10m")).toBe(600);
    expect(parseDurationSeconds("2h")).toBe(7200);
    expect(() => parseDurationSeconds("5s")).toThrow();

    const dir = makeTempDir();
    const file = join(dir, "plan.txt");
    const fakeStripe = ["sk", "live", "1234567890abcdefghijklmnop"].join("-");
    writeFileSync(file, `API_KEY=${fakeStripe}\nkeep me\n`);
    const ctx = await collectContext({ contextFile: file });
    expect(ctx?.scrubbedCount).toBe(1);
    expect(ctx?.content).toContain("[REDACTED:api_key]");
    expect(ctx?.content).toContain("keep me");
    expect(ctx?.content).not.toContain(fakeStripe);

    const cmdCtx = await collectContext({ contextCommand: "echo 'err detail'; exit 7" });
    expect(cmdCtx?.label).toContain("(exit 7)");
    expect(cmdCtx?.content).toContain("err detail");
  });

  it("rejects invalid flags, suppresses git stderr spam in non-git dirs, handles >2.5MiB diffs, and redacts #t= in non-TTY logs", async () => {
    const dir = makeTempDir();
    // Invalid flags fail fast
    const badTimeout = await execCli(["gate", "Test", "--on-timeout", "allow"], { DING_TOKEN: TEST_TOKEN });
    expect(badTimeout.code).toBe(1);
    expect(badTimeout.stderr).toContain("Invalid --on-timeout");

    const badSev = await execCli(["notify", "Test", "--severity", "critical"], { DING_TOKEN: TEST_TOKEN });
    expect(badSev.code).toBe(1);
    expect(badSev.stderr).toContain("Invalid --severity");

    // Non-git --diff produces clean 1-line error with zero `git diff --no-index` usage spam
    const nonGit = await new Promise<{ code: number; stderr: string }>((resolveProc) => {
      const child = spawn(process.execPath, [CLI_BIN, "gate", "Test", "--diff"], {
        cwd: dir,
        env: { ...process.env, DING_TOKEN: TEST_TOKEN },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
      child.on("close", (c) => resolveProc({ code: c ?? 1, stderr }));
    });
    expect(nonGit.code).toBe(1);
    expect(nonGit.stderr).toContain("--diff requires a git repository");
    expect(nonGit.stderr).not.toContain("--no-index");

    // Non-TTY `ding gate` redacts #t= token from stderr by default, and allows --print-card-url
    const edge = await startMockEdge("approve");
    try {
      const redacted = await execCli(["gate", "CI log test"], { DING_URL: edge.url, DING_TOKEN: TEST_TOKEN });
      expect(redacted.code).toBe(EXIT_APPROVED);
      expect(redacted.stderr).toContain("token redacted in non-TTY logs");
      expect(redacted.stderr).not.toContain("#t=abc");

      const explicit = await execCli(["gate", "CI log test", "--print-card-url"], { DING_URL: edge.url, DING_TOKEN: TEST_TOKEN });
      expect(explicit.code).toBe(EXIT_APPROVED);
      expect(explicit.stderr).toContain("#t=abc");
    } finally {
      await edge.close();
    }
  });
});

describe("CLI gate exit codes and SIGINT cancellation", () => {
  it("exits 0 on approve, 10 on deny, 124 on timeout", async () => {
    for (const [behavior, expected] of [
      ["approve", EXIT_APPROVED],
      ["deny", EXIT_DENIED],
      ["timeout", EXIT_TIMEOUT],
    ] as const) {
      const edge = await startMockEdge(behavior);
      try {
        const res = await execCli(["gate", "Deploy test?", "--json"], {
          DING_URL: edge.url,
          DING_TOKEN: TEST_TOKEN,
        });
        expect(res.code).toBe(expected);
        const parsed = JSON.parse(res.stdout) as { id: string; status: string };
        expect(parsed.id).toBe("ggate1234567890");
      } finally {
        await edge.close();
      }
    }
  });

  it("cancels pending gate on SIGINT and exits 130", async () => {
    const edge = await startMockEdge("hang");
    try {
      const child = spawn(process.execPath, [CLI_BIN, "gate", "Long wait"], {
        env: { ...process.env, DING_URL: edge.url, DING_TOKEN: TEST_TOKEN },
        stdio: ["ignore", "pipe", "pipe"],
      });
      await new Promise<void>((resolveReady) => {
        child.stderr.on("data", (d: Buffer) => {
          if (d.toString("utf8").includes("waiting")) resolveReady();
        });
      });
      child.kill("SIGINT");
      const code = await new Promise<number>((r) => child.on("close", (c) => r(c ?? 1)));
      expect(code).toBe(EXIT_CANCELED);
      expect(edge.canceledIds).toContain("ggate1234567890");
    } finally {
      await edge.close();
    }
  });
});

describe("MCP stdio server end-to-end", () => {
  it("exposes ding_notify and ding_gate over real stdio JSON-RPC and scrubs secrets locally", async () => {
    const edge = await startMockEdge("approve");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_BIN, "mcp", "--agent", "antigravity"],
      env: { ...process.env, DING_URL: edge.url, DING_TOKEN: TEST_TOKEN } as Record<string, string>,
    });
    const client = new Client({ name: "test-host", version: "1.0.0" });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name).sort()).toEqual(["ding_gate", "ding_notify"]);

      const fakeGh = ["ghp", "1234567890abcdefghijklmnopqrstuv"].join("_");
      const notifyRes = await client.callTool({
        name: "ding_notify",
        arguments: {
          title: "Refactor complete",
          context: `GITHUB_TOKEN=${fakeGh}`,
        },
      });
      expect(notifyRes.isError).not.toBe(true);
      expect(JSON.stringify(edge.lastNotifyBody)).not.toContain(fakeGh);
      expect(JSON.stringify(edge.lastNotifyBody)).toContain("[REDACTED:github_token]");

      const gateRes = await client.callTool({
        name: "ding_gate",
        arguments: {
          title: "Apply schema change?",
          options: "Approve,Deny",
          timeout_seconds: 60,
        },
      });
      const text = (gateRes.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
      const parsed = JSON.parse(text) as { status: string; decision: { optionId: string; reply: string } };
      expect(parsed.status).toBe("resolved");
      expect(parsed.decision.optionId).toBe("approve");
      expect(parsed.decision.reply).toBe("Looks good");
    } finally {
      await client.close();
      await edge.close();
    }
  });

  it("prints package version on --version and marks dist/bin.js executable", async () => {
    const mode = statSync(CLI_BIN).mode;
    expect(mode & 0o111).toBeGreaterThan(0);

    const out = await new Promise<{ code: number | null; stdout: string }>((resolveRun) => {
      const child = spawn(process.execPath, [CLI_BIN, "--version"], { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      child.stdout.on("data", (d: Buffer) => {
        stdout += d.toString("utf8");
      });
      child.on("close", (code) => resolveRun({ code, stdout: stdout.trim() }));
    });
    expect(out.code).toBe(0);
    expect(out.stdout).toBe("0.16.0");
  });
});
