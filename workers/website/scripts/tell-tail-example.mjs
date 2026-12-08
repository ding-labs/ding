import { escapeHtml as e } from "../../../scripts/web/product.mjs";

// The released site follows one demo run. Preview uses the guide bundle's
// monitor captures so the site and the walkthrough always show the same UI.
const release = [
  ["flow", "06s", "Flowing", "At 6 seconds, 83 entries per second and no errors.", "Lines are arriving at 83 per second. So far, the demo has logged no errors."],
  ["errors", "22s", "Errors", "At 22 seconds the terminal shows a 49.76% error ratio and recent upstream timeouts.", "Traffic is steady, but nearly half the lines are errors. The newest messages show upstream timeouts."],
  ["quiet", "29s", "Quiet", "At 29 seconds, zero entries per second. The last record arrived 5.6 seconds ago.", "The stream is quiet. No new lines have arrived for over five seconds. The reader is still connected."],
  ["resume", "36s", "Resumed", "At 36 seconds, 83 entries per second and no new errors in the five-second window.", "Traffic is back. The latest five seconds are clear, and earlier timeouts are still visible below."],
];
const monitor = [
  ["terminal", "48 × 14", "Watch", "A small terminal following api.log with three HTTP 504 errors.", "Three marks on the right lead to three checkout timeouts. The newest one took three seconds."],
  ["terminal-inspect", "48 × 14", "Inspect", "Inspect shows the retained log record for the request.", "Inspect holds the record while collection continues. Esc returns to the same moment. Space catches up."],
  ["sources-wide", "80 × 24", "Sources", "Four time strips with the selected API log in the bottom dock.", "The API is busy. The worker has been quiet for 47 seconds. Choose a source to see its evidence below."],
  ["watch-4", "Browser", "Split view", "Four sources beside the selected API log and its three timeout previews.", "The same minute in the browser. The worker, tool calls and server stay visible alongside the API errors."],
];

export function tellTailExample(preview, version) {
  const choices = preview ? monitor : release;
  const selected = preview ? 0 : 1;
  const [name, , , alt, note] = choices[selected];
  const src = id => preview ? `/docs/next/screens/${id}.png` : `/assets/tell-tail/terminal-${id}.png`;
  const heading = preview ? '<a href="/docs/next/install/">Build this preview ↗</a>' : 'Terminal demo';
  const label = preview ? "Unreleased" : "v" + e(version);
  const controls = choices.map(([id, step, title, description, caption], index) =>
    `<button aria-pressed="${index === selected}" data-frame="${id}" data-src="${src(id)}" data-alt="${e(description)}" data-caption="${e(caption)}"><span>${step}</span> ${title}</button>`);
  return `<figure class="replay" aria-label="Synthetic log example">
    <div class="replay-heading"><span>${heading}</span><span>${label} · synthetic data</span></div>
    <a class="frame" href="${src(name)}" aria-label="Open the full-size capture">
      <img src="${src(name)}" width="${preview ? 906 : 1444}" height="${preview ? 600 : 960}" fetchpriority="high" alt="${e(alt)}">
    </a>
    <div class="moments" role="group" aria-label="${preview ? 'Explore the monitor' : 'Jump to a moment in the demo'}" hidden>
      ${controls.join("\n      ")}
    </div>
    <figcaption aria-live="polite">${e(note)}</figcaption>
  </figure>`;
}
