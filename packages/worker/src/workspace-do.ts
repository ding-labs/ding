import { DurableObject } from "cloudflare:workers";
import {
  createApiKey,
  randomAlnum,
  randomHex,
  sha256Hex,
  timingSafeEqualStrings,
  type DecisionReceipt,
  type GateStatus,
  type InboxItemSummary,
  type InboxSummary,
  type SlackChannelConfig,
  type SourceMeta,
  type StoredKeySummary,
  type WebPushSubscription,
} from "@ding-ing/core";
import { decryptWorkspaceSecret, encryptWorkspaceSecret } from "./crypto-box.js";

const MAX_INBOX_ROWS = 500;
const PAIR_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REVOKED_KEY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface WorkspaceDispatchContext {
  workspaceId: string;
  signingSecret: string;
  subscriptions: WebPushSubscription[];
  slack: SlackChannelConfig | null;
}

export class WorkspaceDO extends DurableObject<Env> {
  private schemaReady = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Intentionally perform ZERO SQLite writes in constructor so unauthenticated 401/404
    // probes with random workspaceIds never persist empty SQLite DOs on disk.
  }

  private hasSchema(): boolean {
    if (this.schemaReady) return true;
    const row = this.ctx.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
      .toArray()[0];
    if (row) {
      this.migrateExisting();
      this.schemaReady = true;
      return true;
    }
    return false;
  }

  private migrateExisting(): void {
    try {
      this.ctx.storage.sql.exec("ALTER TABLE inbox ADD COLUMN body TEXT");
    } catch {
      // Column already exists
    }
    try {
      this.ctx.storage.sql.exec("ALTER TABLE idempotency ADD COLUMN mode TEXT NOT NULL DEFAULT 'gate'");
    } catch {
      // Column already exists
    }
  }

  private ensureSchema(): void {
    if (this.schemaReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        scope TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS web_sessions (
        token_hash TEXT PRIMARY KEY,
        device_label TEXT,
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pairings (
        code_hash TEXT PRIMARY KEY,
        poll_token_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        claimed_key TEXT,
        completed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        device_label TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS slack_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        bot_token_enc TEXT NOT NULL,
        signing_secret_enc TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS idempotency (
        key TEXT PRIMARY KEY,
        gate_id TEXT NOT NULL,
        request_digest TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'gate',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS inbox (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        severity TEXT,
        status TEXT NOT NULL,
        source_json TEXT,
        decision_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    this.migrateExisting();
    this.schemaReady = true;
  }

  private ensureMeta(workspaceId: string): string {
    this.ensureSchema();
    const existingWs = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'workspace_id'")
      .toArray()[0];
    if (!existingWs) {
      this.ctx.storage.sql.exec("INSERT INTO meta (key, value) VALUES ('workspace_id', ?)", workspaceId);
    }

    const existingSecret = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'signing_secret'")
      .toArray()[0];
    if (existingSecret) {
      return existingSecret.value;
    }
    const created = randomHex(32);
    this.ctx.storage.sql.exec("INSERT INTO meta (key, value) VALUES ('signing_secret', ?)", created);
    return created;
  }

  private getSigningSecret(): string {
    this.ensureSchema();
    const row = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'signing_secret'")
      .toArray()[0];
    if (row) return row.value;
    const created = randomHex(32);
    this.ctx.storage.sql.exec("INSERT INTO meta (key, value) VALUES ('signing_secret', ?)", created);
    return created;
  }

  async startPairing(workspaceId: string): Promise<{ pairSecret: string; pollToken: string; expiresAt: string }> {
    this.ensureMeta(workspaceId);
    const pairSecret = randomAlnum(14);
    const pollToken = randomHex(24);
    const [codeHash, pollHash] = await Promise.all([sha256Hex(pairSecret), sha256Hex(pollToken)]);
    const expiresAt = Date.now() + PAIR_TTL_MS;

    this.ctx.storage.sql.exec("DELETE FROM pairings WHERE expires_at < ?", Date.now());
    this.ctx.storage.sql.exec(
      "INSERT INTO pairings (code_hash, poll_token_hash, expires_at) VALUES (?, ?, ?)",
      codeHash,
      pollHash,
      expiresAt,
    );
    return { pairSecret, pollToken, expiresAt: new Date(expiresAt).toISOString() };
  }

  async completePairing(params: {
    workspaceId: string;
    pairSecret: string;
    subscription?: WebPushSubscription;
    deviceLabel?: string;
  }): Promise<{ ok: true; sessionToken: string } | { ok: false; code: string; message: string }> {
    if (!this.hasSchema()) {
      return { ok: false, code: "invalid_pair_code", message: "Pairing code not found" };
    }
    const codeHash = await sha256Hex(params.pairSecret);
    const row = this.ctx.storage.sql
      .exec<{ code_hash: string; expires_at: number; completed_at: number | null }>(
        "SELECT code_hash, expires_at, completed_at FROM pairings WHERE code_hash = ?",
        codeHash,
      )
      .toArray()[0];

    if (!row) {
      return { ok: false, code: "invalid_pair_code", message: "Pairing code not found" };
    }
    if (row.expires_at < Date.now()) {
      this.ctx.storage.sql.exec("DELETE FROM pairings WHERE code_hash = ?", codeHash);
      return { ok: false, code: "pair_expired", message: "Pairing code expired" };
    }
    if (row.completed_at !== null) {
      return { ok: false, code: "pair_already_used", message: "Pairing code was already completed" };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const apiKey = createApiKey(params.workspaceId);
    const sessionToken = `${params.workspaceId}.${randomHex(32)}`;
    const [apiKeyHash, sessionHash] = await Promise.all([sha256Hex(apiKey), sha256Hex(sessionToken)]);
    const keyId = `k_${randomAlnum(10)}`;

    const check = this.ctx.storage.sql
      .exec<{ completed_at: number | null }>("SELECT completed_at FROM pairings WHERE code_hash = ?", codeHash)
      .toArray()[0];
    if (!check || check.completed_at !== null) {
      return { ok: false, code: "pair_already_used", message: "Pairing code was already completed" };
    }

    this.ctx.storage.sql.exec("DELETE FROM web_sessions WHERE expires_at < ?", nowMs);
    this.ctx.storage.sql.exec(
      "INSERT INTO api_keys (id, label, scope, token_hash, created_at) VALUES (?, ?, 'all', ?, ?)",
      keyId,
      params.deviceLabel ? `CLI (${params.deviceLabel})` : "CLI Default",
      apiKeyHash,
      nowIso,
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO web_sessions (token_hash, device_label, created_at, expires_at) VALUES (?, ?, ?, ?)",
      sessionHash,
      params.deviceLabel ?? null,
      nowIso,
      nowMs + SESSION_TTL_MS,
    );
    if (params.subscription) {
      this.ctx.storage.sql.exec(
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, device_label, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device_label = excluded.device_label`,
        params.subscription.endpoint,
        params.subscription.keys.p256dh,
        params.subscription.keys.auth,
        params.subscription.deviceLabel ?? params.deviceLabel ?? null,
        nowIso,
      );
    }
    this.ctx.storage.sql.exec(
      "UPDATE pairings SET claimed_key = ?, completed_at = ? WHERE code_hash = ?",
      apiKey,
      nowMs,
      codeHash,
    );

    return { ok: true, sessionToken };
  }

  async pollPairing(
    pairSecret: string,
    pollToken: string,
  ): Promise<
    | { status: "pending" }
    | { status: "completed"; apiKey: string }
    | { status: "expired" | "invalid" }
  > {
    if (!this.hasSchema()) return { status: "invalid" };
    const [codeHash, pollHash] = await Promise.all([sha256Hex(pairSecret), sha256Hex(pollToken)]);
    const row = this.ctx.storage.sql
      .exec<{ poll_token_hash: string; expires_at: number; claimed_key: string | null }>(
        "SELECT poll_token_hash, expires_at, claimed_key FROM pairings WHERE code_hash = ?",
        codeHash,
      )
      .toArray()[0];

    if (!row) return { status: "invalid" };
    if (!(await timingSafeEqualStrings(row.poll_token_hash, pollHash))) {
      return { status: "invalid" };
    }
    if (row.expires_at < Date.now() && !row.claimed_key) {
      this.ctx.storage.sql.exec("DELETE FROM pairings WHERE code_hash = ?", codeHash);
      return { status: "expired" };
    }
    if (row.claimed_key) {
      const apiKey = row.claimed_key;
      this.ctx.storage.sql.exec("DELETE FROM pairings WHERE code_hash = ?", codeHash);
      return { status: "completed", apiKey };
    }
    return { status: "pending" };
  }

  async verifyApiKey(
    rawKey: string,
    requiredScope: "gate" | "notify" | "all",
  ): Promise<{ ok: true; keyId: string; scope: string } | { ok: false }> {
    if (!this.hasSchema()) return { ok: false };
    const hash = await sha256Hex(rawKey);
    const row = this.ctx.storage.sql
      .exec<{ id: string; scope: string; revoked_at: string | null }>(
        "SELECT id, scope, revoked_at FROM api_keys WHERE token_hash = ?",
        hash,
      )
      .toArray()[0];
    if (!row || row.revoked_at !== null) return { ok: false };
    if (row.scope !== "all" && row.scope !== requiredScope) return { ok: false };
    return { ok: true, keyId: row.id, scope: row.scope };
  }

  async verifySession(rawSession: string): Promise<boolean> {
    if (!this.hasSchema()) return false;
    const hash = await sha256Hex(rawSession);
    const row = this.ctx.storage.sql
      .exec<{ expires_at: number }>("SELECT expires_at FROM web_sessions WHERE token_hash = ?", hash)
      .toArray()[0];
    if (!row) return false;
    if (row.expires_at < Date.now()) {
      this.ctx.storage.sql.exec("DELETE FROM web_sessions WHERE token_hash = ?", hash);
      return false;
    }
    return true;
  }

  async createScopedKey(
    workspaceId: string,
    label: string,
    scope: "all" | "gate" | "notify",
  ): Promise<{ id: string; apiKey: string; label: string; scope: string; createdAt: string }> {
    this.ensureMeta(workspaceId);
    const apiKey = createApiKey(workspaceId);
    const tokenHash = await sha256Hex(apiKey);
    const id = `k_${randomAlnum(10)}`;
    const createdAt = new Date().toISOString();
    const pruneCutoff = new Date(Date.now() - REVOKED_KEY_RETENTION_MS).toISOString();
    this.ctx.storage.sql.exec("DELETE FROM api_keys WHERE revoked_at IS NOT NULL AND revoked_at < ?", pruneCutoff);
    this.ctx.storage.sql.exec(
      "INSERT INTO api_keys (id, label, scope, token_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      id,
      label,
      scope,
      tokenHash,
      createdAt,
    );
    return { id, apiKey, label, scope, createdAt };
  }

  async revokeKey(keyId: string): Promise<boolean> {
    if (!this.hasSchema()) return false;
    const now = new Date().toISOString();
    const res = this.ctx.storage.sql.exec(
      "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
      now,
      keyId,
    );
    return res.rowsWritten > 0;
  }

  async listKeys(): Promise<StoredKeySummary[]> {
    if (!this.hasSchema()) return [];
    const rows = this.ctx.storage.sql
      .exec<{ id: string; label: string; scope: "all" | "gate" | "notify"; created_at: string; revoked_at: string | null }>(
        "SELECT id, label, scope, created_at, revoked_at FROM api_keys ORDER BY created_at DESC LIMIT 50",
      )
      .toArray();
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      scope: r.scope,
      createdAt: r.created_at,
      revokedAt: r.revoked_at,
    }));
  }

  async upsertPushSubscription(sub: WebPushSubscription): Promise<void> {
    this.ensureSchema();
    this.ctx.storage.sql.exec(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, device_label, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device_label = excluded.device_label`,
      sub.endpoint,
      sub.keys.p256dh,
      sub.keys.auth,
      sub.deviceLabel ?? null,
      new Date().toISOString(),
    );
  }

  async removePushSubscription(endpoint: string): Promise<void> {
    if (!this.hasSchema()) return;
    this.ctx.storage.sql.exec("DELETE FROM push_subscriptions WHERE endpoint = ?", endpoint);
  }

  async setSlackConfig(config: SlackChannelConfig): Promise<void> {
    const signingSecret = this.getSigningSecret();
    const [botTokenEnc, signingSecretEnc] = await Promise.all([
      encryptWorkspaceSecret(config.botToken, this.env, signingSecret),
      encryptWorkspaceSecret(config.signingSecret, this.env, signingSecret),
    ]);
    this.ctx.storage.sql.exec(
      `INSERT INTO slack_config (id, bot_token_enc, signing_secret_enc, channel_id, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET bot_token_enc = excluded.bot_token_enc, signing_secret_enc = excluded.signing_secret_enc, channel_id = excluded.channel_id, updated_at = excluded.updated_at`,
      botTokenEnc,
      signingSecretEnc,
      config.channelId,
      new Date().toISOString(),
    );
  }

  async deleteSlackConfig(): Promise<void> {
    if (!this.hasSchema()) return;
    this.ctx.storage.sql.exec("DELETE FROM slack_config WHERE id = 1");
  }

  async getSlackConfig(): Promise<SlackChannelConfig | null> {
    if (!this.hasSchema()) return null;
    const row = this.ctx.storage.sql
      .exec<{ bot_token_enc: string; signing_secret_enc: string; channel_id: string }>(
        "SELECT bot_token_enc, signing_secret_enc, channel_id FROM slack_config WHERE id = 1",
      )
      .toArray()[0];
    if (!row) return null;
    const signingSecret = this.getSigningSecret();
    const [botToken, slackSigningSecret] = await Promise.all([
      decryptWorkspaceSecret(row.bot_token_enc, this.env, signingSecret),
      decryptWorkspaceSecret(row.signing_secret_enc, this.env, signingSecret),
    ]);
    return { botToken, signingSecret: slackSigningSecret, channelId: row.channel_id };
  }

  async getDispatchContext(workspaceId: string): Promise<WorkspaceDispatchContext> {
    const signingSecret = this.ensureMeta(workspaceId);
    const subRows = this.ctx.storage.sql
      .exec<{ endpoint: string; p256dh: string; auth: string; device_label: string | null }>(
        "SELECT endpoint, p256dh, auth, device_label FROM push_subscriptions",
      )
      .toArray();
    const subscriptions: WebPushSubscription[] = subRows.map((r) => ({
      endpoint: r.endpoint,
      keys: { p256dh: r.p256dh, auth: r.auth },
      ...(r.device_label ? { deviceLabel: r.device_label } : {}),
    }));
    const slack = await this.getSlackConfig();
    return { workspaceId, signingSecret, subscriptions, slack };
  }

  async checkOrReserveIdempotency(
    key: string,
    itemId: string,
    requestDigest: string,
    mode: "gate" | "notify" = "gate",
  ): Promise<{ state: "reserved" } | { state: "replay"; gateId: string } | { state: "conflict" }> {
    this.ensureSchema();
    const namespaced = `${mode}:${key}`;
    const existing = this.ctx.storage.sql
      .exec<{ gate_id: string; request_digest: string }>(
        "SELECT gate_id, request_digest FROM idempotency WHERE key = ?",
        namespaced,
      )
      .toArray()[0];
    if (existing) {
      if (existing.request_digest === requestDigest) {
        return { state: "replay", gateId: existing.gate_id };
      }
      return { state: "conflict" };
    }
    this.ctx.storage.sql.exec(
      "INSERT INTO idempotency (key, gate_id, request_digest, mode, created_at) VALUES (?, ?, ?, ?, ?)",
      namespaced,
      itemId,
      requestDigest,
      mode,
      Date.now(),
    );
    this.ctx.storage.sql.exec("DELETE FROM idempotency WHERE created_at < ?", Date.now() - 7 * 86_400_000);
    return { state: "reserved" };
  }

  async recordInboxItem(item: {
    id: string;
    mode: "notify" | "gate";
    title: string;
    body?: string;
    severity?: string;
    status: GateStatus | "notified";
    source?: SourceMeta;
    decision?: DecisionReceipt;
    createdAt: string;
  }): Promise<void> {
    this.ensureSchema();
    const now = new Date().toISOString();
    const compactBody = item.body ? item.body.slice(0, 512) : null;
    this.ctx.storage.sql.exec(
      `INSERT INTO inbox (id, mode, title, body, severity, status, source_json, decision_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, decision_json = excluded.decision_json, updated_at = excluded.updated_at`,
      item.id,
      item.mode,
      item.title,
      compactBody,
      item.severity ?? null,
      item.status,
      item.source ? JSON.stringify(item.source) : null,
      item.decision ? JSON.stringify(item.decision) : null,
      item.createdAt,
      now,
    );
    this.ctx.storage.sql.exec(
      `DELETE FROM inbox WHERE id NOT IN (SELECT id FROM inbox ORDER BY created_at DESC LIMIT ?)`,
      MAX_INBOX_ROWS,
    );
  }

  async updateInboxStatus(id: string, status: GateStatus, decision: DecisionReceipt): Promise<void> {
    if (!this.hasSchema()) return;
    this.ctx.storage.sql.exec(
      "UPDATE inbox SET status = ?, decision_json = ?, updated_at = ? WHERE id = ?",
      status,
      JSON.stringify(decision),
      new Date().toISOString(),
      id,
    );
  }

  async getInboxSummary(): Promise<InboxSummary> {
    if (!this.hasSchema()) {
      return { items: [], pushCount: 0, slackConfigured: false, slackChannelId: null, keys: [] };
    }
    const rows = this.ctx.storage.sql
      .exec<{
        id: string;
        mode: "notify" | "gate";
        title: string;
        body: string | null;
        severity: string | null;
        status: GateStatus | "notified";
        source_json: string | null;
        decision_json: string | null;
        created_at: string;
        updated_at: string;
      }>("SELECT * FROM inbox ORDER BY created_at DESC LIMIT 100")
      .toArray();

    const pushCount =
      this.ctx.storage.sql.exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM push_subscriptions").toArray()[0]?.cnt ??
      0;
    const slackRow = this.ctx.storage.sql
      .exec<{ channel_id: string }>("SELECT channel_id FROM slack_config WHERE id = 1")
      .toArray()[0];

    const keys = await this.listKeys();
    const items: InboxItemSummary[] = rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      title: r.title,
      body: r.body ?? null,
      severity: r.severity,
      status: r.status,
      source: r.source_json ? (JSON.parse(r.source_json) as SourceMeta) : null,
      decision: r.decision_json ? (JSON.parse(r.decision_json) as DecisionReceipt) : null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
    return {
      items,
      pushCount,
      slackConfigured: Boolean(slackRow),
      slackChannelId: slackRow?.channel_id ?? null,
      keys,
    };
  }
}
