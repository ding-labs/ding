const ALPHANUM = "abcdefghijklmnopqrstuvwxyz0123456789";

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function generateVapidKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const kp = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const privJwk = (await crypto.subtle.exportKey("jwk", kp.privateKey)) as JsonWebKey;
  if (!privJwk.d) throw new Error("Failed to export P-256 private key");
  return {
    publicKey: base64UrlEncode(pubRaw),
    privateKey: privJwk.d,
  };
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomAlnum(length: number): string {
  const bytes = new Uint8Array(length * 2);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length && out.length < length; i++) {
    const v = bytes[i]!;
    // Reject values >= 252 (36 * 7) to avoid modulo bias
    if (v < 252) {
      out += ALPHANUM[v % ALPHANUM.length]!;
    }
  }
  if (out.length < length) {
    return out + randomAlnum(length - out.length);
  }
  return out;
}

export function createWorkspaceId(): string {
  return `w${randomAlnum(11)}`;
}

export function createGateId(): string {
  return `g${randomAlnum(15)}`;
}

export function createApiKey(workspaceId: string): string {
  return `ding_${workspaceId}_${randomHex(32)}`;
}

export interface ParsedApiKey {
  workspaceId: string;
  raw: string;
}

const API_KEY_RE = /^ding_([a-z0-9]{8,24})_([a-f0-9]{48,128})$/;

export function parseApiKey(raw: string): ParsedApiKey | null {
  const trimmed = raw.trim();
  const match = API_KEY_RE.exec(trimmed);
  if (!match || !match[1]) return null;
  return { workspaceId: match[1], raw: trimmed };
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const raw = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  const buf = await crypto.subtle.digest("SHA-256", raw);
  return new Uint8Array(buf);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = await sha256Bytes(input);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (x: BufferSource, y: BufferSource) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(ha, hb);
  }
  let diff = 0;
  for (let i = 0; i < ha.length; i++) {
    diff |= ha[i]! ^ hb[i]!;
  }
  return diff === 0;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export interface DecisionSignInput {
  gateId: string;
  requestDigest: string;
  status: "resolved" | "timed_out" | "canceled";
  optionId?: string;
  reply?: string;
  decidedBy?: string;
  decidedVia: string;
  decidedAt: string;
}

export async function signDecision(signingSecret: string, input: DecisionSignInput): Promise<string> {
  return hmacSha256Hex(signingSecret, canonicalJson(input));
}
