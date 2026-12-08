import { readFileSync, existsSync } from "node:fs";
const root = new URL("../../", import.meta.url);
const dir = new URL("workers/docs/site/", root);
const channels = JSON.parse(
  readFileSync(new URL("channels.json", dir), "utf8"),
);
if (!channels.complete)
  throw new Error("Refusing to deploy current-only docs; build all channels");
const expected = JSON.parse(
  readFileSync(new URL("content/docs-versions.json", root), "utf8"),
).archives;
if (JSON.stringify(channels.archives) !== JSON.stringify(expected))
  throw new Error("Archive catalog drift; rebuild docs");
for (const path of [
  "index.html",
  "preview/index.html",
  "search/search_index.json",
  ...expected.map((a) => a.path + "/index.html"),
]) {
  if (!existsSync(new URL(path, dir)))
    throw new Error(`Missing published channel asset: ${path}`);
}
console.log("Complete documentation artifact verified");

const tellTail = JSON.parse(readFileSync(new URL("content/tell-tail.json", root), "utf8"));
const site = new URL("workers/tell-tail/dist/", root);
const tellTailGuides = [
  "install", "watch", "commands", "history", "servers", "reliability", "doctor",
  "incidents", "logs", "metrics", "parsing", "alerts", "privacy", "troubleshooting",
];
// Links in released clients and older instructions may have no inbound links in today's site.
const bookmarks = {
  "": ["install", "explore-ai-activity", "inspect-desktop-mcp-logs", "your-first-log-stream", "go-further"],
  "usage/": ["install-and-try-it", "ai-activity", "mcp-diagnostics", "webhook-alerts", "tool-call-tracing"],
  "desktop-activity/": ["investigate-reliability", "investigate-reliability-unreleased",
    "save-and-reopen-a-frozen-incident", "saved-reliability-history", "workspace-context-and-codex-cli-history",
    "diagnose-collection-with-doctor"],
  "plugin-tracing/": ["persistent-macos-setup", "local-call-inspection"],
  "mcp/": ["supported-sources", "cli-options"],
};
for (const [path, ref] of [["docs/", tellTail.docsRef], ["docs/next/", tellTail.previewRef]]) {
  for (const asset of ["index.html", "mcp/index.html", "reliability.ndjson", "search/search_index.json"]) {
    if (!existsSync(new URL(path + asset, site))) throw new Error("Missing Tell-Tail asset: " + path + asset);
  }
  const channel = new URL(path, site);
  for (const [slug, anchors] of Object.entries(bookmarks)) {
    const html = readFileSync(new URL(slug + "index.html", channel), "utf8");
    for (const anchor of anchors) {
      if (!html.includes(`id="${anchor}"`)) throw new Error(`Missing bookmark: ${path}${slug}#${anchor}`);
    }
  }
  const preview = path === "docs/next/";
  const guides = preview ? [...tellTailGuides, "sources"] : tellTailGuides;
  const install = readFileSync(new URL("install/index.html", channel), "utf8");
  if (preview && !install.includes(ref)) throw new Error("Preview install instructions must use the pinned revision");
  for (const slug of ["", ...guides]) {
    const file = new URL(slug ? slug + "/index.html" : "index.html", channel);
    const html = readFileSync(file, "utf8");
    const shots = [...html.matchAll(/<figure class="shot">.*?<img [^>]*src="([^"]+)"[^>]*>.*?<figcaption>[^<]+<\/figcaption>/g)];
    if (!shots.length) throw new Error(`Missing captioned example on ${path}${slug}`);
    for (const [, src] of shots) {
      if (!existsSync(new URL(src, file))) throw new Error(`Missing product screenshot: ${src}`);
    }
  }
  const info = JSON.parse(readFileSync(new URL(path + "build-info.json", site), "utf8"));
  if (info.source !== ref || info.version !== tellTail.version || info.channel !== (preview ? "preview" : "stable"))
    throw new Error("Tell-Tail documentation source drift; rebuild docs");
}
