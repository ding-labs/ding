import {
  CreateKeyRequestSchema,
  DEFAULT_GATE_OPTIONS,
  DecideRequestSchema,
  GateRequestSchema,
  NotifyRequestSchema,
  PairCompleteSchema,
  SlackChannelConfigSchema,
  WebPushSubscriptionSchema,
  canonicalJson,
  createGateId,
  createWorkspaceId,
  parseApiKey,
  randomHex,
  scrubText,
  sha256Hex,
  type CreateGateResponse,
  type GateState,
  type NotifyResponse,
} from "@ding-ing/core";
import { GateDO } from "./gate-do.js";
import { sendWebPush, type VapidConfig } from "./push.js";
import { postSlackGate, postSlackNotify, updateSlackGateMessage, verifySlackSignature } from "./slack.js";
import { ICON_SVG, SERVICE_WORKER_JS, buildManifestJson, getAppleTouchIconBytes } from "./sw.js";
import { renderGateCardShell, renderInboxHtml, renderLandingHtml, renderPairHtml } from "./ui.js";
import { WorkspaceDO, type WorkspaceDispatchContext } from "./workspace-do.js";

export { GateDO, WorkspaceDO };

const MAX_BODY_BYTES = 65_536;
const SESSION_COOKIE = "ding_session";
const PAIR_RATE_LIMIT_MAX = 20;
const PAIR_RATE_LIMIT_WINDOW_S = 600;
const LONG_POLL_MAX_MS = 25_000;

const HTML_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function errorJson(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, extraHeaders);
}

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": HTML_CSP,
    },
  });
}

function isSameOriginBrowserMutation(request: Request, url: URL): boolean {
  const secFetchSite = request.headers.get("Sec-Fetch-Site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return false;
  }
  return true;
}

async function checkPublicPairRateLimit(request: Request): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "";
  if (!ip) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  try {
    const cache = await caches.open("ding-ratelimit");
    const windowId = Math.floor(Date.now() / 1000 / PAIR_RATE_LIMIT_WINDOW_S);
    const ipHash = (await sha256Hex(ip)).slice(0, 24);
    const key = new Request(`https://ratelimit.ding.internal/pair/${ipHash}/${windowId}`);
    const existing = await cache.match(key);
    const count = existing ? Number(await existing.text()) || 0 : 0;
    if (count >= PAIR_RATE_LIMIT_MAX) {
      const elapsed = Math.floor(Date.now() / 1000) % PAIR_RATE_LIMIT_WINDOW_S;
      return { allowed: false, retryAfterSeconds: Math.max(1, PAIR_RATE_LIMIT_WINDOW_S - elapsed) };
    }
    await cache.put(
      key,
      new Response(String(count + 1), {
        headers: { "Cache-Control": `public, max-age=${PAIR_RATE_LIMIT_WINDOW_S}` },
      }),
    );
  } catch {
    // If Cache API is unavailable in an isolated test runtime, fail open on rate-limit cache only
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

async function readBoundedText(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string | null> {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && Number(lenHeader) > maxBytes) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function readBoundedJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const raw = await readBoundedText(request);
  if (raw === null) {
    return { ok: false, response: errorJson(413, "payload_too_large", "Request body exceeds 64 KiB limit") };
  }
  if (!raw.trim()) {
    return { ok: true, value: {} };
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, response: errorJson(400, "invalid_json", "Request body must be valid JSON") };
  }
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function parsePairCodeParam(code: string): { workspaceId: string; pairSecret: string } | null {
  const match = /^p_([a-z0-9]{8,24})_([a-z0-9]{8,32})$/.exec(code.trim());
  if (!match || !match[1] || !match[2]) return null;
  return { workspaceId: match[1], pairSecret: match[2] };
}

function getOrigin(request: Request, env: Env): string {
  const url = new URL(request.url);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return url.origin;
  }
  return env.APP_ORIGIN ? env.APP_ORIGIN.replace(/\/+$/, "") : url.origin;
}

function getVapidConfig(env: Env): VapidConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || "mailto:ops@ding.ing",
  };
}

async function authenticateBearer(
  request: Request,
  env: Env,
  requiredScope: "gate" | "notify" | "all",
): Promise<{ ok: true; workspaceId: string; keyId: string } | { ok: false; response: Response }> {
  const auth = request.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) {
    return { ok: false, response: errorJson(401, "unauthorized", "Missing Bearer API key") };
  }
  const parsed = parseApiKey(auth.slice("Bearer ".length));
  if (!parsed) {
    return { ok: false, response: errorJson(401, "invalid_token", "Malformed Ding API key") };
  }
  const wsStub = env.WORKSPACE_DO.getByName(parsed.workspaceId);
  const check = await wsStub.verifyApiKey(parsed.raw, requiredScope);
  if (!check.ok) {
    return { ok: false, response: errorJson(401, "unauthorized", "Invalid or revoked API key") };
  }
  return { ok: true, workspaceId: parsed.workspaceId, keyId: check.keyId };
}

