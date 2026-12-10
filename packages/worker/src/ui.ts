function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function layout(opts: { title: string; manifestStart?: string; body: string; script?: string }): string {
  const manifestHref = opts.manifestStart
    ? `/manifest.webmanifest?start=${encodeURIComponent(opts.manifestStart)}`
    : "/manifest.webmanifest";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="referrer" content="no-referrer" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#0b0f17" />
  <link rel="manifest" href="${escapeHtml(manifestHref)}" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <title>${escapeHtml(opts.title)}</title>
  <style>
    :root { color-scheme: dark; --bg: #0b0f17; --card: #131a26; --border: #233044; --text: #f3f6fb; --muted: #93a1b5; --accent: #22c55e; --danger: #ef4444; --warn: #f59e0b; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif; background: var(--bg); color: var(--text); min-height: 100dvh; padding: env(safe-area-inset-top) 16px calc(24px + env(safe-area-inset-bottom)); }
    .wrap { max-width: 680px; margin: 20px auto; }
    .nav { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 18px; color: var(--text); text-decoration: none; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); display: inline-block; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 20px; margin-bottom: 16px; }
    h1 { font-size: 20px; margin: 0 0 8px; line-height: 1.3; }
    h2 { font-size: 15px; margin: 0 0 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    p { margin: 0 0 12px; color: var(--muted); line-height: 1.5; font-size: 15px; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; font-size: 12px; color: var(--muted); }
    .pill { background: #1c2738; border: 1px solid var(--border); padding: 3px 9px; border-radius: 999px; font-family: ui-monospace, SFMono-Regular, monospace; }
    .pill.ok { color: #86efac; border-color: #166534; }
    .pill.danger { color: #fca5a5; border-color: #7f1d1d; }
    .pill.warn { color: #fde68a; border-color: #78350f; }
    pre { margin: 12px 0; padding: 12px; background: #070a10; border: 1px solid var(--border); border-radius: 10px; overflow-x: auto; font-size: 12.5px; line-height: 1.45; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; max-height: 360px; white-space: pre-wrap; word-break: break-word; }
    .diff-add { color: #86efac; }
    .diff-del { color: #fca5a5; }
    .btns { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-top: 14px; }
    button, .btn { appearance: none; border: 1px solid var(--border); background: #1c2738; color: var(--text); font-size: 15px; font-weight: 600; padding: 13px 16px; border-radius: 12px; cursor: pointer; text-align: center; text-decoration: none; display: inline-block; }
    button:active { transform: scale(0.99); }
    button.primary { background: var(--accent); color: #052e16; border-color: var(--accent); }
    button.danger { background: var(--danger); color: #fff; border-color: var(--danger); }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    input, textarea, select { width: 100%; background: #070a10; color: var(--text); border: 1px solid var(--border); border-radius: 10px; padding: 11px 12px; font-size: 15px; font-family: inherit; margin-bottom: 10px; }
    textarea { min-height: 76px; resize: vertical; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); }
    .row:last-child { border-bottom: none; }
    .small { font-size: 12.5px; color: var(--muted); }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .hidden { display: none; }
    a { color: #86efac; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="nav">
      <a class="brand" href="/inbox"><span class="dot"></span>ding.ing</a>
      <a class="small" href="/inbox">Inbox</a>
    </div>
    ${opts.body}
  </div>
  ${opts.script ? `<script>${opts.script}</script>` : ""}
</body>
</html>`;
}

export function renderLandingHtml(origin: string): string {
  return layout({
    title: "Ding — Human-in-the-Loop Gates for AI Agents & CI/CD",
    body: `
      <div class="card">
        <h1>Fail-closed human gates for agents &amp; CI/CD.</h1>
        <p>Block an autonomous coding agent, script, or GitHub Action until you tap Approve, Deny, or send a steering reply from your phone or Slack.</p>
        <pre># From the ding repo checkout:
node packages/cli/dist/bin.js init
node packages/cli/dist/bin.js gate "Deploy production?" --diff --options Ship,Abort --timeout 15m</pre>
        <div class="btns">
          <a class="btn" href="/inbox">Open Inbox</a>
        </div>
      </div>
      <div class="card">
        <h2>Edge Endpoint</h2>
        <p class="mono small">${escapeHtml(origin)}</p>
      </div>
    `,
  });
}

export function renderPairHtml(pairCode: string, vapidPublicKey: string): string {
  return layout({
    title: "Pair Device — Ding",
    manifestStart: `/pair/${pairCode}`,
    body: `
      <div class="card">
        <h1>Pair this device with Ding</h1>
        <p id="pair-subtitle">Link your phone to receive lockscreen approvals and unlock your terminal session.</p>
        <div id="ios-guide" class="card hidden" style="background:#0f172a;border-color:#1e3a5f">
          <h2>iPhone Setup (Required for iOS Push)</h2>
          <p>1. Tap Safari's <strong>Share</strong> button below.<br/>2. Choose <strong>Add to Home Screen</strong>.<br/>3. Open <strong>Ding</strong> from your Home Screen — you will land right back on this pairing step.</p>
        </div>
        <input id="device-label" type="text" placeholder="Device name (e.g. Mike's iPhone)" maxlength="80" />
        <div class="btns">
          <button id="btn-push" class="primary">Enable Push &amp; Pair</button>
          <button id="btn-nopush">Pair without Push</button>
        </div>
        <p id="status" class="small" style="margin-top:12px"></p>
      </div>
    `,
    script: `
      const PAIR_CODE = ${safeInlineJson(pairCode)};
      const VAPID_PUB = ${safeInlineJson(vapidPublicKey)};
      const statusEl = document.getElementById("status");
      const iosGuide = document.getElementById("ios-guide");
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
      if (isIOS && !isStandalone) iosGuide.classList.remove("hidden");

      function urlBase64ToUint8Array(base64String) {
        const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
        const raw = atob(base64);
        return Uint8Array.from(raw, (c) => c.charCodeAt(0));
      }

      async function complete(withPush) {
        statusEl.textContent = "Pairing...";
        let subscription = undefined;
        try {
          if (withPush) {
            if (!VAPID_PUB) throw new Error("Server VAPID_PUBLIC_KEY is not configured yet.");
            if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
              throw new Error(isIOS && !isStandalone ? "Add to Home Screen first on iOS to enable Push." : "Web Push is not supported in this browser.");
            }
            const perm = await Notification.requestPermission();
            if (perm !== "granted") throw new Error("Notification permission denied.");
            const reg = await navigator.serviceWorker.register("/sw.js");
            await navigator.serviceWorker.ready;
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUB),
              });
            }
            const json = sub.toJSON();
            subscription = { endpoint: json.endpoint, keys: json.keys };
          }
          const deviceLabel = document.getElementById("device-label").value.trim() || undefined;
          const res = await fetch("/v1/pair/" + encodeURIComponent(PAIR_CODE) + "/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription, deviceLabel }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error((data.error && data.error.message) || "Pairing failed");
          statusEl.textContent = "Paired! Your terminal is now authenticated. Redirecting to Inbox...";
          setTimeout(() => { window.location.href = "/inbox"; }, 900);
        } catch (err) {
          statusEl.textContent = "Error: " + (err && err.message ? err.message : String(err));
        }
      }
      document.getElementById("btn-push").addEventListener("click", () => complete(true));
      document.getElementById("btn-nopush").addEventListener("click", () => complete(false));
    `,
  });
}

/**
 * Generic HTML shell for /g/:id.
 * Intentionally contains ZERO gate title/context/secrets in HTML so link-preview bots see nothing.
 */
export function renderGateCardShell(gateId: string): string {
  return layout({
    title: "Ding — Decision",
    body: `
      <div id="gate-card" class="card">
        <p class="small">Loading gate…</p>
      </div>
    `,
    script: `
      const GATE_ID = ${safeInlineJson(gateId)};
      const card = document.getElementById("gate-card");

      function getActionToken() {
        const hash = window.location.hash || "";
        const m = hash.match(/(?:^|[#&])t=([A-Za-z0-9_-]+)/);
        return m ? m[1] : null;
      }

      function authHeaders() {
        const tok = getActionToken();
        const h = { "Content-Type": "application/json" };
        if (tok) h["Authorization"] = "DingAction " + tok;
        return h;
      }

      function esc(s) {
        return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
      }

      function renderContext(ctx) {
        if (!ctx || !ctx.content) return "";
        const lines = ctx.content.split("\\n").map((line) => {
          if (ctx.kind === "diff" && line.startsWith("+") && !line.startsWith("+++")) return '<span class="diff-add">' + esc(line) + '</span>';
          if (ctx.kind === "diff" && line.startsWith("-") && !line.startsWith("---")) return '<span class="diff-del">' + esc(line) + '</span>';
          return esc(line);
        }).join("\\n");
        const label = ctx.label ? '<div class="small mono">' + esc(ctx.label) + '</div>' : "";
        const scrubBadge = ctx.scrubbedCount ? '<span class="pill warn">Scrubbed ' + esc(ctx.scrubbedCount) + ' secret(s)</span>' : "";
        return label + scrubBadge + '<pre>' + lines + '</pre>';
      }

      async function loadGate() {
        try {
          const res = await fetch("/v1/gates/" + encodeURIComponent(GATE_ID), { headers: authHeaders() });
          const data = await res.json();
          if (!res.ok) throw new Error((data.error && data.error.message) || ("HTTP " + res.status));
          renderGate(data.gate);
        } catch (err) {
          card.innerHTML = '<h1>Unable to open gate</h1><p>' + esc(err.message || err) + '</p>';
        }
      }

      function renderGate(g) {
        const src = g.source ? [g.source.agent || g.source.kind, g.source.repo, g.source.ref].filter(Boolean).join(" · ") : "ding.ing";
        const statusClass = g.status === "resolved" ? "ok" : (g.status === "timed_out" || g.status === "canceled") ? "danger" : "warn";
        let html = '<div class="meta"><span class="pill ' + statusClass + '">' + esc(g.status) + '</span><span class="pill">' + esc(src) + '</span><span class="pill">' + esc(g.id) + '</span></div>';
        html += '<h1>' + esc(g.title) + '</h1>';
        if (g.body) html += '<p>' + esc(g.body) + '</p>';
        html += renderContext(g.context);

        if (g.status === "pending") {
          if (g.allowReply) {
            html += '<textarea id="reply" placeholder="Optional steering reply (tap keyboard mic for voice)…"></textarea>';
          }
          html += '<div class="btns">' + g.options.map((o) =>
            '<button class="' + (o.style === "primary" ? "primary" : o.style === "danger" ? "danger" : "") + '" data-opt="' + esc(o.id) + '">' + esc(o.label) + '</button>'
          ).join("") + '</div>';
          html += '<p id="err" class="small" style="margin-top:10px;color:#fca5a5"></p>';
        } else if (g.decision) {
          html += '<div class="card" style="margin-top:14px;background:#070a10">';
          html += '<h2>Decision Recorded</h2>';
          if (g.decision.optionLabel) html += '<p style="color:#f3f6fb"><strong>' + esc(g.decision.optionLabel) + '</strong> via ' + esc(g.decision.decidedVia) + '</p>';
          if (g.decision.reply) html += '<p>Reply: ' + esc(g.decision.reply) + '</p>';
          html += '<p class="small mono">Receipt: ' + esc(g.decision.decisionHash.slice(0, 24)) + '…</p>';
          html += '</div>';
        }
        card.innerHTML = html;

        card.querySelectorAll("button[data-opt]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const optionId = btn.getAttribute("data-opt");
            const replyEl = document.getElementById("reply");
            const reply = replyEl ? replyEl.value.trim() : "";
            card.querySelectorAll("button").forEach((b) => (b.disabled = true));
            try {
              const res = await fetch("/v1/gates/" + encodeURIComponent(GATE_ID) + "/decide", {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ optionId, ...(reply ? { reply } : {}) }),
              });
              const data = await res.json();
              if (!res.ok) {
                if (data.gate) { renderGate(data.gate); return; }
                throw new Error((data.error && data.error.message) || "Failed");
              }
              renderGate(data.gate);
            } catch (err) {
              const errEl = document.getElementById("err");
              if (errEl) errEl.textContent = err.message || String(err);
              card.querySelectorAll("button").forEach((b) => (b.disabled = false));
            }
          });
        });
      }

      loadGate();
    `,
  });
}

export function renderInboxHtml(vapidPublicKey: string): string {
  return layout({
    title: "Inbox — Ding",
    manifestStart: "/inbox",
    body: `
      <div class="card">
        <h2>Recent Gates &amp; Notifications</h2>
        <div id="inbox-list"><p class="small">Loading…</p></div>
      </div>

      <div class="card">
        <h2>Push &amp; Slack Channels</h2>
        <p id="channel-status" class="small"></p>
        <div class="btns" style="margin-bottom:14px">
          <button id="btn-enable-push" class="primary">Enable Web Push Here</button>
          <button id="btn-test-ding">Send Test Ding</button>
        </div>
        <details>
          <summary style="cursor:pointer;font-size:14px;color:#93a1b5;margin-bottom:10px">Configure Slack Bot (Block Kit Interactive)</summary>
          <input id="slack-bot" type="password" placeholder="Slack Bot Token (xoxb-...)" />
          <input id="slack-secret" type="password" placeholder="Slack Signing Secret" />
          <input id="slack-channel" type="text" placeholder="Channel or DM ID (C... or D...)" />
          <div class="btns">
            <button id="btn-save-slack" class="primary">Save Slack</button>
            <button id="btn-del-slack" class="danger">Remove Slack</button>
          </div>
        </details>
        <p id="channel-msg" class="small" style="margin-top:10px"></p>
      </div>

      <div class="card">
        <h2>API Keys (CLI / MCP / GitHub Actions)</h2>
        <div style="display:flex;gap:8px;margin-bottom:10px">
          <input id="key-label" type="text" placeholder="Key label (e.g. GitHub Actions)" style="margin:0" />
          <select id="key-scope" style="width:130px;margin:0">
            <option value="all">all</option>
            <option value="gate">gate</option>
            <option value="notify">notify</option>
          </select>
        </div>
        <button id="btn-new-key" class="primary" style="width:100%">Generate Scoped Key</button>
        <pre id="new-key-out" class="hidden"></pre>
        <div id="key-list" style="margin-top:12px"></div>
      </div>
    `,
    script: `
      const VAPID_PUB = ${safeInlineJson(vapidPublicKey)};
      function esc(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"); }
      function urlBase64ToUint8Array(base64String) {
        const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
        return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      }

      async function refresh() {
        const res = await fetch("/v1/inbox");
        if (res.status === 401) {
          document.getElementById("inbox-list").innerHTML = '<p>This browser is not paired yet. Run <code>ding init</code> in your terminal and scan the pairing link.</p>';
          return;
        }
        const data = await res.json();
        document.getElementById("channel-status").textContent =
          "Push devices: " + data.pushCount + "  ·  Slack: " + (data.slackConfigured ? ("connected (" + data.slackChannelId + ")") : "not configured");

        const list = document.getElementById("inbox-list");
        if (!data.items || data.items.length === 0) {
          list.innerHTML = '<p class="small">No dings yet. Tap "Send Test Ding" below or run <code>ding notify "Hello"</code>.</p>';
        } else {
          list.innerHTML = data.items.map((it) => {
            const cls = it.status === "resolved" || it.status === "notified" ? "ok" : it.status === "pending" ? "warn" : "danger";
            const link = it.mode === "gate" ? '<a href="/g/' + esc(it.id) + '">' + esc(it.title) + '</a>' : '<span>' + esc(it.title) + '</span>';
            const sub = it.decision && it.decision.optionLabel
              ? (it.decision.optionLabel + (it.decision.reply ? " — " + it.decision.reply : ""))
              : (it.body ? it.body : new Date(it.createdAt).toLocaleString());
            return '<div class="row"><div><div>' + link + '</div><div class="small">' + esc(sub) + '</div></div><span class="pill ' + cls + '">' + esc(it.status) + '</span></div>';
          }).join("");
        }

        const keyList = document.getElementById("key-list");
        keyList.innerHTML = (data.keys || []).map((k) =>
          '<div class="row"><div><div class="mono">' + esc(k.label) + ' <span class="pill">' + esc(k.scope) + '</span></div><div class="small">' + esc(k.id) + (k.revokedAt ? " · revoked" : "") + '</div></div>' +
          (k.revokedAt ? "" : '<button class="danger" style="padding:6px 10px;font-size:12px" data-revoke="' + esc(k.id) + '">Revoke</button>') + '</div>'
        ).join("");
        keyList.querySelectorAll("button[data-revoke]").forEach((b) => {
          b.addEventListener("click", async () => {
            await fetch("/v1/keys/" + encodeURIComponent(b.getAttribute("data-revoke")), { method: "DELETE" });
            refresh();
          });
        });
      }

      document.getElementById("btn-enable-push").addEventListener("click", async () => {
        const msg = document.getElementById("channel-msg");
        try {
          if (!VAPID_PUB) throw new Error("VAPID_PUBLIC_KEY not configured on server");
          const perm = await Notification.requestPermission();
          if (perm !== "granted") throw new Error("Permission denied");
          const reg = await navigator.serviceWorker.register("/sw.js");
          await navigator.serviceWorker.ready;
          let sub = await reg.pushManager.getSubscription();
          if (!sub) {
            sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUB) });
          }
          const json = sub.toJSON();
          const res = await fetch("/v1/channels/push", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
          });
          if (!res.ok) throw new Error("Failed to save subscription");
          msg.textContent = "Web Push enabled on this device.";
          refresh();
        } catch (err) {
          msg.textContent = "Push error: " + (err.message || err);
        }
      });

      document.getElementById("btn-test-ding").addEventListener("click", async () => {
        const msg = document.getElementById("channel-msg");
        const res = await fetch("/v1/channels/test", { method: "POST" });
        const data = await res.json();
        msg.textContent = res.ok ? ("Sent! Push: " + data.channels.webPush.sent + ", Slack: " + data.channels.slack.sent) : "Failed to send test ding";
        refresh();
      });

      document.getElementById("btn-save-slack").addEventListener("click", async () => {
        const msg = document.getElementById("channel-msg");
        const res = await fetch("/v1/channels/slack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            botToken: document.getElementById("slack-bot").value.trim(),
            signingSecret: document.getElementById("slack-secret").value.trim(),
            channelId: document.getElementById("slack-channel").value.trim(),
          }),
        });
        const data = await res.json();
        msg.textContent = res.ok ? "Slack channel saved." : ("Slack error: " + ((data.error && data.error.message) || res.status));
        refresh();
      });

      document.getElementById("btn-del-slack").addEventListener("click", async () => {
        await fetch("/v1/channels/slack", { method: "DELETE" });
        document.getElementById("channel-msg").textContent = "Slack channel removed.";
        refresh();
      });

      document.getElementById("btn-new-key").addEventListener("click", async () => {
        const label = document.getElementById("key-label").value.trim() || "CI / Agent Key";
        const scope = document.getElementById("key-scope").value;
        const res = await fetch("/v1/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label, scope }),
        });
        const data = await res.json();
        if (res.ok) {
          const out = document.getElementById("new-key-out");
          out.textContent = "Save now (shown once):\\n" + data.apiKey;
          out.classList.remove("hidden");
          refresh();
        }
      });

      refresh();
    `,
  });
}
