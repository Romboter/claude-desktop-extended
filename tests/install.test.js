// node tests/install.test.js (Windows: needs the system tar; elsewhere zip and unzip). Builds zips, stages, commits, checks the refusals.
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), assert = require("assert");
const inst = require("../loader/install");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-inst-"));
function zip(name, files) {
  const d = path.join(tmp, name + "-src"); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  const z = path.join(tmp, name + ".zip");
  if (process.platform === "win32") cp.execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", z, "-C", d, "."]);
  else cp.execFileSync("zip", ["-qr", z, "."], { cwd: d });
  return z;
}
(async () => {
  const st = path.join(tmp, "stage"), ur = path.join(tmp, "user"), noFetch = () => assert.fail("no fetch");
  assert.deepStrictEqual(inst.resolve("https://github.com/a/b"), { url: "https://codeload.github.com/a/b/zip/HEAD" });
  assert.deepStrictEqual(inst.resolve("https://github.com/a/b/tree/dev"), { url: "https://codeload.github.com/a/b/zip/refs/heads/dev" });
  assert.throws(() => inst.resolve("http://x/y.zip")); assert.throws(() => inst.resolve("rel.zip"));
  // top-level manifest
  const a = zip("a", { "manifest.json": JSON.stringify({ name: "ext-a", version: "1.0.0", main: "main.js" }), "main.js": "x" });
  const m = await inst.stage(a, st, noFetch);
  assert(m.risky && m.name === "ext-a" && m.kinds.join() === "main");
  assert.deepStrictEqual(inst.commit(st, m.id, ur), { name: "ext-a", replaced: false });
  assert(fs.existsSync(path.join(ur, "ext-a", "main.js")) && fs.existsSync(path.join(ur, "ext-a", ".cdx-source.json")));
  // GitHub style: one top folder; reinstall replaces
  const b = zip("b", { "repo-main/manifest.json": JSON.stringify({ name: "ext-a", version: "2.0.0", page: "p.js" }), "repo-main/p.js": "y" });
  const m2 = await inst.stage(b, st, noFetch);
  assert(m2.risky, "a page script runs code");
  assert.strictEqual(inst.commit(st, m2.id, ur).replaced, true);
  assert(!fs.existsSync(path.join(ur, "ext-a", "main.js")));
  // changelog: the section for the manifest's version, clipped
  const n = zip("n", { "manifest.json": JSON.stringify({ name: "ext-n", version: "1.2.0", page: "p.js" }), "p.js": "y",
    "CHANGELOG.md": "# Changelog\n\n## [1.2.0] - 2026-12-20\nAdds a thing.\nFixes another.\n\n## 1.1.0\nOld news.\n" });
  const mn = await inst.stage(n, st, noFetch);
  assert.strictEqual(mn.notes, "Adds a thing. Fixes another."); inst.discard(st, mn.id);
  const none = await inst.stage(a, st, noFetch);
  assert.strictEqual(none.notes, ""); inst.discard(st, none.id);
  // refusals
  await assert.rejects(inst.stage(zip("c", { "x.txt": "1" }), st, noFetch), /manifest/);
  await assert.rejects(inst.stage(zip("d", { "manifest.json": JSON.stringify({ name: "../evil" }) }), st, noFetch), /name/);
  assert.throws(() => inst.commit(st, "../../etc", ur), /bad install id/);
  // URL path via fake fetch
  const bytes = fs.readFileSync(a);
  const m3 = await inst.stage("https://example.com/a.zip", st, async () => ({ ok: true, headers: { get: () => String(bytes.length) }, arrayBuffer: async () => bytes }));
  assert.strictEqual(m3.name, "ext-a"); inst.discard(st, m3.id);
  const good = require("crypto").createHash("sha256").update(bytes).digest("hex"), fake = async () => ({ ok: true, headers: { get: () => "1" }, arrayBuffer: async () => bytes });
  await inst.stage("https://example.com/a.zip", st, fake, good).then((x) => inst.discard(st, x.id));
  await assert.rejects(inst.stage("https://example.com/a.zip", st, fake, "0".repeat(64)), /hash/);
  assert.deepStrictEqual(fs.readdirSync(st).length, 0, "staging cleaned up");
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("install.test ok");
})().catch((e) => { console.error(e); process.exit(1); });
