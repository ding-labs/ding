import assert from "node:assert/strict";

// Exercise the built guides, including Material's search worker and clipboard.
export async function checkTellTailGuides(browser, origin) {
  for (const preview of [false, true]) {
    const base = preview ? "/docs/next/" : "/docs/";
    const context = await browser.newContext({
      viewport: { width: 1360, height: 900 },
      reducedMotion: "reduce",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const body = page.locator("article");
    const nav = page.locator(".md-nav--primary");
    const groups = nav.locator(":scope > ul > .md-nav__item--nested");
    const group = name => groups.locator(":scope > label").filter({ hasText: name });
    const clipboard = async index => {
      await body.locator(".md-clipboard").nth(index).click();
      return (await page.evaluate(() => navigator.clipboard.readText())).trim();
    };
    try {
      await page.goto(origin + base);
      const text = await body.innerText();
      assert.ok(text.trim().split(/\s+/).length < 200);
      assert.equal(text.includes("Unreleased preview"), preview);
      assert.equal(await clipboard(0), "tell-tail .");
      assert.ok(text.includes("tell-tail app.log --open"));
      const paths = await body.locator(".paths a").evaluateAll(links => links.map(a => new URL(a.href).pathname));
      assert.deepEqual(paths, ["sources", "logs", "metrics"].map(slug => base + slug + "/"));
      assert.equal(await groups.count(), 4);
      assert.equal(await nav.locator("input.md-nav__toggle:checked").count(), 0);
      await group("Investigate").press("Enter");
      await nav.getByRole("link", { name: "Find slow and unreliable tools" }).click();
      const download = page.waitForEvent("download");
      await body.getByText("Download the sample trace").click();
      const example = await download;
      assert.equal(example.suggestedFilename(), "reliability.ndjson");
      assert.equal(await example.failure(), null);
      const shot = body.locator("figure.shot").first();
      assert.ok(await shot.locator("figcaption").innerText());
      await shot.locator("a").click();
      assert.ok(await page.locator("img").evaluate(img => img.naturalWidth > 1000));
      await page.goBack();

      await page.locator(".md-search__input").click();
      await page.keyboard.type("missing telemetry");
      await page.locator(".md-search-result__link").first().click();
      assert.equal(new URL(page.url()).pathname, base + "doctor/");

      await page.setViewportSize({ width: 360, height: 812 });
      await page.goto(origin + base);
      await page.locator('header label[for="__drawer"]').click();
      await group("Add a source").click();
      await nav.getByRole("link", { name: "Watch a project", exact: true }).click();
      assert.equal(new URL(page.url()).pathname, base + "sources/");
      for (const img of await body.locator(".shot img").all()) {
        await img.scrollIntoViewIfNeeded();
        await img.evaluate(el => el.decode());
        assert.ok(await img.evaluate(el => el.naturalWidth >= 720 && el.getBoundingClientRect().right <= innerWidth));
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(origin + base + "benchmarks/");
      const results = body.locator(".md-typeset__scrollwrap");
      await results.locator("table").waitFor();
      await page.waitForFunction(() => document.querySelector("article .md-typeset__scrollwrap")?.tabIndex === 0);
      await results.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector("article .md-typeset__scrollwrap").scrollLeft > 0);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForFunction(() => !document.querySelector("article .md-typeset__scrollwrap").hasAttribute("tabindex"));
      await page.setViewportSize({ width: 360, height: 812 });
      await page.goto(origin + base + "install/");
      assert.equal(await clipboard(0), "curl -fsSL https://tell-tail.dev/install.sh | bash\n~/.local/bin/tell-tail .");
      for (const path of ["#your-first-log-stream", "watch/#tracing", "watch/#practice-with-a-browser-demo", "usage/#webhook-alerts", "servers/#verify-recovery"]) {
        await page.goto(origin + base + path);
        assert.ok(await page.evaluate(() => Boolean(document.getElementById(location.hash.slice(1)))), base + path);
      }
    } finally {
      await context.close();
    }
  }
}
