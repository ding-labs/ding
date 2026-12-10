import {
  GateStateSchema,
  InboxSummarySchema,
  type CreateGateResponse,
  type GateRequest,
  type GateState,
  type InboxSummary,
  type NotifyRequest,
  type NotifyResponse,
} from "./schema.js";
import { scrubText } from "./scrub.js";

export interface DingClientOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}

export interface WaitOptions {
  waitToken?: string;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  onProgress?: (elapsedSeconds: number) => void;
}

export class DingApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "DingApiError";
    this.status = status;
    this.code = code;
  }
}

function scrubInputFields<
  T extends {
    title: string;
    body?: string;
    context?: {
      kind?: "diff" | "command" | "log" | "json" | "text";
      label?: string;
      content: string;
      scrubbedCount?: number;
      truncated?: boolean;
    };
  },
>(input: T): T {
  const titleRes = scrubText(input.title, 280);
  const bodyRes = input.body !== undefined ? scrubText(input.body, 4_096) : undefined;
  const ctxRes = input.context ? scrubText(input.context.content) : undefined;

  return {
    ...input,
    title: titleRes.text.slice(0, 140),
    ...(bodyRes ? { body: bodyRes.text } : {}),
    ...(input.context && ctxRes
      ? {
          context: {
            ...input.context,
            content: ctxRes.text,
            scrubbedCount:
              (input.context.scrubbedCount ?? 0) +
              titleRes.scrubbedCount +
              (bodyRes?.scrubbedCount ?? 0) +
              ctxRes.scrubbedCount,
            truncated: Boolean(input.context.truncated || ctxRes.truncated),
          },
        }
      : {}),
  };
}

export class DingClient {
  readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: DingClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.token = opts.token.trim();
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new DingApiError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? `Request failed with HTTP ${res.status}`,
      );
    }
    return parsed as T;
  }

  async notify(input: NotifyRequest): Promise<NotifyResponse> {
    const scrubbed = scrubInputFields(input);
    return this.requestJson<NotifyResponse>("/v1/notify", {
      method: "POST",
      body: JSON.stringify(scrubbed),
    });
  }

  async createGate(input: GateRequest): Promise<CreateGateResponse> {
    const scrubbed = scrubInputFields(input);
    return this.requestJson<CreateGateResponse>("/v1/gates", {
      method: "POST",
      body: JSON.stringify(scrubbed),
    });
  }

  async getGate(gateId: string): Promise<GateState> {
    const data = await this.requestJson<{ gate: GateState }>(`/v1/gates/${encodeURIComponent(gateId)}`);
    return GateStateSchema.parse(data.gate);
  }

  async cancelGate(gateId: string): Promise<GateState> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const data = await this.requestJson<{ gate: GateState }>(`/v1/gates/${encodeURIComponent(gateId)}/cancel`, {
        method: "POST",
        signal: controller.signal,
      });
      return GateStateSchema.parse(data.gate);
    } finally {
      clearTimeout(timer);
    }
  }

  async listInbox(): Promise<InboxSummary> {
    const raw = await this.requestJson<unknown>("/v1/inbox");
    return InboxSummarySchema.parse(raw);
  }

  async waitForGate(gateId: string, opts: WaitOptions = {}): Promise<GateState> {
    const startedAt = Date.now();
    const pollIntervalMs = opts.pollIntervalMs ?? 2_500;

    let progressTimer: ReturnType<typeof setInterval> | undefined;
    if (opts.onProgress) {
      progressTimer = setInterval(() => {
        opts.onProgress?.(Math.floor((Date.now() - startedAt) / 1000));
      }, 15_000);
    }

    let wsConsecutiveFailures = 0;

    try {
      while (true) {
        if (opts.signal?.aborted) {
          return this.bestEffortCancel(gateId);
        }

        // Prefer Hibernatable WebSocket with reconnect backoff; only degrade to polling
        // if WebSocket is unavailable or fails 3 consecutive times without ever opening.
        if (opts.waitToken && typeof WebSocket !== "undefined" && wsConsecutiveFailures < 3) {
          const wsOutcome = await this.tryWebSocketWait(gateId, opts.waitToken, opts.signal);
          if (wsOutcome.gate) return wsOutcome.gate;
          if (opts.signal?.aborted) {
            return this.bestEffortCancel(gateId);
          }
          if (wsOutcome.everOpened) {
            wsConsecutiveFailures = 0;
          } else {
            wsConsecutiveFailures++;
          }
        }

        // Check gate state via HTTP after any WS drop or while in poll fallback
        try {
          const gate = await this.getGate(gateId);
          if (gate.status !== "pending") {
            return gate;
          }
        } catch (err) {
          if (err instanceof DingApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
            throw err;
          }
        }

        const backoff =
          wsConsecutiveFailures > 0 && wsConsecutiveFailures < 3
            ? Math.min(10_000, 1_000 * 2 ** (wsConsecutiveFailures - 1))
            : pollIntervalMs;
        await sleep(backoff, opts.signal);
      }
    } finally {
      if (progressTimer) clearInterval(progressTimer);
    }
  }

  private async bestEffortCancel(gateId: string): Promise<GateState> {
    try {
      return await this.cancelGate(gateId);
    } catch {
      return {
        id: gateId,
        workspaceId: "",
        mode: "gate",
        title: "",
        options: [],
        allowReply: true,
        onTimeout: "deny",
        status: "canceled",
        createdAt: new Date().toISOString(),
        timeoutAt: new Date().toISOString(),
      };
    }
  }

  async gate(input: GateRequest, opts: Omit<WaitOptions, "waitToken"> = {}): Promise<GateState> {
    const created = await this.createGate(input);
    if (created.gate.status !== "pending") {
      return created.gate;
    }
    return this.waitForGate(created.gate.id, { ...opts, waitToken: created.waitToken || undefined });
  }

  private tryWebSocketWait(
    gateId: string,
    waitToken: string,
    signal?: AbortSignal,
  ): Promise<{ gate: GateState | null; everOpened: boolean }> {
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve({ gate: null, everOpened: false });
        return;
      }
      const wsBase = this.baseUrl.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");
      const url = `${wsBase}/v1/gates/${encodeURIComponent(gateId)}/wait`;

      let settled = false;
      let everOpened = false;
      let pingTimer: ReturnType<typeof setInterval> | undefined;
      let ws: WebSocket;

      const done = (gate: GateState | null) => {
        if (settled) return;
        settled = true;
        if (pingTimer) clearInterval(pingTimer);
        signal?.removeEventListener("abort", onAbort);
        try {
          if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
            ws.close(1000, "done");
          }
        } catch {
          // ignore close race
        }
        resolve({ gate, everOpened });
      };

      const onAbort = () => done(null);
      signal?.addEventListener("abort", onAbort, { once: true });

      try {
        ws = new WebSocket(url, ["ding-v1", `ding-auth.${waitToken}`]);
      } catch {
        done(null);
        return;
      }

      ws.addEventListener("open", () => {
        everOpened = true;
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send("ping");
            } catch {
              done(null);
            }
          }
        }, 25_000);
      });

      ws.addEventListener("message", (event) => {
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw || raw === "pong") return;
        try {
          const msg = JSON.parse(raw) as { type?: string; gate?: GateState };
          if (msg.type === "gate_update" && msg.gate) {
            const parsed = GateStateSchema.parse(msg.gate);
            if (parsed.status !== "pending") {
              done(parsed);
            }
          }
        } catch {
          // ignore malformed keepalive
        }
      });

      ws.addEventListener("error", () => done(null));
      ws.addEventListener("close", () => done(null));
    });
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
