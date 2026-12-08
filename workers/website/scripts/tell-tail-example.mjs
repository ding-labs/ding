import { escapeHtml as e } from "../../../scripts/web/product.mjs";

const frames = [
  {
    id: "agent-watch",
    label: "Watch",
    alt: "Codex selected beside api.log, worker.log and docs MCP. Eight calls, one failure.",
    caption: "Eight calls. One failed. Select Inspect to see how the command ended.",
  },
  {
    id: "agent-inspect",
    label: "Inspect",
    alt: "Inspect shows Host Completed and Process exit 1 for the same Codex call.",
    caption: "The host completed the call. The test process exited with code 1.",
  },
];

export function tellTailExample(preview, version) {
  const root = preview ? "/docs/next/screens/" : "/docs/screens/";
  const src = frame => root + frame.id + ".png";
  const first = frames[0];
  const controls = frames.map(frame =>
    `<button type="button" aria-pressed="${frame === first}" data-frame="${frame.id}"
      data-src="${src(frame)}" data-alt="${e(frame.alt)}" data-caption="${e(frame.caption)}">${frame.label}</button>`);
  return `<figure class="replay" aria-label="Synthetic Codex tool call in a terminal">
    <div class="replay-heading">
      <div class="moments" role="group" aria-label="Explore the same call" hidden>${controls.join("")}</div>
      <span>${preview ? "Preview" : "v" + e(version)} · Synthetic data</span>
    </div>
    <a class="frame" href="${src(first)}" aria-label="Open the full-size terminal capture">
      <img src="${src(first)}" width="906" height="600" fetchpriority="high" alt="${e(first.alt)}">
    </a>
    <figcaption aria-live="polite">Eight calls. One failed. <a href="${src(frames[1])}">Inspect the result ↗</a></figcaption>
  </figure>`;
}
