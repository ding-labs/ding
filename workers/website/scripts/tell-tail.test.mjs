import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const dist = new URL("../dist/", import.meta.url);
const tellTailDist = new URL("../../tell-tail/dist/", import.meta.url);
const html = readFileSync(new URL("index.html", tellTailDist), "utf8");
const build = JSON.parse(readFileSync(new URL("build-info.json", dist)));
const homeUrl = (build.preview ? build.tellTail.previewWebsiteUrl : build.tellTail.websiteUrl) + "/";
const docs = homeUrl + "docs/";
const guideRoot = build.preview ? "/docs/next/" : "/docs/";
const installer = build.tellTail.websiteUrl + "/install.sh";
test("Tell-Tail has its own install flow, repository, and license", () => {
  assert.match(html, /href="#install" aria-label="Install Tell-Tail"/);
  assert.doesNotMatch(html, /Create account|>Apache-2.0</);
  assert.ok(html.includes(`href="${guideRoot}"`));
  assert.ok(html.includes('Created and maintained by <a href="https://github.com/zuchka">Matt Abrams</a>'));
  assert.doesNotMatch(html, /Ding Labs|href="https:\/\/ding\.ing/);
  assert.ok(html.includes(`href="${build.tellTail.repositoryUrl}/blob/${build.tellTail.releaseRef}/LICENSE"`));
  assert.ok(html.includes(`<code>curl -fsSL ${installer} | bash\n~/.local/bin/tell-tail --demo --window 5</code>`));
  assert.ok(html.includes(`href="${installer}"`));
  assert.match(html, /brew install ding-labs\/tap\/tell-tail/);
  assert.ok(html.includes(`cargo install tell-tail --version ${build.tellTail.version} --locked`));
  assert.ok(html.includes("Free &amp; open source"));
  assert.ok(html.includes("Runs locally"));
  assert.ok(html.includes("No account"));
  assert.doesNotMatch(html, /\{\{\w+\}\}/);
});
test("the optional Codex catalog follows the standalone install options", () => {
  const sectionStart = html.indexOf('<section id="use-in-codex"');
  const cargo = html.indexOf("cargo install tell-tail");
  assert.ok(html.indexOf("brew install ding-labs/tap/tell-tail") < cargo && cargo < sectionStart);
  const section = html.slice(sectionStart, html.indexOf("</section>", sectionStart));
  const button = section.match(/<a class="button primary" href="([^"]+)">Use in Codex<\/a>/);
  assert.ok(button, "Use in Codex is a link styled as a button");
  assert.equal(button[1], "codex://plugins/install/tell-tail?marketplace=tell-tail-plugins");
  assert.ok(section.includes("Apple Silicon"));
  assert.ok(section.includes("Add a marketplace"));
  assert.ok(section.includes('<code id="catalog-source">zuchka/tell-tail-plugins</code>'));
  assert.ok(section.includes('id="copy-catalog" hidden>Copy catalog</button>'));
  assert.ok(section.includes('href="https://github.com/zuchka/tell-tail-plugins"'));
});
test("Tell-Tail is discoverable and has product-specific share metadata", () => {
  assert.ok(readFileSync(new URL("sitemap.xml", tellTailDist), "utf8").includes(`<loc>${homeUrl}</loc>`));
  assert.match(html, /rel="canonical" href="https:\/\/tell-tail\.dev\/"/);
  assert.match(html, /<title>Tell-Tail — Watch your AI coding agent work/);
  const image = readFileSync(new URL("assets/tell-tail/monitor-social.png", tellTailDist));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
  const version = createHash("sha256").update(image).digest("hex").slice(0, 12);
  assert.ok(html.includes(`property="og:image" content="https://tell-tail.dev/assets/tell-tail/monitor-social.png?v=${version}"`));
  assert.match(html, /property="og:image:alt" content="Tell-Tail showing eight synthetic Codex calls/);
});

test("the initial HTML leads with one file and a release-compatible demo", () => {
  assert.match(html, /id="hero-title".*tell-tail app.log.*id="install".*id="features".*id="activity".*id="mcp"/s);
  assert.match(html, /my-app 2&gt;&amp;1 \| tell-tail/);
  assert.match(html, /tell-tail app\.log --output web --open/);
  assert.doesNotMatch(html, /tell-tail app\.log --open|Feature category|Chat turn/);
  assert.match(html, /tell-tail ai --demo --open/);
  assert.match(html, /tell-tail mcp --demo --open/);
  assert.ok(html.includes(`href="${guideRoot}logs/"`));
  for (const path of ["commands/", "watch/#tracing", "servers/", "privacy/", "next/"]) {
    assert.ok(html.includes(`href="/docs/${path}"`), path);
  }
  if (build.preview) {
    for (const name of ["terminal", "terminal-inspect", "sources-wide", "watch-4"]) {
      assert.ok(html.includes(`data-src="/docs/next/screens/${name}.png"`));
    }
    assert.ok(html.includes('href="/docs/next/install/"'));
    return;
  }
  assert.doesNotMatch(html, /src="\/docs\/next\/screens/);
  for (const name of ["flow", "errors", "quiet", "resume"]) {
    assert.ok(html.includes(`data-frame="${name}"`));
    const png = readFileSync(new URL(`assets/tell-tail/terminal-${name}.png`, tellTailDist));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1444, 960]);
  }
});

