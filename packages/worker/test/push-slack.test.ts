import { describe, expect, it } from "vitest";
import {
  base64UrlDecode,
  base64UrlEncode,
  generateVapidKeyPair,
  hmacSha256Hex,
} from "@ding-ing/core";
import {
  MAX_WEB_PUSH_ENCRYPTED_BYTES,
  compactWebPushPayload,
  createVapidAuthHeader,
  encryptWebPushPayload,
} from "../src/push.js";
import { verifySlackSignature } from "../src/slack.js";
import { decryptWorkspaceSecret, encryptWorkspaceSecret } from "../src/crypto-box.js";

async function hmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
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

describe("Web Push RFC 8291, VAPID ES256, and key-versioned crypto-box", () => {
  it("encrypts an aes128gcm payload that round-trip decrypts cleanly with subscriber keys", async () => {
    const uaKeys = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    )) as CryptoKeyPair;
    const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
    const authSecret = new Uint8Array(16);
    crypto.getRandomValues(authSecret);

    const plaintext = JSON.stringify({ id: "g123", title: "Deploy v1?", url: "https://ding.ing/g/g123#t=abc" });
    const encrypted = await encryptWebPushPayload(
      plaintext,
      base64UrlEncode(uaPublicRaw),
      base64UrlEncode(authSecret),
    );

    const salt = encrypted.slice(0, 16);
    const rs = new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0, false);
    const idLen = encrypted[20]!;
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);
    const asPublicRaw = encrypted.slice(21, 21 + idLen);
    const ciphertext = encrypted.slice(21 + idLen);

    const asPublicKey = await crypto.subtle.importKey(
      "raw",
      asPublicRaw,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const sharedBits = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: asPublicKey }, uaKeys.privateKey, 256),
    );

    const enc = new TextEncoder();
    const prkKey = await hmacSha256(authSecret, sharedBits);
    const ikm = await hmacSha256(
      prkKey,
      concatBytes(enc.encode("WebPush: info\0"), uaPublicRaw, asPublicRaw, new Uint8Array([1])),
    );
    const prk = await hmacSha256(salt, ikm);
    const cek = (await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
    const nonce = (await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);

    const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
    const decryptedPadded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext));
    expect(decryptedPadded[decryptedPadded.length - 1]).toBe(2);
    const decrypted = new TextDecoder().decode(decryptedPadded.subarray(0, decryptedPadded.length - 1));
    expect(decrypted).toBe(plaintext);
  });

  it("caps 4 KiB Ding bodies below 4096B RFC 8188/APNs encrypted size and rejects oversized raw payloads", async () => {
    const uaKeys = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    )) as CryptoKeyPair;
    const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
    const authSecret = new Uint8Array(16);
    crypto.getRandomValues(authSecret);

    const compact = compactWebPushPayload({
      id: "g1234567890abcdef",
      mode: "gate",
      title: "A".repeat(140),
      body: "B".repeat(4096),
      url: "https://ding-edge.zuchka.workers.dev/g/g1234567890abcdef#t=" + "f".repeat(48),
      tag: "g1234567890abcdef",
    });
    const encrypted = await encryptWebPushPayload(
      JSON.stringify(compact),
      base64UrlEncode(uaPublicRaw),
      base64UrlEncode(authSecret),
    );
    expect(encrypted.byteLength).toBeLessThanOrEqual(MAX_WEB_PUSH_ENCRYPTED_BYTES);

    await expect(
      encryptWebPushPayload("X".repeat(4050), base64UrlEncode(uaPublicRaw), base64UrlEncode(authSecret)),
    ).rejects.toThrow(/4096|single-record/);
  });

  it("signs a verifiable ES256 VAPID JWT", async () => {
    const kp = await generateVapidKeyPair();
    const authHeader = await createVapidAuthHeader("https://web.push.apple.com/QSomeSub", {
      publicKey: kp.publicKey,
      privateKey: kp.privateKey,
      subject: "mailto:ops@ding.ing",
    });
    expect(authHeader.startsWith("vapid t=")).toBe(true);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(authHeader);
    expect(match).not.toBeNull();
    const jwt = match![1]!;
    const [h, p, s] = jwt.split(".");
    expect(h && p && s).toBeTruthy();

    const pubKey = await crypto.subtle.importKey(
      "raw",
      base64UrlDecode(kp.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pubKey,
      base64UrlDecode(s!),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it("decrypts ws1 secrets cleanly even after ENCRYPTION_KEY is later provisioned", async () => {
    const wsSecret = "workspace_signing_secret_abcdef0123456789";
    const envBefore = {} as Env;
    const fakeSlackA = ["xoxb", "secret", "token"].join("-");
    const fakeSlackB = ["xoxb", "env", "token"].join("-");
    const ct = await encryptWorkspaceSecret(fakeSlackA, envBefore, wsSecret);
    expect(ct.startsWith("ws1.")).toBe(true);

    const envAfter = { ENCRYPTION_KEY: "brand_new_prod_encryption_key_123456" } as Env;
    expect(await decryptWorkspaceSecret(ct, envAfter, wsSecret)).toBe(fakeSlackA);

    const ctEnv = await encryptWorkspaceSecret(fakeSlackB, envAfter, wsSecret);
    expect(ctEnv.startsWith("env1.")).toBe(true);
    expect(await decryptWorkspaceSecret(ctEnv, envAfter, wsSecret)).toBe(fakeSlackB);
  });

  it("rejects stale Slack timestamps beyond 5 minutes", async () => {
    const secret = "slack_signing_secret_xyz";
    const now = 1_700_000_000;
    const oldTs = String(now - 301);
    const body = "payload=hello";
    const sig = `v0=${await hmacSha256Hex(secret, `v0:${oldTs}:${body}`)}`;
    expect(await verifySlackSignature(secret, oldTs, sig, body, now)).toBe(false);

    const freshTs = String(now - 10);
    const freshSig = `v0=${await hmacSha256Hex(secret, `v0:${freshTs}:${body}`)}`;
    expect(await verifySlackSignature(secret, freshTs, freshSig, body, now)).toBe(true);
  });
});
