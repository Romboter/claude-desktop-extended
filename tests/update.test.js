"use strict";
// The updater against a throwaway install folder, a pretend patcher and fake releases.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const updater = require("../loader/update");

// An install the patcher made, with a pretend patcher and release list.
function setup(t, { releases = [], out = "up-to-date\n" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-update-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const installed = path.join(root, "app", "resources", "cdx", "installed.json");
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  const build = (claude, payload) => fs.writeFileSync(installed, JSON.stringify({ claude, payload }));
  build("1.0.0", 1);
  fs.writeFileSync(path.join(root, "cdx-patcher.exe"), "");
  const calls = [], fetched = [];
  const state = { out, releases };
  const up = () => updater.create({
    execPath: path.join(root, "app", "claude.exe"), args: ["--user-data-dir=x"], log() {},
    releasesUrl: "list", downloadBase: "dl/",
    fetch: async (url) => {
      fetched.push(url);
      return { ok: true, json: async () => state.releases, arrayBuffer: async () => Buffer.from(url) };
    },
    exec: async (_exe, a) => { calls.push(a); if (state.out instanceof Error) throw state.out; return state.out; },
    start: (_exe, a) => calls.push(a),
  });
  return { root, build, calls, fetched, state, up };
}
const release = (tag, n, extra) => ({ tag_name: tag, assets: [{ name: "cdx-payload-" + n + ".zip" }], ...extra });

test("only an install the patcher made is recognised", (t) => {
  const s = setup(t);
  assert.ok(updater.layout(path.join(s.root, "app", "claude.exe")));
  fs.rmSync(path.join(s.root, "cdx-patcher.exe"));
  assert.equal(updater.layout(path.join(s.root, "app", "claude.exe")), null);
});

test("fetches the newest released payload, has it built, and switches on request", async (t) => {
  const s = setup(t, { releases: [release("v3", 3, { prerelease: true }), release("v2", 2)], out: "unpacking\nready 2.0.0 2\n" });
  const up = s.up();
  assert.equal(await up.newest(), "2.0.0+2");
  assert.deepEqual(s.fetched, ["list", "dl/v2/cdx-payload-2.zip.sig", "dl/v2/cdx-payload-2.zip"]);
  assert.deepEqual(s.calls, [["prepare", s.root, path.join(s.root, "download", "cdx-payload-2.zip")]]);
  up.restart();
  assert.equal(up.apply(), true);
  assert.deepEqual(s.calls[1], ["apply", s.root, "--", "--user-data-dir=x"]);
});

test("a plain quit switches without starting the app, and nothing ready switches nothing", async (t) => {
  const s = setup(t, { releases: [release("v1", 1)] });
  const up = s.up();
  assert.equal(await up.newest(), null);
  assert.equal(up.apply(), false);
  s.state.out = "ready 2.0.0 1\n";
  await up.newest();
  up.apply();
  assert.deepEqual(s.calls.at(-1), ["apply", s.root]);
});

test("a payload with a bad signature is thrown away", async (t) => {
  const s = setup(t, { releases: [release("v2", 2)], out: new Error("bad signature for cdx-payload-2.zip") });
  await assert.rejects(s.up().newest(), /bad signature/);
  assert.equal(fs.existsSync(path.join(s.root, "download", "cdx-payload-2.zip")), false);
});

test("a build that never finishes a start is rolled back and not taken again", async (t) => {
  const s = setup(t, { releases: [release("v1", 1)], out: "ready 2.0.0 1\n" });
  const up = s.up();
  await up.newest();
  up.apply();
  s.build("2.0.0", 1); // the patcher switched
  assert.equal(s.up().rollBack(), false); // first start
  const pending = path.join(s.root, "update", "pending.json");
  fs.writeFileSync(pending, JSON.stringify({ to: "2.0.0+1", pid: 999999999 })); // which died
  const next = s.up();
  assert.equal(next.rollBack(), true);
  next.restart();
  assert.deepEqual(s.calls.at(-1), ["rollback", s.root, "--", "--user-data-dir=x"]);
  s.build("1.0.0", 1);
  assert.equal(await s.up().newest(), null);
});
