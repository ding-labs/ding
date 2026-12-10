import { readFileSync } from "node:fs";

function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fall back if bundled without adjacent package.json
  }
  return "0.16.0";
}

export const CLI_VERSION = readPackageVersion();
