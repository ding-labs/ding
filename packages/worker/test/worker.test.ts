import { env } from "cloudflare:workers";
import { SELF, runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hmacSha256Hex, type CreateGateResponse, type GateState } from "@ding-ing/core";

async function pairWorkspace(): Promise<{ workspaceId: string; apiKey: string; sessionCookie: string }> {
  const startRes = await SELF.fetch("https://ding-edge.workers.dev/v1/pair", { method: "POST" });
  expect(startRes.status).toBe(201);
  const start = (await startRes.json()) as {
    workspaceId: string;
    pairCode: string;
    pollToken: string;
  };

  const completeRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/pair/${start.pairCode}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceLabel: "Test iPhone" }),
  });
  expect(completeRes.status).toBe(200);
  const setCookie = completeRes.headers.get("Set-Cookie") ?? "";
  expect(setCookie).toContain("ding_session=");
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Strict");
  const sessionCookie = setCookie.split(";")[0]!;

  const pollRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/pair/${start.pairCode}/status`, {
    headers: { "X-Ding-Poll-Token": start.pollToken },
  });
  expect(pollRes.status).toBe(200);
  const polled = (await pollRes.json()) as { status: string; apiKey: string };
  expect(polled.status).toBe("completed");
  expect(polled.apiKey).toMatch(/^ding_w[a-z0-9]+_[a-f0-9]+$/);

  // Second poll must fail (one-time retrieval)
  const replayPoll = await SELF.fetch(`https://ding-edge.workers.dev/v1/pair/${start.pairCode}/status`, {
    headers: { "X-Ding-Poll-Token": start.pollToken },
  });
  expect(replayPoll.status).toBe(401);

  return { workspaceId: start.workspaceId, apiKey: polled.apiKey, sessionCookie };
}

function extractActionToken(cardUrl: string): string {
  const hash = new URL(cardUrl).hash;
  const match = /t=([a-f0-9]+)/.exec(hash);
  if (!match?.[1]) throw new Error(`Missing #t= token in ${cardUrl}`);
  return match[1];
}