async function authenticateSession(request: Request, env: Env): Promise<string | null> {
  const raw = getCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const workspaceId = raw.slice(0, dot);
  if (!/^[a-z0-9]{8,24}$/.test(workspaceId)) return null;
  const wsStub = env.WORKSPACE_DO.getByName(workspaceId);
  const valid = await wsStub.verifySession(raw);
  return valid ? workspaceId : null;
}

async function waitForGateLongPoll(
  gateStub: DurableObjectStub<GateDO>,
  workspaceId: string,
  maxWaitMs: number,
): Promise<GateState | null> {
  const wsRes = await gateStub.fetch(
    new Request("https://gate.internal/wait", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Ding-Workspace-Id": workspaceId,
      },
    }),
  );
  const ws = wsRes.webSocket;
  if (wsRes.status !== 101 || !ws) return null;
  ws.accept();

  return new Promise<GateState | null>((resolve) => {
    let settled = false;
    const finish = (gate: GateState | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close(1000, "long_poll_end");
      } catch {
        // ignore
      }
      resolve(gate);
    };
    const timer = setTimeout(() => finish(null), maxWaitMs);
    ws.addEventListener("message", (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as { type?: string; gate?: GateState };
        if (msg.type === "gate_update" && msg.gate && msg.gate.status !== "pending") {
          finish(msg.gate);
        }
      } catch {
        // ignore
      }
    });
    ws.addEventListener("close", () => finish(null));
    ws.addEventListener("error", () => finish(null));
  });
}

