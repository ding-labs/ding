import { describe, expect, it } from "vitest";
import {
  EXIT_APPROVED,
  EXIT_CANCELED,
  EXIT_CUSTOM,
  EXIT_DENIED,
  EXIT_TIMEOUT,
  GateRequestSchema,
  base64UrlDecode,
  base64UrlEncode,
  canonicalJson,
  createApiKey,
  createWorkspaceId,
  exitCodeForGate,
  generateVapidKeyPair,
  parseApiKey,
  parseOptionsFlag,
  scrubText,
  signDecision,
  timingSafeEqualStrings,
} from "../src/index.js";

describe("scrubText", () => {
  it("redacts high-confidence secrets while preserving surrounding diagnostics", () => {
    const fakeOpenAi = ["sk", "proj", "abc123def456ghi789jkl012mno345"].join("-");
    const fakeGh = ["ghp", "1234567890abcdefghijklmnopqrstuv"].join("_");
    const fakeAws = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const fakeSlack = ["xoxb", "1234567890", "abcdef1234567890"].join("-");
    const sample = [
      "diff --git a/config.env b/config.env",
      `+OPENAI_API_KEY=${fakeOpenAi}`,
      `+GITHUB_TOKEN=${fakeGh}`,
      `+AWS_KEY=${fakeAws}`,
      `+SLACK=${fakeSlack}`,
      "+DB_URL=postgres://admin:supersecretpass@db.internal:5432/prod",
      "+Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "+DING_TOKEN=ding_w12345678abc_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "exit status 42: connection refused",
    ].join("\n");

    const res = scrubText(sample);
    expect(res.truncated).toBe(false);
    expect(res.scrubbedCount).toBeGreaterThanOrEqual(7);
    expect(res.text).toContain("diff --git a/config.env b/config.env");
    expect(res.text).toContain("exit status 42: connection refused");
    expect(res.text).toContain("postgres://admin:[REDACTED:uri_password]@db.internal:5432/prod");
    expect(res.text).not.toContain(fakeOpenAi);
    expect(res.text).not.toContain(fakeGh);
    expect(res.text).not.toContain(fakeAws);
    expect(res.text).not.toContain(fakeSlack);
    expect(res.text).not.toContain("supersecretpass");
    expect(res.text).not.toContain("ding_w12345678abc_");
  });

  it("redacts bare SECRET/TOKEN/PASSWORD/API_KEY, lowercase keys, webhooks, npm/whsec/pypi, and >8KiB PEM keys", () => {
    const canaries = [
      "TOKEN=super_secret_token_999999",
      "SECRET=super_secret_value_999999",
      "PASSWORD=super_secret_password_99",
      "API_KEY=super_secret_api_key_999",
      "password=myLowercaseSecret99",
      "client_secret: super_secret_yaml_value",
      '{"apiKey": "my_json_secret_12345"}',
      ["npm", "1234567890abcdefghijklmnopqrstuvwxyz"].join("_"),
      ["whsec", "1234567890abcdefghijklmnopqrstuv"].join("_"),
      ["pypi", "AgEIcHlwaS5vcmcCJDEyMzQ1Njc4OTA"].join("-"),
      ["https://hooks.slack.com/services", "T00000000", "B00000000", "XXXXXXXXXXXXXXXXXXXXXXXX"].join("/"),
      ["https://discord.com/api/webhooks", "123456789012345678", "abcdefghijklmnopqrstuvwxyz0123456789"].join("/"),
      "DB_PASS=abc1234",
      `-----BEGIN RSA PRIVATE KEY-----\n${"A".repeat(9000)}\n-----END RSA PRIVATE KEY-----`,
    ];

    for (const c of canaries) {
      const res = scrubText(c, 65_536);
      expect(res.scrubbedCount, `Failed to scrub: ${c.slice(0, 40)}`).toBeGreaterThanOrEqual(1);
      expect(res.text).toContain("[REDACTED:");
    }

    // Typed provider tokens inside env assignments must NOT be double-scrubbed or leave dangling brackets
    const ghEnv = scrubText(`GITHUB_TOKEN=${["ghp", "1234567890abcdefghijklmnopqrstuv"].join("_")}`);
    expect(ghEnv.text).toBe("GITHUB_TOKEN=[REDACTED:github_token]");
    expect(ghEnv.scrubbedCount).toBe(1);
  });

  it("does NOT falsely redact benign config metadata keys", () => {
    const benign = [
      "TOKEN_ENDPOINT=https://auth.example.com/oauth/token",
      "MY_TOKEN_ENDPOINT=https://auth.example.com/oauth/token",
      "APP_PASSWORD_POLICY=strict_min_12_chars",
      "MY_API_KEY_HEADER=X-Custom-Api-Header",
      "SECRET_MOUNT_PATH=/var/run/secrets/app",
      "pwd=/Users/zuchka/code/ding",
    ];

    for (const b of benign) {
      const res = scrubText(b);
      expect(res.scrubbedCount, `False positive on: ${b}`).toBe(0);
      expect(res.text).toBe(b);
    }
  });

  it("truncates safely on UTF-8 boundaries", () => {
    const emoji = "🔔".repeat(100);
    const res = scrubText(emoji, 64);
    expect(res.truncated).toBe(true);
    expect(new TextEncoder().encode(res.text).byteLength).toBeLessThanOrEqual(64);
    expect(res.text.endsWith("\n... [truncated]")).toBe(true);
  });
});

