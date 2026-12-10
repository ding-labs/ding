import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_BASE_URL = "https://ding-edge.zuchka.workers.dev";

export interface DingConfig {
  baseUrl: string;
  token: string;
  workspaceId?: string;
}

export function getConfigPath(): string {
  if (process.env.DING_CONFIG) return process.env.DING_CONFIG;
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "ding", "config.json");
}

export function loadConfigFile(): Partial<DingConfig> {
  const path = getConfigPath();
  try {
    const raw = readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<DingConfig>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveConfigFile(cfg: DingConfig): string {
  const path = getConfigPath();
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
  return path;
}

export function resolveRuntimeConfig(overrides?: { url?: string; token?: string }): DingConfig {
  const file = loadConfigFile();
  const baseUrl = (overrides?.url || process.env.DING_URL || file.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const token = (overrides?.token || process.env.DING_TOKEN || file.token || "").trim();
  return { baseUrl, token, workspaceId: file.workspaceId };
}