describe("Ding Edge Worker & Durable Objects", () => {
  it("creates a gate, hides sensitive data from link-preview HTML, scrubs secrets, and resolves with HMAC receipt", async () => {
    const { apiKey } = await pairWorkspace();

    const createRes = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Deploy prod migration",
        body: "Adds index on users table",
        context: {
          kind: "diff",
          label: "migration.sql",
          content: `+AWS_ACCESS_KEY_ID=${["AKIA", "IOSFODNN7EXAMPLE"].join("")}\n+CREATE INDEX CONCURRENTLY idx_users_email ON users(email);`,
        },
        timeoutSeconds: 300,
        source: { kind: "github-action", repo: "ding-labs/ding", ref: "main" },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as CreateGateResponse;
    expect(created.gate.status).toBe("pending");
    expect(created.gate.context?.content).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(created.gate.context?.content).toContain("[REDACTED:aws_key]");
    expect(created.gate.context?.scrubbedCount).toBe(1);

    // Link-preview bots fetching /g/:id must NOT see title or context
    const htmlRes = await SELF.fetch(`https://ding-edge.workers.dev/g/${created.gate.id}`, {
      headers: { "User-Agent": "Slackbot-LinkExpanding 1.0" },
    });
    expect(htmlRes.status).toBe(200);
    const htmlBody = await htmlRes.text();
    expect(htmlBody).not.toContain("Deploy prod migration");
    expect(htmlBody).not.toContain("idx_users_email");

    // Unauthenticated API read fails closed
    const unauthRead = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}`);
    expect(unauthRead.status).toBe(403);

    // Fragment capability token authenticates read + single decision
    const actionToken = extractActionToken(created.cardUrl);
    const authRead = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}`, {
      headers: { Authorization: `DingAction ${actionToken}` },
    });
    expect(authRead.status).toBe(200);

    // Concurrent race: two simultaneous decisions -> strictly one 200 and one 409
    const [r1, r2] = await Promise.all([
      SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/decide`, {
        method: "POST",
        headers: { Authorization: `DingAction ${actionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ optionId: "approve", reply: "Ship it" }),
      }),
      SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/decide`, {
        method: "POST",
        headers: { Authorization: `DingAction ${actionToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ optionId: "deny" }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const winnerBody = (await (r1.status === 200 ? r1 : r2).json()) as { gate: GateState };
    expect(winnerBody.gate.status).toBe("resolved");
    expect(winnerBody.gate.decision?.decisionHash).toHaveLength(64);
  });

  it("enforces strict idempotency replay and rejects payload mismatch with 409", async () => {
    const { apiKey } = await pairWorkspace();
    const payload = { title: "Run terraform apply", idempotencyKey: "run-42", timeoutSeconds: 120 };

    const first = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as CreateGateResponse;

    const replay = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    const replayBody = (await replay.json()) as CreateGateResponse;
    expect(replayBody.replayed).toBe(true);
    expect(replayBody.gate.id).toBe(firstBody.gate.id);

    const conflict = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, title: "DIFFERENT DESTRUCTIVE COMMAND" }),
    });
    expect(conflict.status).toBe(409);
  });

  it("wakes Hibernatable WebSocket waiter on decision and handles fail-closed alarm timeout", async () => {
    const { apiKey } = await pairWorkspace();

    // 1. WebSocket wakeup on decision
    const createRes = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Approve WS test", timeoutSeconds: 60 }),
    });
    const created = (await createRes.json()) as CreateGateResponse;
    const actionToken = extractActionToken(created.cardUrl);

    const wsRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/wait`, {
      headers: {
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": `ding-v1, ding-auth.${created.waitToken}`,
      },
    });
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket!;
    ws.accept();

    const receivedPromise = new Promise<{ type: string; gate: GateState }>((resolve) => {
      ws.addEventListener("message", (evt) => {
        resolve(JSON.parse(String(evt.data)) as { type: string; gate: GateState });
      });
    });

    const decideRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/decide`, {
      method: "POST",
      headers: { Authorization: `DingAction ${actionToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ optionId: "approve", reply: "LGTM" }),
    });
    expect(decideRes.status).toBe(200);

    const msg = await receivedPromise;
    expect(msg.type).toBe("gate_update");
    expect(msg.gate.status).toBe("resolved");
    expect(msg.gate.decision?.reply).toBe("LGTM");

    // 2. Durable Object Alarm timeout (fail-closed)
    const timeoutCreate = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Will timeout", timeoutSeconds: 30, onTimeout: "deny" }),
    });
    const timeoutGate = (await timeoutCreate.json()) as CreateGateResponse;
    const gateStub = env.GATE_DO.getByName(timeoutGate.gate.id);

    const ran = await runDurableObjectAlarm(gateStub);
    expect(ran).toBe(true);

    const afterTimeout = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${timeoutGate.gate.id}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const afterBody = (await afterTimeout.json()) as { gate: GateState };
    expect(afterBody.gate.status).toBe("timed_out");
    expect(afterBody.gate.decision?.outcome).toBe("deny");
    expect(afterBody.gate.decision?.decidedVia).toBe("timeout");
  });

  it("enforces key scopes, revocation, cancellation, and signed Slack interactions", async () => {
    const { workspaceId, apiKey, sessionCookie } = await pairWorkspace();

    // Create notify-only key
    const keyRes = await SELF.fetch("https://ding-edge.workers.dev/v1/keys", {
      method: "POST",
      headers: { Cookie: sessionCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Notify Bot", scope: "notify" }),
    });
    expect(keyRes.status).toBe(201);
    const keyBody = (await keyRes.json()) as { id: string; apiKey: string };

    // Notify-only key cannot open a gate
    const forbiddenGate = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${keyBody.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Should fail" }),
    });
    expect(forbiddenGate.status).toBe(401);

    // Notify-only key CAN notify
    const okNotify = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${keyBody.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Build complete" }),
    });
    expect(okNotify.status).toBe(201);

    // Revoke key -> subsequent notify rejected
    const delRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/keys/${keyBody.id}`, {
      method: "DELETE",
      headers: { Cookie: sessionCookie },
    });
    expect(delRes.status).toBe(200);
    const afterRevoke = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${keyBody.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Revoked" }),
    });
    expect(afterRevoke.status).toBe(401);

    // Configure Slack and test signed interaction vs forged signature
    const signingSecret = "test_slack_signing_secret_12345";
    const saveSlack = await SELF.fetch("https://ding-edge.workers.dev/v1/channels/slack", {
      method: "POST",
      headers: { Cookie: sessionCookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        botToken: ["xoxb", "fake", "token", "for", "test", "only"].join("-"),
        signingSecret,
        channelId: "C12345678",
      }),
    });
    expect(saveSlack.status).toBe(200);

    const gRes = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Slack approval gate" }),
    });
    const g = (await gRes.json()) as CreateGateResponse;

    const slackJson = JSON.stringify({
      type: "block_actions",
      user: { username: "mike" },
      actions: [
        {
          action_id: "ding_decide_0",
          value: JSON.stringify({ w: workspaceId, g: g.gate.id, o: "approve" }),
        },
      ],
    });
    const rawForm = new URLSearchParams({ payload: slackJson }).toString();
    const ts = String(Math.floor(Date.now() / 1000));

    // Forged signature rejected
    const badSig = await SELF.fetch("https://ding-edge.workers.dev/v1/slack/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Slack-Request-Timestamp": ts,
        "X-Slack-Signature": "v0=deadbeef",
      },
      body: rawForm,
    });
    expect(badSig.status).toBe(401);

    // Valid Slack signature resolves gate
    const validSig = `v0=${await hmacSha256Hex(signingSecret, `v0:${ts}:${rawForm}`)}`;
    const goodSig = await SELF.fetch("https://ding-edge.workers.dev/v1/slack/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Slack-Request-Timestamp": ts,
        "X-Slack-Signature": validSig,
      },
      body: rawForm,
    });
    expect(goodSig.status).toBe(200);

    const resolvedRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${g.gate.id}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const resolved = (await resolvedRes.json()) as { gate: GateState };
    expect(resolved.gate.status).toBe("resolved");
    expect(resolved.gate.decision?.decidedVia).toBe("slack");
    expect(resolved.gate.decision?.decidedBy).toBe("@mike");
  });

  it("handles caller cancellation, inbox persistence, 413 payload caps, and safe manifest start_url", async () => {
    const { apiKey, sessionCookie } = await pairWorkspace();

    const gRes = await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Will be canceled" }),
    });
    const created = (await gRes.json()) as CreateGateResponse;

    const wsRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/wait`, {
      headers: {
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": `ding-v1, ding-auth.${created.waitToken}`,
      },
    });
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket!;
    ws.accept();
    const wsUpdate = new Promise<{ type: string; gate: GateState }>((resolveMsg) => {
      ws.addEventListener("message", (evt) => resolveMsg(JSON.parse(String(evt.data)) as { type: string; gate: GateState }));
    });

    const cancelRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${created.gate.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    expect(cancelRes.status).toBe(200);
    const msg = await wsUpdate;
    expect(msg.gate.status).toBe("canceled");

    // Verify inbox summary recorded the item
    const inboxRes = await SELF.fetch("https://ding-edge.workers.dev/v1/inbox", {
      headers: { Cookie: sessionCookie },
    });
    expect(inboxRes.status).toBe(200);
    const inbox = (await inboxRes.json()) as { items: Array<{ id: string; status: string }> };
    expect(inbox.items.some((i) => i.id === created.gate.id)).toBe(true);

    // Oversized body rejected cleanly with 413
    const hugeRes = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Too big", body: "x".repeat(70_000) }),
    });
    expect(hugeRes.status).toBe(413);

    // Manifest start_url rejects external / open-redirect paths
    const manifestRes = await SELF.fetch("https://ding-edge.workers.dev/manifest.webmanifest?start=https://evil.example/phish");
    const manifest = (await manifestRes.json()) as { start_url: string };
    expect(manifest.start_url).toBe("/inbox");
  });

  it("hardens pairing auth/rate limits, HTML CSP/XFO, CSRF, notify idempotency, replay waitToken, Slack race, and PNG icon", async () => {
    // 1. Invalid Bearer on POST /v1/pair returns 401 (never mints a fresh workspace)
    const forgedPair = await SELF.fetch("https://ding-edge.workers.dev/v1/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ding_wforged12345_${"0".repeat(64)}` },
    });
    expect(forgedPair.status).toBe(401);

    // 2. Pair legitimately & check security headers + PNG icon
    const { apiKey, sessionCookie } = await pairWorkspace();
    const gPage = await SELF.fetch("https://ding-edge.workers.dev/g/g1234567890abc");
    expect(gPage.headers.get("x-frame-options")).toBe("DENY");
    expect(gPage.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(gPage.headers.get("x-content-type-options")).toBe("nosniff");

    const pngRes = await SELF.fetch("https://ding-edge.workers.dev/apple-touch-icon.png");
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    const pngBytes = new Uint8Array(await pngRes.arrayBuffer());
    expect(Array.from(pngBytes.slice(0, 4))).toEqual([137, 80, 78, 71]);

    // 3. Cross-origin CSRF on cookie-authenticated mutation is blocked with 403
    const csrfRes = await SELF.fetch("https://ding-edge.workers.dev/v1/keys", {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ label: "Evil Key", scope: "all" }),
    });
    expect(csrfRes.status).toBe(403);

    // 4. POST /v1/notify enforces idempotency replay & 409 conflict
    const n1 = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Done!", body: "Body saved in inbox", idempotencyKey: "n-idem-1" }),
    });
    expect(n1.status).toBe(201);
    const n1Body = (await n1.json()) as { id: string };

    const n2 = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Done!", body: "Body saved in inbox", idempotencyKey: "n-idem-1" }),
    });
    expect(n2.status).toBe(200);
    const n2Body = (await n2.json()) as { id: string; replayed?: boolean };
    expect(n2Body.id).toBe(n1Body.id);
    expect(n2Body.replayed).toBe(true);

    const nConflict = await SELF.fetch("https://ding-edge.workers.dev/v1/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Different!", idempotencyKey: "n-idem-1" }),
    });
    expect(nConflict.status).toBe(409);

    // Verify notification body is retained in /v1/inbox
    const inboxRes = await SELF.fetch("https://ding-edge.workers.dev/v1/inbox", {
      headers: { Cookie: sessionCookie },
    });
    const inboxData = (await inboxRes.json()) as { items: Array<{ id: string; body?: string | null }> };
    expect(inboxData.items.find((i) => i.id === n1Body.id)?.body).toBe("Body saved in inbox");

    // 5. Gate replay returns a live waitToken that authorizes WS wait, and setSlackRef detects alreadyTerminal race
    const g1 = await (
      await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Replay WS test", idempotencyKey: "g-replay-ws" }),
      })
    ).json() as CreateGateResponse;

    const gReplay = await (
      await SELF.fetch("https://ding-edge.workers.dev/v1/gates", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Replay WS test", idempotencyKey: "g-replay-ws" }),
      })
    ).json() as CreateGateResponse;
    expect(gReplay.replayed).toBe(true);
    expect(gReplay.waitToken.length).toBeGreaterThan(20);

    const wsReplayRes = await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${g1.gate.id}/wait`, {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `ding-v1, ding-auth.${gReplay.waitToken}` },
    });
    expect(wsReplayRes.status).toBe(101);
    wsReplayRes.webSocket!.accept();
    wsReplayRes.webSocket!.close(1000, "test_done");

    // Cancel gate before Slack ref arrives -> setSlackRef reports alreadyTerminal: true
    await SELF.fetch(`https://ding-edge.workers.dev/v1/gates/${g1.gate.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const gateStub = env.GATE_DO.getByName(g1.gate.id);
    const refRes = await gateStub.setSlackRef("C123", "1700000000.000100");
    expect(refRes.alreadyTerminal).toBe(true);
    expect(refRes.gate?.status).toBe("canceled");

    // 6. Public POST /v1/pair rate-limits after 20 requests from the same IP
    const rlIp = "203.0.113.42";
    let got429 = false;
    for (let i = 0; i < 22; i++) {
      const r = await SELF.fetch("https://ding-edge.workers.dev/v1/pair", {
        method: "POST",
        headers: { "CF-Connecting-IP": rlIp },
      });
      if (r.status === 429) {
        expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });
});
