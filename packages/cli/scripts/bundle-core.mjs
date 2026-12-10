import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const cliDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const coreDist = resolve(cliDir, "../core/dist");
const cliDist = resolve(cliDir, "dist");
const embeddedCoreDir = join(cliDist, "_core");

if (!existsSync(join(coreDist, "index.js"))) {
  console.error("Missing packages/core/dist/index.js — build @ding-ing/core before ding-ing.");
  process.exit(1);
}

rmSync(embeddedCoreDir, { recursive: true, force: true });
cpSync(coreDist, embeddedCoreDir, { recursive: true });

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (full === embeddedCoreDir) continue;
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (full.endsWith(".js") || full.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

const coreEntry = join(embeddedCoreDir, "index.js");
for (const file of walk(cliDist)) {
  const rel = relative(dirname(file), coreEntry).replace(/\\/g, "/");
  const spec = rel.startsWith(".") ? rel : `./${rel}`;
  const raw = readFileSync(file, "utf8");
  const rewritten = raw.replaceAll('"@ding-ing/core"', `"${spec}"`).replaceAll("'@ding-ing/core'", `'${spec}'`);
  if (rewritten.includes("@ding-ing/core")) {
    throw new Error(`Unresolved @ding-ing/core reference remaining in ${file}`);
  }
  if (rewritten !== raw) {
    writeFileSync(file, rewritten, "utf8");
  }
}

chmodSync(join(cliDist, "bin.js"), 0o755);
