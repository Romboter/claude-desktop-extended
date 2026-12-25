"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { parseReleases, newestInAll, parsePackages, check } = require("../scripts/release-check");

const sha = "A".repeat(40);
const r = parseReleases(`\uFEFF${sha} AnthropicClaude-19.9.0-full.nupkg 1\r\n${sha} AnthropicClaude-19.10.0-full.nupkg 2\r\n`);
assert.strictEqual(r.at(-1).version, "19.10.0", "versions compare numerically");
const both = newestInAll({ x64: r, arm64: parseReleases(`${sha} AnthropicClaude-19.9.0-full.nupkg 1`, "arm64") });
assert.strictEqual(both.version, "19.9.0", "waits for every architecture");
assert.ok(both.arm64.url.includes("/win32/arm64/") && both.x64.url.includes("/win32/x64/"));
assert.throws(() => parseReleases("<html>"), /no full package/);

const stanza = (v, extra = "") => `Package: claude-desktop\nVersion: ${v}\nFilename: pool/main/c/claude-desktop/x_${v}.deb\nSHA256: ${"a".repeat(64)}\n${extra}`;
const index = stanza("19.9.0") + "\n" + stanza("19.10.0") + "\nPackage: other\nVersion: 99\n";
assert.strictEqual(parsePackages(index).version, "19.10.0");
assert.strictEqual(parsePackages(index, "19.9.0").file, "pool/main/c/claude-desktop/x_19.9.0.deb");
assert.throws(() => parsePackages(index, "1.0"), /no claude-desktop 1.0/);
assert.throws(() => parsePackages(stanza("19.9.0").replace("pool/", "../")), /no claude-desktop/);

const d = fs.mkdtempSync(path.join(os.tmpdir(), "rc-"));
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
put(".vite/build/index.pre.js", '"use strict";x()');
put(".vite/renderer/about_window/assets/A-1.js", "hello world");
put("ext/a/manifest.json", JSON.stringify({ assets: [{ scheme: "claude-ui", match: "^/about_window/assets/A-", find: "hello", count: 1 }] }));
const run = () => check(d, path.join(d, "ext")).map((x) => x.ok);
assert.deepStrictEqual(run(), [true, true]);
put(".vite/build/index.pre.js", "x()");
put(".vite/renderer/about_window/assets/A-1.js", "bye");
assert.deepStrictEqual(run(), [false, false]);
put("ext/a/manifest.json", JSON.stringify({ patches: [{ target: "c-*.js", find: "a+b" }] }));
put(".vite/build/c-1.js", "aab");
assert.strictEqual(run()[1], true, "core patches are counted across the files the target matches");
put(".vite/build/c-2.js", "ab");
assert.strictEqual(run()[1], false);
console.log("release-check.test ok");
