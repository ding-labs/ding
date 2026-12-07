import assert from "node:assert/strict";

// Use the built site so the nav, search worker, local assets and clipboard all participate.
export async function checkTellTailGuides(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(origin + "/docs/");
    const body = page.locator("article");
    assert.ok((await body.innerText()).trim().split(/\s+/).length < 200);
    const paths = await body.locator(".paths a").evaluateAll(links => links.map(a => new URL(a.href).pathname));
    assert.deepEqual(paths, ["/docs/watch/", "/docs/servers/", "/docs/logs/"]);
    await body.locator(".md-clipboard").click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied.trim(), "curl -fsSL https://tell-tail.dev/install.sh | bash\n~/.local/bin/tell-tail ai --demo --open");

    const nav = page.locator(".md-nav--primary");
    const groups = nav.locator(":scope > ul > .md-nav__item--nested");
    assert.equal(await groups.count(), 4);
    assert.equal(await nav.locator("input.md-nav__toggle:checked").count(), 0);
    await groups.nth(1).locator(":scope > label").press("Enter");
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
    assert.equal(new URL(page.url()).pathname, "/docs/doctor/");

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(origin + "/docs/");
    await page.locator('header label[for="__drawer"]').click();
    await groups.nth(2).locator(":scope > label").click();
    await nav.getByRole("link", { name: "Create alerts" }).click();
    assert.equal(new URL(page.url()).pathname, "/docs/alerts/");
  } finally {
    await context.close();
  }
}
