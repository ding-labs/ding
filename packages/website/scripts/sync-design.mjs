import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const dest = resolve(here, "../site/assets");

mkdirSync(dest, { recursive: true });

const files = [
  ["design/tokens.css", "tokens.css"],
  ["design/assets/mark.svg", "mark.svg"],
  ["design/assets/bell-yellow.svg", "bell-yellow.svg"],
  ["design/assets/bell-red.svg", "bell-red.svg"],
  ["design/assets/social.svg", "social.svg"],
  ["design/assets/social.png", "social.png"],
];

for (const [srcRel, outName] of files) {
  copyFileSync(resolve(root, srcRel), resolve(dest, outName));
}
