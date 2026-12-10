export const MAX_CONTEXT_BYTES = 32_768;
const MAX_SCAN_CHARS = 262_144;

export interface ScrubResult {
  text: string;
  scrubbedCount: number;
  truncated: boolean;
}

interface ScrubRule {
  name: string;
  pattern: RegExp;
  replace: (...args: string[]) => string;
}

const SCRUB_RULES: readonly ScrubRule[] = [
  {
    name: "private_key",
    pattern: /-----BEGIN [A-Z0-9 ]{0,32}PRIVATE KEY-----[\s\S]{1,32768}?-----END [A-Z0-9 ]{0,32}PRIVATE KEY-----/g,
    replace: () => "[REDACTED:private_key]",
  },
  {
    name: "ding_token",
    pattern: /\bding_[a-z0-9]{6,24}_[a-fA-F0-9]{32,128}\b/g,
    replace: () => "[REDACTED:ding_token]",
  },
  {
    name: "github_token",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,255}\b|\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
    replace: () => "[REDACTED:github_token]",
  },
  {
    name: "aws_key",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replace: () => "[REDACTED:aws_key]",
  },
  {
    name: "slack_token",
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,255}\b/g,
    replace: () => "[REDACTED:slack_token]",
  },
  {
    name: "slack_webhook",
    pattern: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,32}\/B[A-Z0-9]{6,32}\/[A-Za-z0-9]{16,64}/g,
    replace: () => "[REDACTED:slack_webhook]",
  },
  {
    name: "discord_webhook",
    pattern: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{10,30}\/[A-Za-z0-9_-]{32,128}/g,
    replace: () => "[REDACTED:discord_webhook]",
  },
  {
    name: "stripe_webhook",
    pattern: /\bwhsec_[A-Za-z0-9]{20,255}\b/g,
    replace: () => "[REDACTED:stripe_webhook]",
  },
  {
    name: "npm_token",
    pattern: /\bnpm_[A-Za-z0-9]{20,255}\b/g,
    replace: () => "[REDACTED:npm_token]",
  },
  {
    name: "pypi_token",
    pattern: /\bpypi-[A-Za-z0-9_-]{20,255}\b/g,
    replace: () => "[REDACTED:pypi_token]",
  },
  {
    name: "google_key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replace: () => "[REDACTED:google_key]",
  },
  {
    name: "api_key",
    pattern: /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,255}\b/g,
    replace: () => "[REDACTED:api_key]",
  },
  {
    name: "jwt",
    pattern: /\beyJ[A-Za-z0-9_-]{10,512}\.eyJ[A-Za-z0-9_-]{10,2048}\.[A-Za-z0-9_-]{10,512}\b/g,
    replace: () => "[REDACTED:jwt]",
  },
  {
    name: "auth_header",
    pattern: /(Authorization\s*:\s*(?:Bearer|Basic|DingAction)\s+)([^\s"'\r\n]{6,512})/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:auth_header]`,
  },
  {
    name: "uri_password",
    pattern: /((?:https?|postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?|amqps?):\/\/[^:@/\s]{1,64}:)([^@/\s]{1,128})(@)/gi,
    replace: (_m, prefix, _secret, at) => `${prefix}[REDACTED:uri_password]${at}`,
  },
  {
    name: "env_secret",
    pattern:
      /(["']?\b(?:[A-Za-z0-9_-]{0,40}[_-])?(?:secret|token|password|passwd|pass|api_?key|private_?key|access_?key|signing_?key|credential)\b["']?)(\s*[=:]\s*)(["']?)(?!\[REDACTED:)([^\s"'`,;}\]\r\n]{6,256})\3/gi,
    replace: (_m, key, sep, quote) => `${key}${sep}${quote}[REDACTED:env_secret]${quote}`,
  },
];

export function truncateUtf8(input: string, maxBytes: number): { text: string; truncated: boolean } {
  const encoder = new TextEncoder();
  const encoded = encoder.encode(input);
  if (encoded.byteLength <= maxBytes) {
    return { text: input, truncated: false };
  }
  const suffix = "\n... [truncated]";
  const budget = Math.max(0, maxBytes - encoder.encode(suffix).byteLength);
  let end = budget;
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) {
    end--;
  }
  const decoder = new TextDecoder("utf-8", { fatal: false });
  return { text: decoder.decode(encoded.subarray(0, end)) + suffix, truncated: true };
}

export function scrubText(input: string, maxBytes = MAX_CONTEXT_BYTES): ScrubResult {
  let preTruncated = false;
  let text = input;
  if (text.length > MAX_SCAN_CHARS) {
    text = text.slice(0, MAX_SCAN_CHARS);
    preTruncated = true;
  }

  let scrubbedCount = 0;
  for (const rule of SCRUB_RULES) {
    text = text.replace(rule.pattern, (...args: unknown[]) => {
      const full = String(args[0]);
      const stringArgs = args.slice(0, -2).map((a) => (typeof a === "string" ? a : ""));
      const replaced = rule.replace(...stringArgs);
      if (replaced !== full) {
        scrubbedCount++;
      }
      return replaced;
    });
  }

  const bounded = truncateUtf8(text, maxBytes);
  return {
    text: bounded.text,
    scrubbedCount,
    truncated: preTruncated || bounded.truncated,
  };
}
