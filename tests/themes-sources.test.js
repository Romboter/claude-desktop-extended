// node tests/themes-sources.test.js (zips as in install.test.js). Index fetch, bundle download, hash check.
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), crypto = require("crypto"), assert = require("assert");
const sources = require("../extensions/themes/sources");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-ts-")), root = path.join(tmp, "themes");
function zip(name, files) {
  const d = path.join(tmp, name + "-src"); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  const z = path.join(tmp, name + ".zip");
  if (process.platform === "win32") cp.execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", z, "-C", d, "."]);
  else cp.execFileSync("zip", ["-qr", z, "."], { cwd: d });
  return fs.readFileSync(z);
}
const fake = (bytes) => async () => ({ ok: true, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes, json: async () => JSON.parse(bytes) });
const src = (bytes, version) => ({ id: "claude", url: "https://example.com/t.zip", version, sha256: crypto.createHash("sha256").update(bytes).digest("hex") });
const has = (name) => fs.existsSync(path.join(root, "claude", name, "theme.json"));
const offline = async () => { throw new Error("offline"); };

(async () => {
  const logs = [], log = console.log; console.log = (...a) => logs.push(a.join(" "));
  const bytes = zip("a", {
    "themes/a/theme.json": '{"light":{}}', "themes/a/CHANGELOG.md": "# 1",
    "themes/bad/theme.json": '{"customCss":"@import 1;"}',
    "themes/js/theme.json": "{}", "themes/js/x.js": "1",
  });
  const s = src(bytes, "v1"), ok = fake(bytes);
  assert.strictEqual(sources.installed(root, "claude"), null);
  assert.deepStrictEqual(await sources.download(s, root, ok), { version: "v1" });
  assert(has("a") && !has("bad") && !has("js"));
  assert(logs.some((l) => l.includes("claude/bad")) && logs.some((l) => l.includes("claude/js")));
  await assert.rejects(sources.download({ ...s, sha256: "0".repeat(64) }, root, ok), /hash/);
  assert(has("a"), "old copy survives");
  await assert.rejects(sources.download(s, root, offline));
  await assert.rejects(sources.download(s, root, fake(bytes.subarray(0, 20))), /hash/); // cut off
  const junk = Buffer.from("not a zip");
  await assert.rejects(sources.download(src(junk, "v2"), root, fake(junk)), /unpack/);
  const empty = zip("e", { "x.txt": "1" });
  await assert.rejects(sources.download(src(empty, "v2"), root, fake(empty)), /no usable themes/);
  await assert.rejects(sources.download({ ...s, id: "../x" }, root, ok), /source id/);
  assert(has("a"));
  assert.strictEqual(sources.installed(root, "claude"), "v1");
  assert.deepStrictEqual(fs.readdirSync(root), ["claude"], "no temp dirs left");
  // an update replaces the old set
  const next = zip("n", { "themes/b/theme.json": "{}" });
  await sources.download(src(next, "v2"), root, fake(next));
  assert(has("b") && !has("a"));
  assert.strictEqual(sources.installed(root, "claude"), "v2");

  const index = { version: 1, sources: [s] };
  assert.deepStrictEqual(await sources.fetchIndex("https://example.com/index.json", fake(Buffer.from(JSON.stringify(index)))), index);
  await assert.rejects(sources.fetchIndex("u", fake(Buffer.from("{}"))), /index/);
  await assert.rejects(sources.fetchIndex("u", async () => ({ ok: false, status: 404 })), /404/);
  console.log = log;
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("themes-sources.test ok");
})().catch((e) => { process.stderr.write(String(e && e.stack || e) + "\n"); process.exit(1); });
