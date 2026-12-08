# Public website and documentation publishing

The root Website and Docs workflows build and verify both surfaces, then deploy
only their own artifact. Production deployment is restricted to main. PR checks
never receive deployment credentials. Artifacts include source commit metadata,
all documentation channels, browser screenshots, and a verification report.

## Local verification

From the repository root, install the locked website/docs npm dependencies and
Python docs requirements. Run:

```sh
npm run build --prefix workers/website
npm test --prefix workers/website
.venv/bin/python scripts/web/build_docs.py
.venv/bin/python scripts/web/check_links.py
.venv/bin/python scripts/web/smoke_quickstart.py
npm run check --prefix workers/docs
npm run check:browser --prefix workers/website
```

The browser check starts temporary local Workers for both sites and stops them
when finished. Install its Chromium once with `npx playwright install chromium`
from `workers/website`. Optional `SITE_URL` / `DOCS_URL` use existing local servers;
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` selects an installed compatible browser.

`npm run dev --prefix workers/website -- --port 4317` keeps a local website preview
open. Docs: run `npx wrangler dev --port 4318` inside `workers/docs` after the build.
No public page connects to a local daemon or asks for credentials.

## Website publication

The website Worker owns `ding.ing` and the canonical `www.ding.ing` redirect.
`npm run deploy:preview --prefix workers/website` publishes a separate noindex
Worker with no production routes. The production workflow checks that the advertised docs origin and runtime are
available, then publishes the exact checked artifact. Publish docs before the
first website cutover; rerun Website if it correctly waits on that dependency. Manual local production publication uses
`npm run deploy --prefix workers/website` after the full checks above.

Review builds link to `content/product.json`'s `previewDocsUrl`, including legacy
recipe redirects. Production builds retain `docsUrl`. The browser report records
a cold mobile profile (375×812, 4× CPU, 150 ms latency, 1.6 Mbps downstream),
including separately measured docs transfer and unmeasured cross-origin requests.
The website build enforces 50 KiB gzip JavaScript, and browser checks enforce
1 MiB initial website transfer. Local Worker timings are not production CDN timings.

The separate `ding-labs/ding-web` repository still has an active `Deploy to
Cloudflare` workflow targeting the same `ding-website` Worker and domains. Once
the new preview and docs origin pass verification, disable that publisher before
the first monorepo production deployment:

```sh
gh workflow disable deploy.yml --repo ding-labs/ding-web
```

Confirm no old deployment run remains in progress before publishing. Do not
disable it during preview-only work. If the cutover is abandoned, re-enable the
old publisher with `gh workflow enable deploy.yml --repo ding-labs/ding-web` after
restoring the prior Worker version. Leave it disabled after a successful cutover
so a later commit to the old repository cannot overwrite the new website.

Save the current deployment/version identifier before publishing. `wrangler
versions list` and `wrangler deployments list` expose it. Roll back using
`wrangler rollback <verified-version-id>` in the component directory and check
its home, a deep link, assets, and an intentional missing URL. Keep the previous
build artifact; a content rollback must preserve needed documentation snapshots.

## Documentation cutover

`DOCS_PUBLISHER` is the repository setting for the single production publisher.
Unset or `github-pages` preserves the existing GitHub Pages path. `cloudflare`
selects the prepared `ding-docs` Worker. An invalid value fails publication.
Changing this setting is a hosting cutover, separate from merging content changes.

1. Record the GitHub Pages origin/custom-domain settings, Cloudflare DNS records,
   last deployment identifiers, and the last complete artifact.
2. Build all channels and publish `npm run deploy:preview --prefix workers/docs`.
   Check current docs, `/preview/`, `/legacy/v0.14.0/`, search, generated CLI pages,
   old entry URLs, slash redirects, missing assets, and HTTPS on the preview origin.
3. Confirm the production custom domain is ready and credentials can deploy to
   the configured Cloudflare account. The draft account ID is retained from the
   original configuration; verify ownership before changing domain routing.
4. Set `DOCS_PUBLISHER=cloudflare`, dispatch Docs with target `production`, and
   transfer the domain to the new Worker. Avoid concurrent publications during
   this short handover. Check representative production routes and search.
5. Retain the old Pages artifact and origin for rollback. If validation fails,
   restore the saved domain configuration and select `github-pages`, or restore
   the previous Cloudflare version if only the Worker deployment changed.

Only one production documentation publishing step runs. The inert nested website
workflow was removed from this repository; the active publisher in `ding-web`
must be disabled during the website cutover above. A domain lookup alone does not
verify account/domain ownership.
The complete docs build regenerates retained archives from pinned source tags;
`--current-only` artifacts are rejected by publication checks.

## Release coordination

The separately deployed `workers/install` Worker retains `start.ding.ing` only
for old links. Browser visits redirect to the current installation guide at
`https://docs.ding.ing/install/`; command-line requests receive HTTP 410 with
that guide URL. It must not serve executable installation code again.

