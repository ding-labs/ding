import {
  base64UrlDecode,
  base64UrlEncode,
  truncateUtf8,
  type WebPushSubscription,
} from "@ding-ing/core";

export const MAX_WEB_PUSH_ENCRYPTED_BYTES = 4096;
const RFC8188_HEADER_BYTES = 86;
const AES_GCM_TAG_AND_DELIM_BYTES = 17;
export const MAX_WEB_PUSH_PLAINTEXT_BYTES =
  MAX_WEB_PUSH_ENCRYPTED_BYTES - RFC8188_HEADER_BYTES - AES_GCM_TAG_AND_DELIM_BYTES;

export interface VapidConfig {
  publicKey: string; // 65-byte uncompressed P-256 public key (base64url)
  privateKey: string; // 32-byte raw P-256 private scalar d (base64url)
  subject: string; // mailto:... or https://...
}

export interface WebPushPayload {
  id: string;
  mode: "notify" | "gate";
  title: string;
  body?: string;
  url: string;
  tag: string;
}

export interface WebPushSendResult {
  endpoint: string;
  ok: boolean;
  status: number;
  gone: boolean;
  error?: string;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = arrays.reduce((sum, a) => sum + a.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.byteLength;
  }
  return out;
}

async function hmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return new Uint8Array(sig);
}

/**
 * Bound push notification fields to stay safely under Apple Push / FCM 4096B encrypted limit.
 */
export function compactWebPushPayload(payload: WebPushPayload): WebPushPayload {
  const title = truncateUtf8(payload.title, 120).text;
  const body = payload.body !== undefined ? truncateUtf8(payload.body, 280).text : undefined;
  return {
    ...payload,
    title,
    ...(body !== undefined ? { body } : {}),
  };
}

/**
 * RFC 8291 + RFC 8188 (aes128gcm) Web Push payload encryption using pure Web Crypto.
 */
export async function encryptWebPushPayload(
  plaintext: string | Uint8Array,
  p256dhBase64Url: string,
  authBase64Url: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const enc = new TextEncoder();
  const ptBytes = typeof plaintext === "string" ? enc.encode(plaintext) : plaintext;
  if (ptBytes.byteLength > MAX_WEB_PUSH_PLAINTEXT_BYTES) {
    throw new Error(
      `Web Push plaintext (${ptBytes.byteLength} B) exceeds RFC 8188/APNs single-record limit (${MAX_WEB_PUSH_PLAINTEXT_BYTES} B)`,
    );
  }

  const uaPublicBytes = base64UrlDecode(p256dhBase64Url);
  const authSecret = base64UrlDecode(authBase64Url);
  if (uaPublicBytes.byteLength !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Invalid p256dh public key");
  }
  if (authSecret.byteLength !== 16) {
    throw new Error("Invalid Web Push auth secret");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;

  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));
  const sharedBits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPublicKey }, asKeyPair.privateKey, 256),
  );

  // RFC 8291 Section 3.3: IKM derivation
  const prkKey = await hmacSha256(authSecret, sharedBits);
  const keyInfo = concatBytes(enc.encode("WebPush: info\0"), uaPublicBytes, asPublicRaw, new Uint8Array([1]));
  const ikm = await hmacSha256(prkKey, keyInfo);

  // RFC 8188 Section 2.2/2.3: CEK and NONCE derivation
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const prk = await hmacSha256(salt, ikm);

  const cekFull = await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])));
  const cek = cekFull.slice(0, 16);

  const nonceFull = await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])));
  const nonce = nonceFull.slice(0, 12);

  // RFC 8188 Section 2.1: single final record delimited by 0x02
  const padded = concatBytes(ptBytes, new Uint8Array([2]));

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded));

  // Header: salt (16) || rs (4, uint32 BE = 4096) || idlen (1 = 65) || asPublicRaw (65)
  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rsBytes, new Uint8Array([asPublicRaw.byteLength]), asPublicRaw);

  return concatBytes(header, ciphertext);
}

/**
 * RFC 8292 VAPID ES256 JWT generation using pure Web Crypto.
 */
export async function createVapidAuthHeader(endpoint: string, vapid: VapidConfig): Promise<string> {
  const origin = new URL(endpoint).origin;
  const pubBytes = base64UrlDecode(vapid.publicKey);
  if (pubBytes.byteLength !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("Invalid VAPID_PUBLIC_KEY (expected 65-byte uncompressed P-256 key)");
  }

  const x = base64UrlEncode(pubBytes.subarray(1, 33));
  const y = base64UrlEncode(pubBytes.subarray(33, 65));
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x, y, d: vapid.privateKey },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payloadB64 = base64UrlEncode(
    enc.encode(JSON.stringify({ aud: origin, exp, sub: vapid.subject })),
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, enc.encode(signingInput)),
  );

  const jwt = `${signingInput}.${base64UrlEncode(sig)}`;
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

export async function sendWebPush(
  sub: WebPushSubscription,
  payload: WebPushPayload,
  vapid: VapidConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<WebPushSendResult> {
  try {
    const compact = compactWebPushPayload(payload);
    const [encrypted, authHeader] = await Promise.all([
      encryptWebPushPayload(JSON.stringify(compact), sub.keys.p256dh, sub.keys.auth),
      createVapidAuthHeader(sub.endpoint, vapid),
    ]);

    const res = await fetchImpl(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "600",
        Urgency: "high",
      },
      body: encrypted,
    });

    const gone = res.status === 404 || res.status === 410;
    if (!res.ok) {
      const errText = (await res.text()).slice(0, 200);
      return { endpoint: sub.endpoint, ok: false, status: res.status, gone, error: errText };
    }
    return { endpoint: sub.endpoint, ok: true, status: res.status, gone: false };
  } catch (err) {
    return {
      endpoint: sub.endpoint,
      ok: false,
      status: 0,
      gone: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
