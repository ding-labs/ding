import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const installer = readFileSync(new URL("../../tell-tail/dist/install.sh", import.meta.url), "utf8");
const release = JSON.parse(readFileSync(new URL("../../../content/tell-tail.json", import.meta.url)));

function fixture(t, os, arch) {
  const root = mkdtempSync(join(tmpdir(), "tell-tail install-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const mocks = join(root, "commands");
  mkdirSync(mocks);
  const shim = (name, body) => writeFileSync(join(mocks, name), "#!/bin/sh\n" + body, { mode: 0o755 });
  shim("uname", 'case "$1" in -s) echo "$TEST_OS";; -m) echo "$TEST_ARCH";; esac');
  shim("sysctl", 'echo "$TEST_TRANSLATED"');
  shim("sw_vers", 'echo "$TEST_MACOS"');
  shim("curl", `set -eu
while [ "$1" != --output ]; do shift; done
case "$3" in
  "${release.repositoryUrl}/releases/download/${release.releaseRef}/"*) cp "$FIXTURES/\${3##*/}" "$2";;
  *) exit 22;;
esac`);
  const env = { ...process.env, HOME: root, PATH: mocks + ":" + process.env.PATH,
    FIXTURES: root, TEST_OS: os, TEST_ARCH: arch, TEST_TRANSLATED: "0", TEST_MACOS: "14.0" };
  return { root, env, destination: join(root, ".local/bin/tell-tail"),
    run: (input = installer) => spawnSync("bash", [], { input, env, encoding: "utf8" }) };
}

function makeArchive(root, target) {
  const name = `tell-tail-${release.version}-${target}`;
  const archive = name + ".tar.gz";
  mkdirSync(join(root, name));
  writeFileSync(join(root, name, "tell-tail"), target);
  execFileSync("tar", ["-czf", archive, name + "/tell-tail"], { cwd: root });
  const sha = createHash("sha256").update(readFileSync(join(root, archive))).digest("hex");
  writeFileSync(join(root, "SHA256SUMS"), sha + "  " + archive + "\n");
  return archive;
}

for (const [os, arch, target, translated] of [
  ["Darwin", "arm64", "aarch64-apple-darwin", "0"],
  ["Darwin", "x86_64", "aarch64-apple-darwin", "1"],
  ["Linux", "aarch64", "aarch64-unknown-linux-musl", "0"],
  ["Linux", "x86_64", "x86_64-unknown-linux-musl", "0"],
]) {
  test(`piped installer selects the published archive for ${os} ${arch}`, t => {
    const { root, env, destination, run } = fixture(t, os, arch);
    env.TEST_TRANSLATED = translated;
    makeArchive(root, target);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    const demo = release.version === "0.5.0" ? "desktop" : "ai";
    assert.ok(result.stdout.includes(`~/.local/bin/tell-tail ${demo} --demo --open`));
    assert.equal(readFileSync(destination, "utf8"), target);
    assert.deepEqual(readdirSync(join(root, ".local/bin")), ["tell-tail"]);
  });
}

test("a failed upgrade preserves the installed binary and cleans up staging", t => {
  const { root, destination, run } = fixture(t, "Linux", "x86_64");
  const archive = makeArchive(root, "x86_64-unknown-linux-musl");
  assert.equal(run().status, 0);
  writeFileSync(join(root, archive), "corrupt archive");
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SHA-256 mismatch/);
  assert.equal(readFileSync(destination, "utf8"), "x86_64-unknown-linux-musl");
  assert.deepEqual(readdirSync(join(root, ".local/bin")), ["tell-tail"]);
});

test("Intel Macs, older macOS and unsupported Linux CPUs stop before downloading", t => {
  for (const [os, arch, macOS, message] of [
    ["Darwin", "x86_64", "14.0", /Apple Silicon/],
    ["Darwin", "arm64", "13.6", /macOS 14/],
    ["Linux", "i686", "", /Unsupported Linux architecture/],
  ]) {
    const { root, env, run } = fixture(t, os, arch);
    env.TEST_MACOS = macOS;
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    assert.equal(existsSync(join(root, ".local")), false);
  }
});