async function dispatchWebPush(
  env: Env,
  dispatch: WorkspaceDispatchContext,
  payload: { id: string; mode: "notify" | "gate"; title: string; body?: string; url: string; tag: string },
): Promise<{ sent: number; failed: number }> {
  const vapid = getVapidConfig(env);
  if (!vapid || dispatch.subscriptions.length === 0) {
    return { sent: 0, failed: 0 };
  }
  const wsStub = env.WORKSPACE_DO.getByName(dispatch.workspaceId);
  const results = await Promise.all(dispatch.subscriptions.map((sub) => sendWebPush(sub, payload, vapid)));
  let sent = 0;
  let failed = 0;
  for (const r of results) {
    if (r.ok) {
      sent++;
    } else {
      failed++;
      if (r.gone) {
        await wsStub.removePushSubscription(r.endpoint);
      }
      console.error(JSON.stringify({ event: "web_push_failed", status: r.status, gone: r.gone, error: r.error }));
    }
  }
  return { sent, failed };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // Health check
      if (method === "GET" && pathname === "/health") {
        return json({ ok: true, service: "ding-edge", version: "1.0.0-alpha.2" });
      }

      // PWA static assets
      if (method === "GET" && pathname === "/sw.js") {
        return new Response(SERVICE_WORKER_JS, {
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (method === "GET" && pathname === "/icon.svg") {
        return new Response(ICON_SVG, {
          headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" },
        });
      }
      if (method === "GET" && pathname === "/apple-touch-icon.png") {
        return new Response(getAppleTouchIconBytes(), {
          headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
        });
      }
      if (method === "GET" && pathname === "/manifest.webmanifest") {
        return new Response(buildManifestJson(url.searchParams.get("start")), {
          headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      if (method === "GET" && pathname === "/v1/vapid-public-key") {
        return json({ vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null });
      }

      // HTML pages
      if (method === "GET" && pathname === "/") {
        return html(renderLandingHtml(getOrigin(request, env)));
      }
      if (method === "GET" && pathname === "/inbox") {
        return html(renderInboxHtml(env.VAPID_PUBLIC_KEY ?? ""));
      }
      if (method === "GET" && pathname.startsWith("/pair/")) {
        const pairCode = pathname.slice("/pair/".length);
        if (!parsePairCodeParam(pairCode)) {
          return html("<h1>Invalid pairing link</h1>", 404);
        }
        return html(renderPairHtml(pairCode, env.VAPID_PUBLIC_KEY ?? ""));
      }
      if (method === "GET" && pathname.startsWith("/g/")) {
        const gateId = pathname.slice("/g/".length);
        if (!/^g[a-z0-9]{8,32}$/.test(gateId)) {
          return html("<h1>Gate not found</h1>", 404);
        }
        return html(renderGateCardShell(gateId));
      }

      // Pairing API
      if (method === "POST" && pathname === "/v1/pair") {
        let workspaceId: string | null = null;
        const authHeader = request.headers.get("Authorization");
        if (authHeader) {
          // Explicit Authorization header MUST be valid — never silently mint a fresh workspace on invalid Bearer
          const auth = await authenticateBearer(request, env, "all");
          if (!auth.ok) return auth.response;
          workspaceId = auth.workspaceId;
        } else {
          workspaceId = await authenticateSession(request, env);
        }

        if (!workspaceId) {
          const rl = await checkPublicPairRateLimit(request);
          if (!rl.allowed) {
            return errorJson(429, "rate_limited", "Too many pairing requests; try again later", {
              "Retry-After": String(rl.retryAfterSeconds),
            });
          }
          workspaceId = createWorkspaceId();
        }

        const wsStub = env.WORKSPACE_DO.getByName(workspaceId);
        const { pairSecret, pollToken, expiresAt } = await wsStub.startPairing(workspaceId);
        const pairCode = `p_${workspaceId}_${pairSecret}`;
        const origin = getOrigin(request, env);
        return json(
          {
            workspaceId,
            pairCode,
            pairUrl: `${origin}/pair/${pairCode}`,
            pollToken,
            expiresAt,
          },
          201,
        );
      }

      const pairCompleteMatch = /^\/v1\/pair\/([^/]+)\/complete$/.exec(pathname);
      if (method === "POST" && pairCompleteMatch && pairCompleteMatch[1]) {
        const parsedCode = parsePairCodeParam(pairCompleteMatch[1]);
        if (!parsedCode) return errorJson(404, "invalid_pair_code", "Invalid pairing code");
        const bodyRes = await readBoundedJson(request);
        if (!bodyRes.ok) return bodyRes.response;
        const parsed = PairCompleteSchema.safeParse(bodyRes.value);
        if (!parsed.success) {
          return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid request");
        }
        const wsStub = env.WORKSPACE_DO.getByName(parsedCode.workspaceId);
        const result = await wsStub.completePairing({
          workspaceId: parsedCode.workspaceId,
          pairSecret: parsedCode.pairSecret,
          subscription: parsed.data.subscription,
          deviceLabel: parsed.data.deviceLabel,
        });
        if (!result.ok) {
          return errorJson(result.code === "invalid_pair_code" ? 404 : 409, result.code, result.message);
        }
        const isHttps = url.protocol === "https:";
        const cookie = `${SESSION_COOKIE}=${encodeURIComponent(result.sessionToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}${isHttps ? "; Secure" : ""}`;
        return json({ ok: true, workspaceId: parsedCode.workspaceId }, 200, { "Set-Cookie": cookie });
      }

      const pairStatusMatch = /^\/v1\/pair\/([^/]+)\/status$/.exec(pathname);
      if (method === "GET" && pairStatusMatch && pairStatusMatch[1]) {
        const parsedCode = parsePairCodeParam(pairStatusMatch[1]);
        if (!parsedCode) return errorJson(404, "invalid_pair_code", "Invalid pairing code");
        const pollToken = request.headers.get("X-Ding-Poll-Token") ?? "";
        if (!pollToken) return errorJson(401, "unauthorized", "Missing X-Ding-Poll-Token header");
        const wsStub = env.WORKSPACE_DO.getByName(parsedCode.workspaceId);
        const poll = await wsStub.pollPairing(parsedCode.pairSecret, pollToken);
        if (poll.status === "invalid") return errorJson(401, "unauthorized", "Invalid pairing poll credentials");
        if (poll.status === "expired") return errorJson(410, "pair_expired", "Pairing session expired");
        return json(poll);
      }

      // Fire-and-forget notification
      if (method === "POST" && pathname === "/v1/notify") {
        const auth = await authenticateBearer(request, env, "notify");
        if (!auth.ok) return auth.response;
        const bodyRes = await readBoundedJson(request);
        if (!bodyRes.ok) return bodyRes.response;
        const parsed = NotifyRequestSchema.safeParse(bodyRes.value);
        if (!parsed.success) {
          return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid notify payload");
        }

        const titleScrub = scrubText(parsed.data.title, 280);
        const bodyScrub = parsed.data.body !== undefined ? scrubText(parsed.data.body, 4_096) : undefined;
        const ctxScrub = parsed.data.context ? scrubText(parsed.data.context.content) : undefined;
        const scrubbedInput = {
          ...parsed.data,
          title: titleScrub.text.slice(0, 140),
          ...(bodyScrub ? { body: bodyScrub.text } : {}),
          ...(parsed.data.context && ctxScrub
            ? {
                context: {
                  ...parsed.data.context,
                  content: ctxScrub.text,
                  scrubbedCount:
                    (parsed.data.context.scrubbedCount ?? 0) +
                    titleScrub.scrubbedCount +
                    (bodyScrub?.scrubbedCount ?? 0) +
                    ctxScrub.scrubbedCount,
                  truncated: Boolean(parsed.data.context.truncated || ctxScrub.truncated),
                },
              }
            : {}),
        };

        const wsStub = env.WORKSPACE_DO.getByName(auth.workspaceId);
        const id = createGateId();

        if (scrubbedInput.idempotencyKey) {
          const digest = await sha256Hex(
            canonicalJson({
              title: scrubbedInput.title,
              body: scrubbedInput.body,
              severity: scrubbedInput.severity,
              context: scrubbedInput.context?.content,
            }),
          );
          const idem = await wsStub.checkOrReserveIdempotency(scrubbedInput.idempotencyKey, id, digest, "notify");
          if (idem.state === "conflict") {
            return errorJson(
              409,
              "idempotency_conflict",
              "Idempotency-Key was already used with a different notify payload",
            );
          }
          if (idem.state === "replay") {
            return json({
              id: idem.gateId,
              delivered: true,
              replayed: true,
              channels: { webPush: { sent: 0, failed: 0 }, slack: { sent: false } },
            } satisfies NotifyResponse);
          }
        }

        const nowIso = new Date().toISOString();
        const dispatch = await wsStub.getDispatchContext(auth.workspaceId);
        await wsStub.recordInboxItem({
          id,
          mode: "notify",
          title: scrubbedInput.title,
          body: scrubbedInput.body,
          severity: scrubbedInput.severity,
          status: "notified",
          source: scrubbedInput.source,
          createdAt: nowIso,
        });

        const origin = getOrigin(request, env);
        const [webPush, slack] = await Promise.all([
          dispatchWebPush(env, dispatch, {
            id,
            mode: "notify",
            title: scrubbedInput.title,
            body: scrubbedInput.body,
            url: `${origin}/inbox`,
            tag: id,
          }),
          dispatch.slack
            ? postSlackNotify(dispatch.slack.botToken, dispatch.slack.channelId, id, scrubbedInput, `${origin}/inbox`)
            : Promise.resolve({ ok: false as boolean, error: undefined as string | undefined }),
        ]);

        const response: NotifyResponse = {
          id,
          delivered: webPush.sent > 0 || slack.ok,
          channels: {
            webPush,
            slack: { sent: slack.ok, ...(slack.error ? { error: slack.error } : {}) },
          },
        };
        console.log(JSON.stringify({ event: "notify", id, workspaceId: auth.workspaceId, delivered: response.delivered }));
        return json(response, 201);
      }

      // Create blocking gate (supports ?wait=true up to 25s long-poll for bare curl)
      if (method === "POST" && pathname === "/v1/gates") {
        const auth = await authenticateBearer(request, env, "gate");
        if (!auth.ok) return auth.response;
        const bodyRes = await readBoundedJson(request);
        if (!bodyRes.ok) return bodyRes.response;
        const parsed = GateRequestSchema.safeParse(bodyRes.value);
        if (!parsed.success) {
          return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid gate payload");
        }

        const titleScrub = scrubText(parsed.data.title, 280);
        const bodyScrub = parsed.data.body !== undefined ? scrubText(parsed.data.body, 4_096) : undefined;
        const ctxScrub = parsed.data.context ? scrubText(parsed.data.context.content) : undefined;
        const options = parsed.data.options ?? [...DEFAULT_GATE_OPTIONS];
        const requestDigest = await sha256Hex(
          canonicalJson({
            title: titleScrub.text.slice(0, 140),
            body: bodyScrub?.text,
            context: ctxScrub?.text,
            options,
            allowReply: parsed.data.allowReply,
            timeoutSeconds: parsed.data.timeoutSeconds,
            onTimeout: parsed.data.onTimeout,
          }),
        );

        const wsStub = env.WORKSPACE_DO.getByName(auth.workspaceId);
        const gateId = createGateId();
        const origin = getOrigin(request, env);
        const wantWait = url.searchParams.get("wait") === "true" || url.searchParams.get("wait") === "1";

        if (parsed.data.idempotencyKey) {
          const idem = await wsStub.checkOrReserveIdempotency(parsed.data.idempotencyKey, gateId, requestDigest, "gate");
          if (idem.state === "conflict") {
            return errorJson(
              409,
              "idempotency_conflict",
              "Idempotency-Key was already used with a different gate payload",
            );
          }
          if (idem.state === "replay") {
            const existingStub = env.GATE_DO.getByName(idem.gateId);
            let existing = await existingStub.getGate({ workspaceId: auth.workspaceId });
            // Handle narrow race if original request is still mid-initGate()
            for (let attempt = 0; !existing.ok && existing.status === 404 && attempt < 4; attempt++) {
              await new Promise((r) => setTimeout(r, 50));
              existing = await existingStub.getGate({ workspaceId: auth.workspaceId });
            }
            if (!existing.ok) {
              return errorJson(409, "idempotency_in_progress", "Original gate request is still initializing; retry shortly");
            }
            const replayWaitToken = randomHex(24);
            await existingStub.addWaitTokenHash(auth.workspaceId, await sha256Hex(replayWaitToken));

            if (wantWait && existing.gate.status === "pending") {
              const waited = await waitForGateLongPoll(existingStub, auth.workspaceId, LONG_POLL_MAX_MS);
              if (waited) {
                return json({
                  gate: waited,
                  cardUrl: `${origin}/g/${waited.id}`,
                  waitUrl: `${origin.replace(/^http/, "ws")}/v1/gates/${waited.id}/wait`,
                  waitToken: replayWaitToken,
                  replayed: true,
                } satisfies CreateGateResponse);
              }
            }

            return json({
              gate: existing.gate,
              cardUrl: `${origin}/g/${existing.gate.id}`,
              waitUrl: `${origin.replace(/^http/, "ws")}/v1/gates/${existing.gate.id}/wait`,
              waitToken: replayWaitToken,
              replayed: true,
            } satisfies CreateGateResponse);
          }
        }

        const dispatch = await wsStub.getDispatchContext(auth.workspaceId);
        const nowMs = Date.now();
        const timeoutAtMs = nowMs + parsed.data.timeoutSeconds * 1000;
        const gate: GateState = {
          id: gateId,
          workspaceId: auth.workspaceId,
          mode: "gate",
          title: titleScrub.text.slice(0, 140),
          ...(bodyScrub ? { body: bodyScrub.text } : {}),
          ...(parsed.data.context && ctxScrub
            ? {
                context: {
                  ...parsed.data.context,
                  content: ctxScrub.text,
                  scrubbedCount:
                    (parsed.data.context.scrubbedCount ?? 0) +
                    titleScrub.scrubbedCount +
                    (bodyScrub?.scrubbedCount ?? 0) +
                    ctxScrub.scrubbedCount,
                  truncated: Boolean(parsed.data.context.truncated || ctxScrub.truncated),
                },
              }
            : {}),
          options,
          allowReply: parsed.data.allowReply,
          onTimeout: parsed.data.onTimeout,
          status: "pending",
          createdAt: new Date(nowMs).toISOString(),
          timeoutAt: new Date(timeoutAtMs).toISOString(),
          ...(parsed.data.source ? { source: parsed.data.source } : {}),
        };

        const actionToken = randomHex(24);
        const waitToken = randomHex(24);
        const [actionTokenHash, waitTokenHash] = await Promise.all([sha256Hex(actionToken), sha256Hex(waitToken)]);

        const gateStub = env.GATE_DO.getByName(gateId);
        await gateStub.initGate({
          gate,
          requestDigest,
          actionTokenHash,
          waitTokenHash,
          signingSecret: dispatch.signingSecret,
          timeoutAtMs,
        });

        await wsStub.recordInboxItem({
          id: gate.id,
          mode: "gate",
          title: gate.title,
          body: gate.body,
          status: "pending",
          source: gate.source,
          createdAt: gate.createdAt,
        });

        const cardUrl = `${origin}/g/${gate.id}#t=${actionToken}`;
        const waitUrl = `${origin.replace(/^http/, "ws")}/v1/gates/${gate.id}/wait`;

        // Dispatch Push & Slack concurrently via ctx.waitUntil; reconcile Slack card if gate resolved/canceled mid-post
        ctx.waitUntil(
          (async () => {
            await dispatchWebPush(env, dispatch, {
              id: gate.id,
              mode: "gate",
              title: gate.title,
              body: gate.body ?? `Choose: ${gate.options.map((o) => o.label).join(" / ")}`,
              url: cardUrl,
              tag: gate.id,
            });
            if (dispatch.slack) {
              const slackRes = await postSlackGate(dispatch.slack.botToken, dispatch.slack.channelId, gate, cardUrl);
              if (slackRes.ok && slackRes.channel && slackRes.ts) {
                const refState = await gateStub.setSlackRef(slackRes.channel, slackRes.ts);
                if (refState.alreadyTerminal && refState.gate) {
                  await updateSlackGateMessage(dispatch.slack.botToken, slackRes.channel, slackRes.ts, refState.gate);
                }
              } else if (slackRes.error) {
                console.error(JSON.stringify({ event: "slack_post_failed", gateId: gate.id, error: slackRes.error }));
              }
            }
          })(),
        );

        console.log(JSON.stringify({ event: "gate_created", gateId: gate.id, workspaceId: auth.workspaceId }));

        if (wantWait) {
          const waitBudget = Math.min(LONG_POLL_MAX_MS, parsed.data.timeoutSeconds * 1000);
          const resolved = await waitForGateLongPoll(gateStub, auth.workspaceId, waitBudget);
          if (resolved) {
            return json({ gate: resolved, cardUrl, waitUrl, waitToken } satisfies CreateGateResponse, 200);
          }
          return json({ gate, cardUrl, waitUrl, waitToken } satisfies CreateGateResponse, 202);
        }

        return json({ gate, cardUrl, waitUrl, waitToken } satisfies CreateGateResponse, 201);
      }

      // Gate read / wait / decide / cancel
      const gateSubMatch = /^\/v1\/gates\/(g[a-z0-9]{8,32})(?:\/(wait|decide|cancel))?$/.exec(pathname);
      if (gateSubMatch && gateSubMatch[1]) {
        const gateId = gateSubMatch[1];
        const sub = gateSubMatch[2];
        const gateStub = env.GATE_DO.getByName(gateId);

        if (method === "GET" && sub === "wait") {
          let trustedWorkspaceId: string | null = null;
          if (request.headers.get("Authorization")?.startsWith("Bearer ")) {
            const auth = await authenticateBearer(request, env, "gate");
            if (!auth.ok) return auth.response;
            trustedWorkspaceId = auth.workspaceId;
          }
          const forwardHeaders = new Headers(request.headers);
          if (trustedWorkspaceId) {
            forwardHeaders.set("X-Ding-Workspace-Id", trustedWorkspaceId);
          } else {
            forwardHeaders.delete("X-Ding-Workspace-Id");
          }
          return gateStub.fetch(new Request(request.url, { method: "GET", headers: forwardHeaders }));
        }

        if (method === "GET" && !sub) {
          const authHeader = request.headers.get("Authorization") ?? "";
          let workspaceId: string | undefined;
          let actionToken: string | undefined;
          if (authHeader.startsWith("DingAction ")) {
            actionToken = authHeader.slice("DingAction ".length).trim();
          } else if (authHeader.startsWith("Bearer ")) {
            const auth = await authenticateBearer(request, env, "gate");
            if (!auth.ok) return auth.response;
            workspaceId = auth.workspaceId;
          } else {
            workspaceId = (await authenticateSession(request, env)) ?? undefined;
          }
          const res = await gateStub.getGate({ workspaceId, actionToken });
          if (!res.ok) return errorJson(res.status, res.code, res.message);
          return json({ gate: res.gate });
        }

        if (method === "POST" && sub === "decide") {
          const authHeader = request.headers.get("Authorization") ?? "";
          let workspaceId: string | undefined;
          let actionToken: string | undefined;
          let decidedVia: "web_push_card" | "api" = "web_push_card";

          if (authHeader.startsWith("DingAction ")) {
            actionToken = authHeader.slice("DingAction ".length).trim();
          } else if (authHeader.startsWith("Bearer ")) {
            const auth = await authenticateBearer(request, env, "gate");
            if (!auth.ok) return auth.response;
            workspaceId = auth.workspaceId;
            decidedVia = "api";
          } else {
            if (!isSameOriginBrowserMutation(request, url)) {
              return errorJson(403, "csrf_rejected", "Cross-origin session mutation blocked");
            }
            workspaceId = (await authenticateSession(request, env)) ?? undefined;
          }

          const bodyRes = await readBoundedJson(request);
          if (!bodyRes.ok) return bodyRes.response;
          const parsed = DecideRequestSchema.safeParse(bodyRes.value);
          if (!parsed.success) {
            return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid decision");
          }

          const result = await gateStub.decide({
            workspaceId,
            actionToken,
            optionId: parsed.data.optionId,
            reply: parsed.data.reply,
            decidedVia,
          });
          if (!result.ok) {
            return json(
              { error: { code: result.code, message: result.message }, ...(result.gate ? { gate: result.gate } : {}) },
              result.status,
            );
          }

          const wsStub = env.WORKSPACE_DO.getByName(result.gate.workspaceId);
          ctx.waitUntil(
            (async () => {
              if (result.gate.decision) {
                await wsStub.updateInboxStatus(result.gate.id, result.gate.status, result.gate.decision);
              }
              if (result.slackRef) {
                const slack = await wsStub.getSlackConfig();
                if (slack) {
                  await updateSlackGateMessage(slack.botToken, result.slackRef.channel, result.slackRef.ts, result.gate);
                }
              }
            })(),
          );
          return json({ gate: result.gate });
        }

        if (method === "POST" && sub === "cancel") {
          const auth = await authenticateBearer(request, env, "gate");
          if (!auth.ok) return auth.response;
          const result = await gateStub.cancel(auth.workspaceId);
          if (!result.ok) return errorJson(result.status, result.code, result.message);

          const wsStub = env.WORKSPACE_DO.getByName(result.gate.workspaceId);
          ctx.waitUntil(
            (async () => {
              if (result.gate.decision) {
                await wsStub.updateInboxStatus(result.gate.id, result.gate.status, result.gate.decision);
              }
              if (result.slackRef) {
                const slack = await wsStub.getSlackConfig();
                if (slack) {
                  await updateSlackGateMessage(slack.botToken, result.slackRef.channel, result.slackRef.ts, result.gate);
                }
              }
            })(),
          );
          return json({ gate: result.gate });
        }
      }

      // Slack interactive button webhook
      if (method === "POST" && pathname === "/v1/slack/interactions") {
        const rawBody = await readBoundedText(request);
        if (rawBody === null) return errorJson(413, "payload_too_large", "Payload too large");
        const params = new URLSearchParams(rawBody);
        const payloadRaw = params.get("payload");
        if (!payloadRaw) return errorJson(400, "invalid_request", "Missing Slack payload");

        let slackPayload: {
          type?: string;
          user?: { username?: string; name?: string; id?: string };
          actions?: Array<{ action_id?: string; value?: string }>;
          channel?: { id?: string };
          message?: { ts?: string };
        };
        try {
          slackPayload = JSON.parse(payloadRaw);
        } catch {
          return errorJson(400, "invalid_json", "Invalid Slack JSON payload");
        }

        const action = slackPayload.actions?.[0];
        if (!action?.value || !action.action_id?.startsWith("ding_decide_")) {
          return new Response("", { status: 200 });
        }

        let meta: { w?: string; g?: string; o?: string };
        try {
          meta = JSON.parse(action.value);
        } catch {
          return errorJson(400, "invalid_action", "Malformed action value");
        }
        if (!meta.w || !meta.g || !meta.o) {
          return errorJson(400, "invalid_action", "Incomplete action metadata");
        }

        const wsStub = env.WORKSPACE_DO.getByName(meta.w);
        const slackConfig = await wsStub.getSlackConfig();
        if (!slackConfig) {
          return errorJson(401, "unauthorized", "Slack not configured for workspace");
        }

        const validSig = await verifySlackSignature(
          slackConfig.signingSecret,
          request.headers.get("X-Slack-Request-Timestamp"),
          request.headers.get("X-Slack-Signature"),
          rawBody,
        );
        if (!validSig) {
          return errorJson(401, "invalid_signature", "Invalid Slack request signature");
        }

        const decidedBy = slackPayload.user?.username
          ? `@${slackPayload.user.username}`
          : slackPayload.user?.name ?? slackPayload.user?.id ?? "slack-user";
        const gateStub = env.GATE_DO.getByName(meta.g);
        const decided = await gateStub.decide({
          workspaceId: meta.w,
          optionId: meta.o,
          decidedBy,
          decidedVia: "slack",
        });

        const finalGate = decided.ok ? decided.gate : decided.gate;
        if (finalGate) {
          const channelId = slackPayload.channel?.id ?? (decided.ok ? decided.slackRef?.channel : undefined);
          const ts = slackPayload.message?.ts ?? (decided.ok ? decided.slackRef?.ts : undefined);
          ctx.waitUntil(
            (async () => {
              if (decided.ok && finalGate.decision) {
                await wsStub.updateInboxStatus(finalGate.id, finalGate.status, finalGate.decision);
              }
              if (channelId && ts) {
                await updateSlackGateMessage(slackConfig.botToken, channelId, ts, finalGate);
              }
            })(),
          );
        }
        return new Response("", { status: 200 });
      }

      // Workspace Inbox, Channels, & API Key Management (Session Cookie or Bearer)
      if (pathname === "/v1/inbox" || pathname.startsWith("/v1/channels") || pathname.startsWith("/v1/keys")) {
        let workspaceId: string | null = null;
        let usedCookie = false;
        if (request.headers.get("Authorization")?.startsWith("Bearer ")) {
          const auth = await authenticateBearer(request, env, "all");
          if (!auth.ok) return auth.response;
          workspaceId = auth.workspaceId;
        } else {
          workspaceId = await authenticateSession(request, env);
          usedCookie = Boolean(workspaceId);
        }
        if (!workspaceId) return errorJson(401, "unauthorized", "Authentication required");
        if (usedCookie && method !== "GET" && !isSameOriginBrowserMutation(request, url)) {
          return errorJson(403, "csrf_rejected", "Cross-origin session mutation blocked");
        }

        const wsStub = env.WORKSPACE_DO.getByName(workspaceId);

        if (method === "GET" && pathname === "/v1/inbox") {
          return json(await wsStub.getInboxSummary());
        }

        if (method === "POST" && pathname === "/v1/channels/push") {
          const bodyRes = await readBoundedJson(request);
          if (!bodyRes.ok) return bodyRes.response;
          const parsed = WebPushSubscriptionSchema.safeParse(bodyRes.value);
          if (!parsed.success) return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid subscription");
          await wsStub.upsertPushSubscription(parsed.data);
          return json({ ok: true });
        }

        if (method === "POST" && pathname === "/v1/channels/slack") {
          const bodyRes = await readBoundedJson(request);
          if (!bodyRes.ok) return bodyRes.response;
          const parsed = SlackChannelConfigSchema.safeParse(bodyRes.value);
          if (!parsed.success) return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid Slack config");
          await wsStub.setSlackConfig(parsed.data);
          return json({ ok: true });
        }

        if (method === "DELETE" && pathname === "/v1/channels/slack") {
          await wsStub.deleteSlackConfig();
          return json({ ok: true });
        }

        if (method === "POST" && pathname === "/v1/channels/test") {
          const dispatch = await wsStub.getDispatchContext(workspaceId);
          const id = createGateId();
          const origin = getOrigin(request, env);
          const testInput = NotifyRequestSchema.parse({
            title: "Ding test notification",
            body: "Your delivery channels are live.",
            severity: "info",
            source: { kind: "http" },
          });
          await wsStub.recordInboxItem({
            id,
            mode: "notify",
            title: testInput.title,
            body: testInput.body,
            severity: "info",
            status: "notified",
            createdAt: new Date().toISOString(),
          });
          const [webPush, slack] = await Promise.all([
            dispatchWebPush(env, dispatch, {
              id,
              mode: "notify",
              title: testInput.title,
              body: testInput.body,
              url: `${origin}/inbox`,
              tag: id,
            }),
            dispatch.slack
              ? postSlackNotify(dispatch.slack.botToken, dispatch.slack.channelId, id, testInput, `${origin}/inbox`)
              : Promise.resolve({ ok: false as boolean, error: undefined as string | undefined }),
          ]);
          return json({
            id,
            delivered: webPush.sent > 0 || slack.ok,
            channels: { webPush, slack: { sent: slack.ok, ...(slack.error ? { error: slack.error } : {}) } },
          });
        }

        if (method === "POST" && pathname === "/v1/keys") {
          const bodyRes = await readBoundedJson(request);
          if (!bodyRes.ok) return bodyRes.response;
          const parsed = CreateKeyRequestSchema.safeParse(bodyRes.value);
          if (!parsed.success) return errorJson(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid key request");
          const created = await wsStub.createScopedKey(workspaceId, parsed.data.label, parsed.data.scope);
          return json(created, 201);
        }

        const keyDelMatch = /^\/v1\/keys\/(k_[a-z0-9]+)$/.exec(pathname);
        if (method === "DELETE" && keyDelMatch && keyDelMatch[1]) {
          const revoked = await wsStub.revokeKey(keyDelMatch[1]);
          return revoked ? json({ ok: true }) : errorJson(404, "not_found", "Key not found");
        }
      }

      return errorJson(404, "not_found", "Route not found");
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "unhandled_error",
          method,
          path: pathname,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return errorJson(500, "internal_error", "Internal server error");
    }
  },
} satisfies ExportedHandler<Env>;
