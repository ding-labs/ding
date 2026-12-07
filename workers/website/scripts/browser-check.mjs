import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { checkTellTailGuides } from "./tell-tail-guides.mjs";
import { assertSharedDesign } from "../../../design/check-browser.mjs";
import { loadProduct } from "../../../scripts/web/product.mjs";
const root = new URL("../../../", import.meta.url);
const product = loadProduct(root);
const artifacts = new URL("artifacts/public-surfaces/", root);
await mkdir(artifacts, { recursive: true });
const children = [];
async function freePort() {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
async function serve(surface, existing) {
  if (existing) return existing;
  const port = await freePort();
  const cwd = new URL(`workers/${surface}/`, root);
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("workers/website/node_modules/wrangler/bin/wrangler.js", root)),
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
    ],
    {
      cwd,
      detached: process.platform !== "win32",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  children.push(child);
  let logs = "";
  child.stdout.on("data", (d) => (logs += d));
  child.stderr.on("data", (d) => (logs += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null)
      throw new Error(`${surface} preview exited: ${logs}`);
    try {
      if ((await fetch(url)).ok) return url;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${surface} preview did not start: ${logs}`);
}
let browser;
const report = { pages: [], errors: [], checks: [], performance: [] };
try {
  const website = await serve("website", process.env.SITE_URL);
  const docs = await serve("docs", process.env.DOCS_URL);
  const tellTail = await serve("tell-tail", process.env.TELL_TAIL_URL);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
  const routes = [
    ["home", website + "/"],
    ["tell-tail", tellTail + "/"],
    ["console", website + "/console/"],
    ["examples", website + "/examples/"],
    ["docs", docs + "/"],
    ["tell-tail-docs", tellTail + "/docs/"],
    ["tell-tail-dashboard-docs", tellTail + "/docs/dashboard/"],
    ["tell-tail-preview-docs", tellTail + "/docs/next/"],
    ["tell-tail-mcp-docs", tellTail + "/docs/mcp/"],
    ["tell-tail-preview-mcp-docs", tellTail + "/docs/next/mcp/"],
    ["quickstart", docs + product.quickstartPath],
    ["reference", docs + "/reference/manifest/"],
    ["console-help", docs + "/console/"],
    ["preview-docs", docs + "/preview/"],
    ["legacy-docs", docs + "/legacy/v0.14.0/"],
  ];
  for (const theme of ["light", "dark"])
    for (const width of [375, 768, 1024, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      for (const [name, url] of routes) {
        const page = await context.newPage();
        page.on("pageerror", (error) =>
          report.errors.push(`${name}: ${error.message}`),
        );
        const response = await page.goto(url, { waitUntil: "networkidle" });
        assert.equal(response.status(), 200);
        if (name === "tell-tail") {
          const heading = page.locator("h1");
          assert.equal(await heading.textContent(), "Your agent finished. Did it work?");
          assert.equal(await page.locator(".story img").evaluate(img => img.naturalWidth), 1536);
          assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light");
        }
        if (url.startsWith(website)) {
          const account = page.locator(".account-actions").getByRole("link", { name: "Create account", exact: true });
          assert.ok(await account.isVisible(), `${name}/${theme}/${width}: account entry is visible`);
          assert.equal(await account.getAttribute("href"), "https://cloud.ding.ing/auth/login");
          if (name === "home") {
            const primary = page.locator(".hero .button.primary");
            assert.ok(await primary.isVisible());
            assert.equal(await primary.getAttribute("href"), "https://cloud.ding.ing/auth/login");
          }
        }
        await assertSharedDesign(
          page,
          name.startsWith("tell-tail") ? (name === "tell-tail" ? "tell-tail" : "tell-tail-docs") : url.startsWith(docs) ? "docs" : "website",
        );
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        );
        if (overflow)
          report.errors.push(
            `${name}/${theme}/${width}: horizontal page overflow`,
          );
        if (width === 375 || width === 1440) {
          const accessibility = await new AxeBuilder({ page }).analyze();
          for (const violation of accessibility.violations.filter((v) =>
            ["serious", "critical"].includes(v.impact),
          ))
            report.errors.push(
              `${name}/${theme}/${width}: ${violation.id} ${violation.nodes.map((n) => n.target.join(" ")).join(", ")}`,
            );
        }
        if (width === 375 || width === 1440)
          await page.screenshot({
            path: fileURLToPath(
              new URL(`${name}-${theme}-${width}.png`, artifacts),
            ),
            fullPage: true,
          });
        report.pages.push({ name, theme, width, status: response.status() });
        await page.close();
      }
      await context.close();
    }
  await checkTellTail(browser, tellTail);
  await checkTellTailGuides(browser, tellTail);
  // A repeatable cold mobile profile; record the origin to distinguish local and hosted runs.
  for (const [name, url] of routes.filter(([name]) =>
    ["home", "quickstart"].includes(name),
  )) {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      colorScheme: "light",
    });
    const mobilePage = await context.newPage();
    const session = await context.newCDPSession(mobilePage);
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 1_600_000 / 8,
      uploadThroughput: 750_000 / 8,
    });
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await mobilePage.addInitScript(() => {
      window.pageVitals = { lcp: null, cls: 0 };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.pageVitals.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (!entry.hadRecentInput) window.pageVitals.cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await mobilePage.goto(url, { waitUntil: "networkidle" });
    const metrics = await mobilePage.evaluate(() => {
      const requests = [
        ...performance.getEntriesByType("navigation"),
        ...performance.getEntriesByType("resource"),
      ];
      return {
        transferBytes: requests.reduce(
          (sum, entry) => sum + entry.transferSize,
          0,
        ),
        unmeasuredCrossOriginRequests: requests
          .filter(
            (entry) =>
              new URL(entry.name).origin !== location.origin &&
              !entry.transferSize,
          )
          .map((entry) => entry.name),
        requests: requests.map((entry) => ({
          path: new URL(entry.name).pathname,
          transferBytes: entry.transferSize,
        })),
        firstContentfulPaintMs: performance.getEntriesByName(
          "first-contentful-paint",
        )[0]?.startTime,
        largestContentfulPaintMs: window.pageVitals.lcp,
        cumulativeLayoutShift: window.pageVitals.cls,
      };
    });
    report.performance.push({
      name,
      origin: new URL(url).origin,
      profile:
        "375x812 CSS px, DPR 3, cold cache, 4x CPU, 150ms latency, 1.6Mbps down / 750Kbps up",
      ...metrics,
    });
    if (name === "home")
      assert.ok(
        metrics.transferBytes <= 1024 * 1024,
        "Website initial transfer exceeds 1 MiB",
      );
    await context.close();
  }
  const page = await browser.newPage({
    viewport: { width: 1024, height: 900 },
  });
  await page.goto(website + "/");
  await page.getByRole("button", { name: "Recovery", exact: true }).click();
  await page
    .getByRole("button", { name: "Recovery", exact: true })
    .evaluate((el) => {
      if (el.getAttribute("aria-pressed") !== "true")
        throw new Error("Recovery control failed");
    });
  assert.equal(
    await page.locator("[data-demo-event]").textContent(),
    "Recovered",
  );
  await page.getByRole("button", { name: "Firing", exact: true }).click();
  assert.equal(await page.locator("[data-demo-event]").textContent(), "Firing");
  const theme = page.getByRole("button", { name: /Color theme:/ });
  await theme.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await page.reload();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await page.keyboard.press("Tab");
  // A 1024px physical display at 200% zoom exposes 512 CSS pixels.
  // CSS body.zoom does not update media queries and is not browser zoom.
  const zoomContext = await browser.newContext({
    viewport: { width: 512, height: 450 },
    deviceScaleFactor: 2,
  });
  const zoomPage = await zoomContext.newPage();
  for (const url of [website + "/", docs + product.quickstartPath]) {
    await zoomPage.goto(url);
    assert.equal(
      await zoomPage.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      ),
      false,
      `200% zoom reflow: ${url}`,
    );
  }
  await zoomContext.close();
  const noJS = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 375, height: 900 },
  });
  const staticPage = await noJS.newPage();
  await staticPage.goto(website + "/");
  assert.ok(await staticPage.getByRole("heading", { level: 1 }).isVisible());
  assert.ok(
    await staticPage
      .locator(".hero")
      .getByRole("link", { name: "Get started with Ding Cloud" })
      .isVisible(),
  );
  await noJS.close();
  for (const base of [website, docs, tellTail]) {
    assert.equal((await fetch(base + "/missing-page")).status, 404);
    assert.equal((await fetch(base + "/missing-asset.js")).status, 404);
  }
  assert.equal(
    (await fetch(website + "/console", { redirect: "manual" })).status,
    307,
  );
  const legacy = await fetch(website + "/recipes/mlflow", {
    redirect: "manual",
  });
  assert.equal(legacy.status, 301);
  assert.match(
    legacy.headers.get("location"),
    /legacy\/v0\.14\.0\/recipes\/mlflow\//,
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(docs + "/");
  await page.getByTitle("Switch to light theme", { exact: true }).click();
  assert.equal(
    await page.locator("body").getAttribute("data-md-color-scheme"),
    "default",
  );
  const lightBackground = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  await page.reload();
  assert.equal(
    await page.locator("body").getAttribute("data-md-color-scheme"),
    "default",
  );
  await page.getByTitle("Switch to dark theme", { exact: true }).click();
  assert.notEqual(
    await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
    lightBackground,
  );
  await page
    .getByRole("textbox", { name: "Search", exact: true })
    .fill("idempotency");
  await page.waitForFunction(() =>
    document
      .querySelector(".md-search-result__meta")
      ?.textContent?.includes("matching"),
  );
  assert.ok((await page.locator(".md-search-result__link").count()) > 0);
  report.checks = [
    "fixture controls",
    "keyboard theme control and persistence",
    "200% zoom",
    "no-JavaScript content",
    "Cloud account links on mobile and desktop",
    "Worker 404s",
    "trailing slash",
    "legacy redirect",
    "docs search",
    "Tell-Tail quickstart, guide navigation, screenshot, sample download and search",
    "docs manual theme overrides system preference and persists",
  ];
  await writeFile(
    new URL("report.json", artifacts),
    JSON.stringify(report, null, 2),
  );
  assert.deepEqual(report.errors, []);
  console.log(
    `Passed ${report.pages.length} page/theme/viewport checks; accessibility, search, routing, and interactions. Screenshots: ${fileURLToPath(artifacts)}`,
  );
} finally {
  await writeFile(
    new URL("report.json", artifacts),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  for (const child of children) {
    try {
      process.platform === "win32"
        ? child.kill()
        : process.kill(-child.pid, "SIGTERM");
    } catch {}
  }
}

async function checkTellTail(browser, origin) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.goto(origin + "/#use-in-codex");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.copied = text; } },
    });
  });
  await page.locator("#copy-catalog").click();
  assert.equal(await page.evaluate(() => window.copied), "zuchka/tell-tail-plugins");
  await page.locator(".copy").click();
  assert.equal(await page.evaluate(() => window.copied), await page.locator("#install code").textContent());
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.locator(".copy").click();
  assert.equal(await page.evaluate(() => getSelection().toString()), await page.locator("#install code").textContent());
  const button = name => page.getByRole("button", { name, exact: true });
  assert.equal(await page.locator("#command-result code").innerText(), "test parse_request failed");
  await page.locator(".steps button").first().click();
  assert.ok(await page.locator("#script-result").isVisible());
  await button("Tool calls").click();
  const value = page.locator('.sample-detail[aria-live="polite"] .number');
  assert.equal(await value.innerText(), "240 ms");
  await page.locator(".graph [aria-pressed=true]").press("ArrowLeft");
  assert.equal(await value.innerText(), "212 ms");
  await button("MCP servers").click();
  assert.equal(await value.innerText(), "10:41:08");
  await page.locator(".events button").nth(1).click();
  assert.equal(await value.innerText(), "10:41:03");
  await button("App logs").click();
  assert.equal(await value.innerText(), "38%");
  await button("Chat turn").click();
  assert.ok(await page.locator("#script-result").isVisible());
  const topicRows = await page.locator(".topics button").evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().top));
  assert.equal(new Set(topicRows).size, 1, "desktop feature links align below their lists");
  await page.setViewportSize({ width: 375, height: 812 });
  const topics = page.locator(".topics button");
  for (const [index, count] of [14, 28, 21].entries()) {
    await topics.nth(index).click();
    assert.equal(await page.locator("dialog[open] dt").count(), count);
    assert.ok(await page.locator("dialog").evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Escape");
    assert.ok(await topics.nth(index).evaluate(el => el === document.activeElement));
  }
  await topics.first().click();
  await page.getByLabel("Feature category").selectOption("1");
  assert.equal(await page.locator("dialog[open] dt").count(), 28);
  assert.equal(await page.locator("dialog a").getAttribute("href"), "/docs/servers/");
  await button("Close features").click();
  await page.close();
}
