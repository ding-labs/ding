import { execFileSync, spawn } from "node:child_process";
import { closeSync, openSync, readSync } from "node:fs";
import { basename } from "node:path";
import { MAX_CONTEXT_BYTES, scrubText, type ContextBlock, type SourceMeta } from "@ding-ing/core";

const MAX_READ_BYTES = 65_536;

export function parseDurationSeconds(raw: string): number {
  const trimmed = raw.trim().toLowerCase();
  const match = /^(\d+)(s|m|h)?$/.exec(trimmed);
  if (!match || !match[1]) {
    throw new Error(`Invalid duration "${raw}". Use e.g. 30s, 10m, 1h, or seconds.`);
  }
  const n = Number(match[1]);
  const unit = match[2] ?? "s";
  const mult = unit === "h" ? 3600 : unit === "m" ? 60 : 1;
  const total = n * mult;
  if (total < 10 || total > 86_400) {
    throw new Error("Timeout must be between 10s and 24h (86400s)");
  }
  return total;
}

function readBoundedFile(path: string, maxBytes = MAX_READ_BYTES): { text: string; hitCap: boolean } {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total < maxBytes + 1) {
      const n = readSync(fd, buf, total, maxBytes + 1 - total, null);
      if (n <= 0) break;
      total += n;
    }
    const hitCap = total > maxBytes;
    return { text: buf.subarray(0, Math.min(total, maxBytes)).toString("utf8"), hitCap };
  } finally {
    closeSync(fd);
  }
}

async function readBoundedStdin(maxBytes = MAX_READ_BYTES): Promise<{ text: string; hitCap: boolean }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let hitCap = false;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
      process.stdin.off("error", onErr);
      resolve({ text: Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"), hitCap });
    };

    const onData = (chunk: Buffer | string) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      total += buf.byteLength;
      chunks.push(buf);
      if (total > maxBytes) {
        hitCap = true;
        process.stdin.pause();
        finish();
      }
    };
    const onEnd = () => finish();
    const onErr = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    process.stdin.on("data", onData);
    process.stdin.on("end", onEnd);
    process.stdin.on("error", onErr);
  });
}

async function runBoundedCommand(
  cmd: string,
  args: string[],
  opts: { captureStderr?: boolean; maxBytes?: number; timeoutMs?: number } = {},
): Promise<{ output: string; status: number | null; hitCap: boolean }> {
  const maxBytes = opts.maxBytes ?? MAX_READ_BYTES;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let total = 0;
    let hitCap = false;
    let settled = false;

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, timeoutMs);

    const pushChunk = (buf: Buffer) => {
      if (hitCap) return;
      total += buf.byteLength;
      chunks.push(buf);
      if (total > maxBytes) {
        hitCap = true;
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
    };

    child.stdout.on("data", (d: Buffer) => pushChunk(d));
    if (opts.captureStderr) {
      child.stderr.on("data", (d: Buffer) => pushChunk(d));
    } else {
      child.stderr.resume();
    }

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        output: Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"),
        status: code,
        hitCap,
      });
    });
  });
}

function isInsideGitWorkTree(): boolean {
  try {
    const out = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out === "true";
  } catch {
    return false;
  }
}

export async function collectContext(opts: {
  diff?: boolean;
  contextFile?: string;
  contextCommand?: string;
  stdin?: boolean;
}): Promise<ContextBlock | undefined> {
  if (opts.diff) {
    if (!isInsideGitWorkTree()) {
      throw new Error("--diff requires a git repository with git available in PATH");
    }
    let label = "git diff --staged";
    let res = await runBoundedCommand("git", ["diff", "--staged"], { captureStderr: false });
    if (!res.output.trim()) {
      label = "git diff";
      res = await runBoundedCommand("git", ["diff"], { captureStderr: false });
    }
    if (!res.output.trim()) {
      return { kind: "diff", label, content: "(no working tree changes)" };
    }
    const scrubbed = scrubText(res.output, MAX_CONTEXT_BYTES);
    return {
      kind: "diff",
      label,
      content: scrubbed.text,
      scrubbedCount: scrubbed.scrubbedCount,
      truncated: scrubbed.truncated || res.hitCap,
    };
  }

  if (opts.contextFile) {
    const { text, hitCap } = readBoundedFile(opts.contextFile);
    const scrubbed = scrubText(text, MAX_CONTEXT_BYTES);
    return {
      kind: opts.contextFile.endsWith(".diff") || opts.contextFile.endsWith(".patch") ? "diff" : "text",
      label: opts.contextFile,
      content: scrubbed.text,
      scrubbedCount: scrubbed.scrubbedCount,
      truncated: scrubbed.truncated || hitCap,
    };
  }

  if (opts.contextCommand) {
    const res = await runBoundedCommand("sh", ["-c", opts.contextCommand], { captureStderr: true });
    const exitNote = typeof res.status === "number" ? ` (exit ${res.status})` : "";
    const scrubbed = scrubText(res.output.trim() || "(no output)", MAX_CONTEXT_BYTES);
    return {
      kind: "command",
      label: `${opts.contextCommand.slice(0, 96)}${exitNote}`,
      content: scrubbed.text,
      scrubbedCount: scrubbed.scrubbedCount,
      truncated: scrubbed.truncated || res.hitCap,
    };
  }

  if (opts.stdin) {
    if (process.stdin.isTTY) {
      throw new Error("--stdin requires piped input (stdin is a TTY)");
    }
    const { text, hitCap } = await readBoundedStdin();
    const scrubbed = scrubText(text, MAX_CONTEXT_BYTES);
    return {
      kind: "text",
      label: "stdin",
      content: scrubbed.text,
      scrubbedCount: scrubbed.scrubbedCount,
      truncated: scrubbed.truncated || hitCap,
    };
  }

  return undefined;
}

export function detectSourceMeta(kind: SourceMeta["kind"], agent?: string): SourceMeta {
  const ghRepo = process.env.GITHUB_REPOSITORY;
  const ghRef = process.env.GITHUB_REF_NAME;
  const ghRun =
    process.env.GITHUB_SERVER_URL && ghRepo && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${ghRepo}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined;

  if (ghRepo) {
    return {
      kind: kind === "cli" ? "github-action" : kind,
      ...(agent ? { agent } : {}),
      repo: ghRepo,
      ...(ghRef ? { ref: ghRef } : {}),
      ...(ghRun ? { runUrl: ghRun } : {}),
    };
  }

  let repo: string | undefined;
  let ref: string | undefined;
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    repo = basename(top);
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    ref =
      branch === "HEAD"
        ? execFileSync("git", ["rev-parse", "--short", "HEAD"], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          }).trim()
        : branch;
  } catch {
    // Non-git directory: omit repo/ref cleanly
  }

  return {
    kind,
    ...(agent ? { agent } : {}),
    ...(repo ? { repo } : {}),
    ...(ref ? { ref } : {}),
  };
}
