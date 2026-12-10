import { DurableObject } from "cloudflare:workers";
import {
  sha256Hex,
  signDecision,
  timingSafeEqualStrings,
  type DecidedVia,
  type DecisionReceipt,
  type GateState,
} from "@ding-ing/core";
import { updateSlackGateMessage } from "./slack.js";

type StoredGateRow = {
  data_json: string;
  request_digest: string;
  action_token_hash: string;
  wait_token_hash: string;
  wait_token_hashes_json: string | null;
  signing_secret: string;
  slack_channel: string | null;
  slack_ts: string | null;
};

export interface SlackMessageRef {
  channel: string;
  ts: string;
}

export class GateDO extends DurableObject<Env> {
  private schemaReady = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keepalive pings without waking the Durable Object from hibernation.
    // Intentionally perform ZERO SQLite writes here so 404 probes do not persist empty DOs.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private hasSchema(): boolean {
    if (this.schemaReady) return true;
    const row = this.ctx.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'gate_state'")
      .toArray()[0];
    if (row) {
      this.schemaReady = true;
      return true;
    }
    return false;
  }

  private ensureSchema(): void {
    if (this.schemaReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS gate_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data_json TEXT NOT NULL,
        request_digest TEXT NOT NULL,
        action_token_hash TEXT NOT NULL,
        wait_token_hash TEXT NOT NULL,
        wait_token_hashes_json TEXT,
        signing_secret TEXT NOT NULL,
        slack_channel TEXT,
        slack_ts TEXT
      );
    `);
    try {
      this.ctx.storage.sql.exec("ALTER TABLE gate_state ADD COLUMN wait_token_hashes_json TEXT");
    } catch {
      // Column already exists
    }
    this.schemaReady = true;
  }

  private loadRow(): StoredGateRow | null {
    if (!this.hasSchema()) return null;
    try {
      return (
        this.ctx.storage.sql
          .exec<StoredGateRow>("SELECT * FROM gate_state WHERE id = 1")
          .toArray()[0] ?? null
      );
    } catch {
      return null;
    }
  }

  private broadcastAndClose(gate: GateState): void {
    const payload = JSON.stringify({ type: "gate_update", gate });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
        ws.close(1000, gate.status);
      } catch {
        // Ignore already-closed client sockets
      }
    }
  }

  async initGate(params: {
    gate: GateState;
    requestDigest: string;
    actionTokenHash: string;
    waitTokenHash: string;
    signingSecret: string;
    timeoutAtMs: number;
  }): Promise<GateState> {
    this.ensureSchema();
    const existing = this.loadRow();
    if (existing) {
      return JSON.parse(existing.data_json) as GateState;
    }

    this.ctx.storage.sql.exec(
      `INSERT INTO gate_state (id, data_json, request_digest, action_token_hash, wait_token_hash, wait_token_hashes_json, signing_secret)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
      JSON.stringify(params.gate),
      params.requestDigest,
      params.actionTokenHash,
      params.waitTokenHash,
      JSON.stringify([params.waitTokenHash]),
      params.signingSecret,
    );
    await this.ctx.storage.setAlarm(params.timeoutAtMs);
    return params.gate;
  }

  async addWaitTokenHash(workspaceId: string, waitTokenHash: string): Promise<boolean> {
    const row = this.loadRow();
    if (!row) return false;
    const gate = JSON.parse(row.data_json) as GateState;
    if (gate.workspaceId !== workspaceId) return false;
    const existing: string[] = row.wait_token_hashes_json
      ? (JSON.parse(row.wait_token_hashes_json) as string[])
      : [row.wait_token_hash];
    const updated = [...existing.slice(-7), waitTokenHash];
    this.ensureSchema();
    this.ctx.storage.sql.exec(
      "UPDATE gate_state SET wait_token_hashes_json = ? WHERE id = 1",
      JSON.stringify(updated),
    );
    return true;
  }

  async setSlackRef(channel: string, ts: string): Promise<{ alreadyTerminal: boolean; gate: GateState | null }> {
    const row = this.loadRow();
    if (!row) return { alreadyTerminal: false, gate: null };
    this.ctx.storage.sql.exec(
      "UPDATE gate_state SET slack_channel = ?, slack_ts = ? WHERE id = 1",
      channel,
      ts,
    );
    const gate = JSON.parse(row.data_json) as GateState;
    return { alreadyTerminal: gate.status !== "pending", gate };
  }

  async getGate(auth: { workspaceId?: string; actionToken?: string }): Promise<
    { ok: true; gate: GateState } | { ok: false; status: number; code: string; message: string }
  > {
    const row = this.loadRow();
    if (!row) {
      return { ok: false, status: 404, code: "not_found", message: "Gate not found" };
    }
    const gate = JSON.parse(row.data_json) as GateState;
    if (auth.workspaceId && auth.workspaceId === gate.workspaceId) {
      return { ok: true, gate };
    }
    if (auth.actionToken) {
      const providedHash = await sha256Hex(auth.actionToken);
      if (await timingSafeEqualStrings(providedHash, row.action_token_hash)) {
        return { ok: true, gate };
      }
    }
    return { ok: false, status: 403, code: "forbidden", message: "Invalid gate credentials" };
  }

  async decide(params: {
    workspaceId?: string;
    actionToken?: string;
    optionId: string;
    reply?: string;
    decidedBy?: string;
    decidedVia: DecidedVia;
  }): Promise<
    | { ok: true; gate: GateState; slackRef: SlackMessageRef | null }
    | { ok: false; status: number; code: string; message: string; gate?: GateState }
  > {
    const initial = this.loadRow();
    if (!initial) {
      return { ok: false, status: 404, code: "not_found", message: "Gate not found" };
    }
    const initialGate = JSON.parse(initial.data_json) as GateState;

    let authorized = Boolean(params.workspaceId && params.workspaceId === initialGate.workspaceId);
    if (!authorized && params.actionToken) {
      const providedHash = await sha256Hex(params.actionToken);
      authorized = await timingSafeEqualStrings(providedHash, initial.action_token_hash);
    }
    if (!authorized) {
      return { ok: false, status: 403, code: "forbidden", message: "Invalid gate credentials" };
    }

    if (initialGate.status !== "pending") {
      return {
        ok: false,
        status: 409,
        code: "already_decided",
        message: `Gate is already ${initialGate.status}`,
        gate: initialGate,
      };
    }

    const option = initialGate.options.find((o) => o.id === params.optionId);
    if (!option) {
      return { ok: false, status: 400, code: "invalid_option", message: `Unknown option: ${params.optionId}` };
    }
    if (params.reply && !initialGate.allowReply) {
      return { ok: false, status: 400, code: "reply_disabled", message: "Replies are disabled for this gate" };
    }

    const decidedAt = new Date().toISOString();
    const trimmedReply = params.reply?.trim() || undefined;
    const decisionHash = await signDecision(initial.signing_secret, {
      gateId: initialGate.id,
      requestDigest: initial.request_digest,
      status: "resolved",
      optionId: option.id,
      reply: trimmedReply,
      decidedBy: params.decidedBy,
      decidedVia: params.decidedVia,
      decidedAt,
    });

    // Re-read synchronously immediately prior to UPDATE to prevent concurrent async races
    const fresh = this.loadRow();
    if (!fresh) {
      return { ok: false, status: 404, code: "not_found", message: "Gate not found" };
    }
    const freshGate = JSON.parse(fresh.data_json) as GateState;
    if (freshGate.status !== "pending") {
      return {
        ok: false,
        status: 409,
        code: "already_decided",
        message: `Gate is already ${freshGate.status}`,
        gate: freshGate,
      };
    }

    const decision: DecisionReceipt = {
      status: "resolved",
      optionId: option.id,
      optionLabel: option.label,
      outcome: option.outcome,
      ...(trimmedReply ? { reply: trimmedReply } : {}),
      ...(params.decidedBy ? { decidedBy: params.decidedBy } : {}),
      decidedVia: params.decidedVia,
      decidedAt,
      decisionHash,
    };

    const updatedGate: GateState = {
      ...freshGate,
      status: "resolved",
      decision,
    };

    this.ctx.storage.sql.exec("UPDATE gate_state SET data_json = ? WHERE id = 1", JSON.stringify(updatedGate));
    await this.ctx.storage.deleteAlarm();
    this.broadcastAndClose(updatedGate);

    const slackRef =
      fresh.slack_channel && fresh.slack_ts
        ? { channel: fresh.slack_channel, ts: fresh.slack_ts }
        : null;
    return { ok: true, gate: updatedGate, slackRef };
  }

  async cancel(workspaceId: string): Promise<
    | { ok: true; gate: GateState; slackRef: SlackMessageRef | null }
    | { ok: false; status: number; code: string; message: string; gate?: GateState }
  > {
    const initial = this.loadRow();
    if (!initial) {
      return { ok: false, status: 404, code: "not_found", message: "Gate not found" };
    }
    const initialGate = JSON.parse(initial.data_json) as GateState;
    if (initialGate.workspaceId !== workspaceId) {
      return { ok: false, status: 403, code: "forbidden", message: "Workspace mismatch" };
    }
    if (initialGate.status !== "pending") {
      return { ok: true, gate: initialGate, slackRef: null };
    }

    const decidedAt = new Date().toISOString();
    const decisionHash = await signDecision(initial.signing_secret, {
      gateId: initialGate.id,
      requestDigest: initial.request_digest,
      status: "canceled",
      decidedVia: "cancel",
      decidedAt,
    });

    const fresh = this.loadRow();
    if (!fresh) {
      return { ok: false, status: 404, code: "not_found", message: "Gate not found" };
    }
    const freshGate = JSON.parse(fresh.data_json) as GateState;
    if (freshGate.status !== "pending") {
      return { ok: true, gate: freshGate, slackRef: null };
    }

    const decision: DecisionReceipt = {
      status: "canceled",
      decidedVia: "cancel",
      decidedAt,
      decisionHash,
    };
    const updatedGate: GateState = { ...freshGate, status: "canceled", decision };
    this.ctx.storage.sql.exec("UPDATE gate_state SET data_json = ? WHERE id = 1", JSON.stringify(updatedGate));
    await this.ctx.storage.deleteAlarm();
    this.broadcastAndClose(updatedGate);

    const slackRef =
      fresh.slack_channel && fresh.slack_ts
        ? { channel: fresh.slack_channel, ts: fresh.slack_ts }
        : null;
    return { ok: true, gate: updatedGate, slackRef };
  }

  override async alarm(): Promise<void> {
    const initial = this.loadRow();
    if (!initial) return;
    const initialGate = JSON.parse(initial.data_json) as GateState;
    if (initialGate.status !== "pending") return;

    const decidedAt = new Date().toISOString();
    const decisionHash = await signDecision(initial.signing_secret, {
      gateId: initialGate.id,
      requestDigest: initial.request_digest,
      status: "timed_out",
      decidedVia: "timeout",
      decidedAt,
    });

    const fresh = this.loadRow();
    if (!fresh) return;
    const freshGate = JSON.parse(fresh.data_json) as GateState;
    if (freshGate.status !== "pending") return;

    const decision: DecisionReceipt = {
      status: "timed_out",
      ...(freshGate.onTimeout === "deny" ? { outcome: "deny" as const } : {}),
      decidedVia: "timeout",
      decidedAt,
      decisionHash,
    };
    const updatedGate: GateState = { ...freshGate, status: "timed_out", decision };
    this.ctx.storage.sql.exec("UPDATE gate_state SET data_json = ? WHERE id = 1", JSON.stringify(updatedGate));
    this.broadcastAndClose(updatedGate);

    const wsStub = this.env.WORKSPACE_DO.getByName(updatedGate.workspaceId);
    await wsStub.updateInboxStatus(updatedGate.id, "timed_out", decision);

    if (fresh.slack_channel && fresh.slack_ts) {
      const slack = await wsStub.getSlackConfig();
      if (slack) {
        await updateSlackGateMessage(slack.botToken, fresh.slack_channel, fresh.slack_ts, updatedGate);
      }
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }
    const row = this.loadRow();
    if (!row) {
      return new Response("Gate not found", { status: 404 });
    }
    const gate = JSON.parse(row.data_json) as GateState;

    const trustedWorkspaceId = request.headers.get("X-Ding-Workspace-Id");
    const protoHeader = request.headers.get("Sec-WebSocket-Protocol") ?? "";
    const protocols = protoHeader
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const authProto = protocols.find((p) => p.startsWith("ding-auth."));
    const waitToken = authProto ? authProto.slice("ding-auth.".length) : null;

    let authorized = Boolean(trustedWorkspaceId && trustedWorkspaceId === gate.workspaceId);
    if (!authorized && waitToken) {
      const providedHash = await sha256Hex(waitToken);
      const validHashes: string[] = row.wait_token_hashes_json
        ? (JSON.parse(row.wait_token_hashes_json) as string[])
        : [row.wait_token_hash];
      for (const h of validHashes) {
        if (await timingSafeEqualStrings(providedHash, h)) {
          authorized = true;
          break;
        }
      }
    }
    if (!authorized) {
      return new Response("Unauthorized", { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);

    if (gate.status !== "pending") {
      server.send(JSON.stringify({ type: "gate_update", gate }));
      server.close(1000, gate.status);
    }

    const headers = new Headers();
    if (protocols.includes("ding-v1")) {
      headers.set("Sec-WebSocket-Protocol", "ding-v1");
    }
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      ws.send("pong");
    }
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }
}