`content/product.json` pins the documented runtime and declares that the console
is still a design preview. Updating it to a released console deliberately fails
the website build until preview artwork and copy are replaced with tested release
content. Add the release tag to `content/docs-versions.json`, build the immutable
snapshot, verify installer/artifacts, and publish matching docs before enabling
new release links. Help links in the console should use the compatible snapshot.

Future version snapshots must retain their own release metadata. When adding one,
verify the channel banner, installation ref, and snippets against that tag. Do not
silently relabel a legacy archive or publish development-only commands as stable.

## Tell-Tail documentation

The complete docs build also publishes `https://tell-tail.dev/docs/` and `https://tell-tail.dev/docs/next/`.
`content/tell-tail.json` pins full commit SHAs in `zuchka/tell-tail`. Each
checkout supplies its own references. `docs/COMMANDS.md` becomes `usage.md`
when present. Earlier revisions, including 0.6.0, use the legacy README
extractor and `content/tell-tail/cli.md`.

Pins with a `docs/guides/` directory supply a complete set of task pages,
including `index.md`, `navigation.yml` and `screens/`. The navigation lists
both tasks and published references. Use the hosted filenames in links
between these pages. The strict build rejects missing links and screenshots.
Pins without that directory use the release-compatible `content/tell-tail/` tasks,
navigation and screenshots. Styling stays in Ding for both channels.
Run `python -m unittest discover -s scripts/web` with the docs environment
to check source selection before building both channels.

`npm run build --prefix workers/website` shows the released terminal demo.
`npm run build:preview --prefix workers/website` uses the monitor captures
from `/docs/next/screens/`. Build the docs as well to see those images.
The installer on both pages installs the published release. The separate
**Build this preview** link points to instructions for the exact preview pin.

To check an unpublished pin from a sibling Tell-Tail checkout, run the docs
build from the Ding repository root with a command-scoped Git URL override.
The local repository must contain both pinned commits.

```sh
GIT_CONFIG_COUNT=1 \
GIT_CONFIG_KEY_0="url.file://$(cd ../tell-tail && pwd).insteadOf" \
GIT_CONFIG_VALUE_0=https://github.com/zuchka/tell-tail.git \
  .venv/bin/python scripts/web/build_docs.py
```

Make the pinned Tell-Tail commit available upstream before sending the
website change to CI. Verify both channels’ `build-info.json` files.

To update the guides, change the relevant pin in `content/tell-tail.json`, review
release compatibility, and run the complete public checks. Preview guides have a
warning on every page and are excluded from indexing. Do not advance `docsRef`
to unreleased runtime behavior; use `previewRef` for that work. A future release
updates the version, release ref, stable source pin, quick start, and landing page
examples together. The Website workflow publishes the landing page and both guide channels together
to the `tell-tail-site` Worker before updating the Ding homepage. Optional background soaks never gate publication.