describe("tokens, base64url, VAPID, and receipts", () => {
  it("round-trips base64url and generates valid P-256 VAPID keypairs", async () => {
    const sample = new Uint8Array([0, 1, 254, 255, 42]);
    expect(Array.from(base64UrlDecode(base64UrlEncode(sample)))).toEqual(Array.from(sample));

    const kp = await generateVapidKeyPair();
    const pub = base64UrlDecode(kp.publicKey);
    expect(pub.byteLength).toBe(65);
    expect(pub[0]).toBe(0x04);
    expect(kp.privateKey.length).toBeGreaterThanOrEqual(42);
  });

  it("creates and parses workspace-prefixed API keys", () => {
    const wsId = createWorkspaceId();
    const key = createApiKey(wsId);
    const parsed = parseApiKey(key);
    expect(parsed).toEqual({ workspaceId: wsId, raw: key });
    expect(parseApiKey("ding_bad_short")).toBeNull();
  });

  it("compares secrets in constant time and produces deterministic HMAC receipts", async () => {
    expect(await timingSafeEqualStrings("abc123", "abc123")).toBe(true);
    expect(await timingSafeEqualStrings("abc123", "abc124")).toBe(false);
    expect(await timingSafeEqualStrings("short", "muchlongerstring")).toBe(false);

    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    const h1 = await signDecision("secret-hex", {
      gateId: "g123",
      requestDigest: "deadbeef",
      status: "resolved",
      optionId: "approve",
      decidedVia: "web_push_card",
      decidedAt: "2026-12-09T00:00:00.000Z",
    });
    const h2 = await signDecision("secret-hex", {
      gateId: "g123",
      requestDigest: "deadbeef",
      status: "resolved",
      optionId: "approve",
      decidedVia: "web_push_card",
      decidedAt: "2026-12-09T00:00:00.000Z",
    });
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });
});

describe("schemas and exit codes", () => {
  it("rejects duplicate option ids and maps outcomes to exit codes", () => {
    const bad = GateRequestSchema.safeParse({
      title: "Deploy?",
      options: [
        { id: "dup", label: "One", style: "primary", outcome: "approve" },
        { id: "dup", label: "Two", style: "danger", outcome: "deny" },
      ],
    });
    expect(bad.success).toBe(false);

    const parsedOpts = parseOptionsFlag("Ship,Abort,Defer");
    expect(parsedOpts.map((o) => [o.id, o.outcome])).toEqual([
      ["ship", "approve"],
      ["abort", "deny"],
      ["defer", "custom"],
    ]);

    expect(
      exitCodeForGate({
        status: "resolved",
        options: parsedOpts,
        decision: { status: "resolved", optionId: "ship", outcome: "approve", decidedVia: "slack", decidedAt: "now", decisionHash: "h" },
      }),
    ).toBe(EXIT_APPROVED);
    expect(
      exitCodeForGate({
        status: "resolved",
        options: parsedOpts,
        decision: { status: "resolved", optionId: "abort", outcome: "deny", decidedVia: "slack", decidedAt: "now", decisionHash: "h" },
      }),
    ).toBe(EXIT_DENIED);
    expect(
      exitCodeForGate({
        status: "resolved",
        options: parsedOpts,
        decision: { status: "resolved", optionId: "defer", outcome: "custom", decidedVia: "slack", decidedAt: "now", decisionHash: "h" },
      }),
    ).toBe(EXIT_CUSTOM);
    expect(exitCodeForGate({ status: "timed_out", options: parsedOpts })).toBe(EXIT_TIMEOUT);
    expect(exitCodeForGate({ status: "canceled", options: parsedOpts })).toBe(EXIT_CANCELED);
  });
});
