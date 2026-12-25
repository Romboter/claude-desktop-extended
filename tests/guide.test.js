"use strict";
// The guide's examples must keep working: manifests, page and main scripts, and its patch.
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm"), cp = require("child_process");
const bridge = require("../loader/bridge");
const md = fs.readFileSync(path.join(__dirname, "..", "docs", "writing-extensions.md"), "utf8");
const blocks = (lang) => [...md.matchAll(new RegExp("^```" + lang + "\\r?\\n([\\s\\S]*?)^```", "gm"))].map((m) => m[1]);

const [first, withSetting, withMain, patchExt] = blocks("json").map((b) => JSON.parse(b));
const [page1, textLine, main, page3] = blocks("js");
assert(first.live && withSetting.live && !withMain.live && withMain.main, "live only without main");
for (const s of withMain.settings) assert(bridge.valid(s, s.default), s.key);
assert(page1.includes('badge.textContent = "hello";') && page3.includes(textLine.trim()), "step 2's line fits step 1 and 3");

// page scripts add one badge and remove it when switched off; main answers the page
let badge = null;
const document = {
  getElementById: () => badge,
  createElement: () => ({ remove() { badge = null; } }),
  documentElement: { appendChild: (el) => { badge = el; } },
};
const channels = {}, exported = {};
vm.runInNewContext(main, { exports: exported });
exported.start({ log() {}, handle: (c, f) => { channels[c] = f; } });
const window = { cdx: { invoke: (_e, c, who) => ({ then: (f) => f(channels[c]({ url: "u" }, who)) }) } };
const run = (src, opts) => vm.runInNewContext("var __CDX_OPTS=" + JSON.stringify(opts) + ";\n" + src, { document, window });
assert.strictEqual(run(page1, { enabled: true }), "on");
assert.strictEqual(run(page3, { enabled: true, text: "hi" }), "on");
assert.strictEqual(badge.textContent, "hi");
assert.strictEqual(badge.title, "pong page");
assert.strictEqual(run(page3, { enabled: false }), "off");
assert.strictEqual(badge, null);

// the patch passes the checker on a matching file, and fails it otherwise
const d = fs.mkdtempSync(path.join(os.tmpdir(), "guide-"));
fs.mkdirSync(path.join(d, ".vite", "build"), { recursive: true });
fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(patchExt));
const check = (text) => {
  fs.writeFileSync(path.join(d, ".vite", "build", "index.js"), text);
  return cp.spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "count-matches.js"), path.join(d, "manifest.json"), d]).status;
};
assert.strictEqual(check('"use strict";x()'), 0);
assert.strictEqual(check("x()"), 1);
console.log("guide.test ok");
