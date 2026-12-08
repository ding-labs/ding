import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const dist = new URL("../dist/", import.meta.url);
const tellTailDist = new URL("../../tell-tail/dist/", import.meta.url);
const html = readFileSync(new URL("index.html", tellTailDist), "utf8");
const build = JSON.parse(readFileSync(new URL("build-info.json", dist)));
const homeUrl = (build.preview ? build.tellTail.previewWebsiteUrl : build.tellTail.websiteUrl) + "/";
const guideRoot = build.preview ? "/docs/next/" : "/docs/";
const installer = build.tellTail.websiteUrl + "/install.sh";
test("Tell-Tail has its own install flow, repository, and license", () => {
  assert.match(html, /href="#install" aria-label="Install Tell-Tail"/);
  assert.doesNotMatch(html, /Create account|>Apache-2.0</);
  assert.ok(html.includes(`href="${guideRoot}"`));
  assert.ok(html.includes('Created and maintained by <a href="https://github.com/zuchka">Matt Abrams</a>'));
  assert.doesNotMatch(html, /Ding Labs|href="https:\/\/ding\.ing/);
  assert.ok(html.includes(`href="${build.tellTail.repositoryUrl}/blob/${build.tellTail.releaseRef}/LICENSE"`));
  assert.ok(html.includes(`<code>curl -fsSL ${installer} | bash\n~/.local/bin/tell-tail .</code>`));
  assert.ok(html.includes(`href="${installer}"`));
  assert.match(html, /brew install ding-labs\/tap\/tell-tail/);
  assert.ok(html.includes(`cargo install tell-tail --locked`));
  assert.ok(html.includes("Open source"));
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
test("plugin privacy distinguishes the chat filter from capture across projects", () => {
  const policy = readFileSync(new URL("privacy.html", tellTailDist), "utf8");
  assert.match(policy, /across local chats and projects/);
  assert.match(policy, /filters the results to the adjacent chat by default/);
  assert.ok(policy.includes(`href="${build.tellTail.websiteUrl}/docs/privacy/"`));
  assert.match(policy, /<strong>Sources<\/strong> in Watch/);
  for (const verb of ["preview", "disable", "purge"]) {
    assert.ok(policy.includes(`<code>tell-tail history ${verb}</code>`));
  }
});

test("Tell-Tail is discoverable and has product-specific share metadata", () => {
  assert.ok(readFileSync(new URL("sitemap.xml", tellTailDist), "utf8").includes(`<loc>${homeUrl}</loc>`));
  assert.match(html, /rel="canonical" href="https:\/\/tell-tail\.dev\/"/);
  assert.ok(html.includes("<title>Tell-Tail — tail -f for agents</title>"));
  assert.ok(html.includes('property="og:description" content="You tail your logs. Now tail your agents.'));
  const image = readFileSync(new URL("assets/tell-tail/monitor-social.png", tellTailDist));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
  const version = createHash("sha256").update(image).digest("hex").slice(0, 12);
  assert.ok(html.includes(`property="og:image" content="https://tell-tail.dev/assets/tell-tail/monitor-social.png?v=${version}"`));
  assert.ok(html.includes('property="og:image:alt" content="You tail your logs. Now tail your agents. Tell-Tail is tail -f for agents.'));
});

test("one project command leads to the same failed call in Watch and Inspect", () => {
  assert.match(html, /id="hero-title".*tell-tail \..*id="install".*id="features"/s);
  assert.ok(html.includes("my-app 2&gt;&amp;1 | tell-tail"));
  assert.ok(html.includes("tell-tail app.log --open"));
  assert.ok(html.includes('You tail your logs. <em>Now tail your agents.</em>'));
  assert.ok(html.includes('<p class="tagline"><code>tail -f</code> for agents.</p>'));
  assert.ok(html.includes("21 million logs/s") && html.includes("9.6 MB"));
  for (const page of ["sources/", "watch/#practice-with-a-browser-demo", "servers/", "privacy/", "benchmarks/"]) {
    assert.ok(html.includes(`href="${guideRoot}${page}"`), page);
  }
  for (const view of ["terminal", "browser"]) {
    for (const mode of ["watch", "inspect"]) {
      const path = `assets/tell-tail/frames/${view}-${mode}.png`;
      assert.ok(html.includes(`data-${view}="/${path}"`));
      assert.ok(html.includes(`href="/${path}"`), "Available without JavaScript");
      const image = readFileSync(new URL(path, tellTailDist));
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)],
        view === "terminal" ? [906, 600] : [1608, 1064]);
    }
  }
  assert.ok(html.includes('src="/assets/tell-tail/frames/terminal-watch.png" width="906" height="600"'));
  assert.doesNotMatch(html, /fox-lilac|--window 5|terminal-flow|--output web --open/);
});

test("the light homepage uses fingerprinted assets", () => {
  assert.ok(html.includes('<meta name="color-scheme" content="light">'));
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
  const promo = home.slice(feature, home.indexOf("</section>", feature));
  assert.ok(promo.includes("You tail your logs. <em>Now tail your agents.</em>"));
  assert.ok(promo.includes('<p class="tagline"><code>tail -f</code> for agents.</p>'));
  assert.ok(promo.includes('<pre aria-label="Choose or resume project sources in Tell-Tail"><code>tell-tail .</code>'));
  assert.ok(promo.includes(`href="${homeUrl}#install"`));
  assert.ok(promo.includes(`href="${homeUrl}${guideRoot.slice(1)}sources/"`));
  assert.doesNotMatch(promo, /--output web|--open/);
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
