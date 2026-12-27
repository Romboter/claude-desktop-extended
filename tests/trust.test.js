"use strict";
// The approval rules in loader/boot.js, evaluated in isolation (boot.js needs electron, so slice the block out).
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(require("path").join(__dirname, "..", "loader", "boot.js"), "utf8");
const a = src.indexOf("const capsOf"), b = src.indexOf("function incompatible");
assert(a > 0 && b > a, "trust block not found");
const ctx = { RISKY: JSON.parse(src.match(/const RISKY = (\[.*?\]);/)[1]) };
vm.createContext(ctx);
vm.runInContext(src.slice(a, b).replace(/\bconst (needsApproval|capsOf|recordTrust)\b/g, "var $1").replace(/^function isTrusted/m, "var isTrusted = function isTrusted") + ";this.api={needsApproval,recordTrust};", ctx);
const { needsApproval, recordTrust } = ctx.api;
const ext = (m, origin = "user") => ({ name: "x", origin, m: Object.assign({ name: "x", version: "1.0.0" }, m) });

assert(!needsApproval(ext({ main: "m.js" }, "bundled"), {}), "bundled never asks");
assert(needsApproval(ext({ page: "p.js" }), {}), "a page script runs code, so it asks");
assert(!needsApproval(ext({ css: "p.css" }), {}), "css-only never asks");
assert(needsApproval(ext({ main: "m.js" }), {}), "unapproved main asks");

const cfg = {}; recordTrust(cfg, ext({ main: "m.js", patches: [{ target: "a.js" }] }));
assert(!needsApproval(ext({ version: "2.0.0", main: "m.js", patches: [{ target: "a.js" }] }), cfg), "new version, same caps stays trusted");
assert(needsApproval(ext({ main: "m.js", preload: "p.js", patches: [{ target: "a.js" }] }), cfg), "new kind asks again");
assert(needsApproval(ext({ main: "m.js", patches: [{ target: "b.js" }] }), cfg), "new patch target asks again");
assert(!needsApproval(ext({ main: "m.js" }), cfg), "fewer caps stays trusted");

assert(!needsApproval(ext({ main: "m.js" }), { trusted: { x: "1.0.0" } }), "legacy string, same version");
assert(needsApproval(ext({ version: "1.0.1", main: "m.js" }), { trusted: { x: "1.0.0" } }), "legacy string, new version asks");
assert(!needsApproval(ext({ main: "m.js", patches: [{ target: "z.js" }] }), { trustUserFolder: true }), "trust folder trusts all");
// a user extension cannot declare itself core
const path = require("path");
const slice = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to); assert(i > 0 && j > i, from); return src.slice(i, j); };
const d = { fs: { readdirSync: (r) => [r === "user" ? "mine" : "shipped"] }, path, rfs: () => '{"core":true}', log: () => {},
  extRoot: "bundled", userRoot: () => "user", NAME_RE: /./, RESERVED: new Set() };
vm.runInNewContext(slice("function discover", "// Approval is per capability") + ";this.found=discover();", d);
assert.deepStrictEqual(d.found.map((e) => [e.origin, !!e.m.core]).join("|"), "bundled,true|user,false");

// page scripts go to claude pages only, never to a local web server
const h = { URL };
vm.runInNewContext(slice("const PAGE_HOSTS", "const cssKeys") + ";this.hostOf=hostOf;", h);
for (const u of ["https://claude.ai/chat", "https://claude.com/x", "app://localhost/index.html"]) assert(h.hostOf(u), u);
for (const u of ["http://localhost:3000", "https://localhost", "http://claude.ai", "https://evil.example", "https://claude.ai/setup-desktop-3p"]) assert(!h.hostOf(u), u);
// "platforms" limits an extension to the listed operating systems
const o = { process: { platform: "win32" } };
vm.runInNewContext(slice("const runsHere", "function incompatible") + ";this.here=runsHere;", o);
assert(o.here({}) && o.here({ platforms: ["linux", "win32"] }) && !o.here({ platforms: ["linux"] }), "platforms");
// removing keeps settings and saved data unless the user asks to delete them
for (const wipe of [false, true]) {
  const gone = [], cfg = { x: { n: 1 }, enabled: [] };
  const u = { path, fs: { rmSync: (p) => gone.push(p) }, userRoot: () => "user", dataDirOf: () => "data", writeCfg: () => {}, isLive: () => true,
    entryOf: () => ({ name: "x", origin: "user", dir: path.resolve("user", "x"), m: {} }), cdx: { cfg, running: { enabled: new Set() }, status: {}, replaced: new Set(), removed: new Set() } };
  vm.runInNewContext("var api={" + slice("uninstall(name, deleteData)", "discard(id)") + "};api.uninstall('x'," + wipe + ");", u);
  assert(gone.includes("data") === wipe && ("x" in cfg) !== wipe, "uninstall deleteData=" + wipe);
}
console.log("trust.test ok");

// "liveOptions": a changed setting is written into the object the running main half holds
const live = { cdx: { liveOptions: new Map([["x", { hours: 3 }]]) }, optsOf: () => ({ hours: 9 }) };
vm.runInNewContext(slice("function applyLive", "// ---------- settings: enable") + ";this.run=applyLive;", live);
const held = live.cdx.liveOptions.get("x");
assert.strictEqual(live.run("x", { liveOptions: true }), true);
assert.strictEqual(held.hours, 9, "same object, new value");
assert.strictEqual(live.run("y", { liveOptions: true }), false, "not loaded: still needs a restart");
assert.strictEqual(live.run("x", {}), false, "not declared: still needs a restart");
