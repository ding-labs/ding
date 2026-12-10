import { base64UrlDecode, base64UrlEncode } from "@ding-ing/core";

async function importAesKey(secretMaterial: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secretMaterial));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptWithKey(prefix: "env1" | "ws1", plaintext: string, keyMaterial: string): Promise<string> {
  const key = await importAesKey(keyMaterial);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${prefix}.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ct))}`;
}

async function decryptWithKey(ivB64: string, ctB64: string, keyMaterial: string): Promise<string> {
  const key = await importAesKey(keyMaterial);
  const iv = base64UrlDecode(ivB64);
  const data = base64UrlDecode(ctB64);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(pt);
}

/**
 * Key-versioned AES-256-GCM encryption so enabling or rotating ENCRYPTION_KEY
 * never bricks existing encrypted workspace secrets.
 */
export async function encryptWorkspaceSecret(
  plaintext: string,
  env: Env,
  workspaceSigningSecret: string,
): Promise<string> {
  if (env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 16) {
    return encryptWithKey("env1", plaintext, env.ENCRYPTION_KEY);
  }
  console.warn(
    JSON.stringify({
      event: "encryption_key_missing_fallback",
      message: "ENCRYPTION_KEY is not set; encrypting with workspace signing secret",
    }),
  );
  return encryptWithKey("ws1", plaintext, workspaceSigningSecret);
}

export async function decryptWorkspaceSecret(
  ciphertext: string,
  env: Env,
  workspaceSigningSecret: string,
): Promise<string> {
  const parts = ciphertext.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error("Invalid encrypted secret format");
  }
  const [prefix, ivB64, ctB64] = parts;
  if (prefix === "env1") {
    if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 16) {
      throw new Error("ENCRYPTION_KEY is required to decrypt env1 secret");
    }
    return decryptWithKey(ivB64, ctB64, env.ENCRYPTION_KEY);
  }
  if (prefix === "ws1") {
    return decryptWithKey(ivB64, ctB64, workspaceSigningSecret);
  }
  if (prefix === "v1") {
    // Legacy v1 compatibility: try env key first, then workspace signing secret
    if (env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 16) {
      try {
        return await decryptWithKey(ivB64, ctB64, env.ENCRYPTION_KEY);
      } catch {
        // fall through to workspace key
      }
    }
    return decryptWithKey(ivB64, ctB64, workspaceSigningSecret);
  }
  throw new Error(`Unknown encrypted secret prefix: ${prefix}`);
}
