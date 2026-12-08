import { escapeHtml as e } from "../../../scripts/web/product.mjs";

const views = [
  { id: "terminal", label: "Terminal", icon: '<path d="m6 8 4 4-4 4m7 0h5"/>' },
  { id: "browser", label: "Browser", icon: '<path d="M2 9h20M6 6h.1M9 6h.1"/>' },
];

const modes = [
  {
    id: "watch",
    label: "Watch",
    alt: "Codex selected beside api.log, worker.log and docs MCP. Eight calls, one failure.",
    caption: "Eight calls. One failed. Select Inspect to see the result.",
  },
  {
    id: "inspect",
    label: "Inspect",
    alt: "Codex call #11. The host completed the call and the process exited with code 1.",
    caption: "The host completed the call. The tests exited with code 1.",
  },
];

export function tellTailExample(preview, version) {
  const src = (view, mode) => `/assets/tell-tail/frames/${view}-${mode}.png`;
  const interfaces = views.map(({ id, label, icon }) =>
    `<button type="button" aria-pressed="${id === "terminal"}" data-view="${id}">
      <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none"
        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="2" y="3" width="20" height="18" rx="3"/>${icon}</svg>${label}</button>`);
  const controls = modes.map(({ id, label, alt }) =>
    `<button type="button" aria-pressed="${id === "watch"}" data-mode="${id}"
      data-terminal="${src("terminal", id)}" data-browser="${src("browser", id)}"
      data-alt="${e(alt)}">${label}</button>`);
  const initial = src("terminal", "watch");
  return `<figure class="replay" aria-label="One Codex call in Tell-Tail">
    <div class="replay-heading" hidden>
      <div class="views" role="group" aria-label="Interface">${interfaces.join("")}</div>
      <div class="moments" role="group" aria-label="Explore the same call">${controls.join("")}</div>
    </div>
    <a class="frame" href="${initial}" aria-label="Open the full-size terminal Watch capture">
      <img src="${initial}" width="906" height="600" fetchpriority="high" alt="Terminal Watch. ${e(modes[0].alt)}">
    </a>
    <figcaption>
      <span class="captions" aria-live="polite">${modes.map(mode =>
        `<span data-caption-for="${mode.id}" aria-hidden="${mode.id !== "watch"}">${e(mode.caption)}</span>`).join("")}</span>
      <small>${preview ? "Preview" : "v" + e(version)} · Synthetic data</small>
    </figcaption>
    <noscript>
      <a href="${src("terminal", "inspect")}">Terminal Inspect</a> ·
      <a href="${src("browser", "watch")}">Browser Watch</a> ·
      <a href="${src("browser", "inspect")}">Browser Inspect</a>
    </noscript>
  </figure>`;
}