test("the light homepage keeps its mark and lilac fox beside the log walkthrough", () => {
  assert.ok(html.includes('<meta name="color-scheme" content="light">'));
  assert.ok(html.includes('<h1 id="hero-title">See what’s busy, <br>what’s gone quiet <br>and <em>what failed.</em></h1>'));
  const fox = "assets/tell-tail/fox-lilac.webp";
  assert.ok(html.includes(`src="/${fox}" width="1536" height="1024" loading="lazy"`));
  const image = readFileSync(new URL(fox, tellTailDist));
  assert.equal(image.toString("ascii", 8, 12), "WEBP");
  assert.deepEqual(image, readFileSync(new URL("../../../design/" + fox, import.meta.url)));
  for (const file of ["home.css", "home.js"]) {
    const path = "assets/tell-tail/" + file;
    const version = createHash("sha256").update(readFileSync(new URL(path, tellTailDist))).digest("hex").slice(0, 12);
    assert.ok(html.includes(`"/${path}?v=${version}"`));
  }
});

test("the homepage features Tell-Tail before the detailed Ding sections", () => {
  const home = readFileSync(new URL("index.html", dist), "utf8");
  const feature = home.indexOf('class="tell-tail-feature"');
  assert.ok(home.includes("Tell-Tail by Matt Abrams"));
  assert.ok(feature > 0 && feature < home.indexOf('id="cloud"'));
  assert.ok(home.includes(`href="${homeUrl}">Explore Tell-Tail`));
  assert.ok(home.includes(`href="${docs}"`));
});

test("former landing page and docs URLs keep their destinations and query parameters", async () => {
  const website = (await import("../src/worker.js")).default;
  const guides = (await import("../../docs/src/worker.js")).default;
  const moved = [
    [website, "www.ding.ing/tell-tail", "/"],
    [website, "ding.ing/tell-tail/index.html", "/"],
    [website, "ding.ing/assets/tell-tail/dashboard.png", "/assets/tell-tail/dashboard.png"],
    [guides, "docs.ding.ing/tell-tail", "/docs/"],
    [guides, "docs.ding.ing/tell-tail/mcp/", "/docs/mcp/"],
    [guides, "docs.ding.ing/tell-tail/next/mcp/index.html", "/docs/next/mcp/"],
    [guides, "docs.ding.ing/tell-tail/next/search/search_index.json", "/docs/next/search/search_index.json"],
  ];
  for (const [worker, old, path] of moved) {
    const response = await worker.fetch(new Request("https://" + old + "?from=old"), {});
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("location"), "https://tell-tail.dev" + path + "?from=old");
  }
  const assets = { fetch: () => new Response("unrelated", { status: 404 }) };
  assert.equal((await guides.fetch(new Request("https://docs.ding.ing/tell-tailored"), { ASSETS: assets })).status, 404);
});
