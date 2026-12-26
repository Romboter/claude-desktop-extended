// The dev driver (dev/drive): the driver runs a script and writes out.json, and stays off without CDX_DRIVE_DIR.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert"), Module = require("module");
const load = Module._load;
Module._load = (r, ...a) => (r === "electron" ? { fake: true } : load(r, ...a));
const ext = require("../dev/drive/extension/main.js");
const realInterval = global.setInterval;
let timers = 0, t;
global.setInterval = (f, ms) => { timers++; return (t = realInterval(f, ms)); };
delete process.env.CDX_DRIVE_DIR;
ext.start();
assert.strictEqual(timers, 0, "must be inert without CDX_DRIVE_DIR");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-drive-"));
process.env.CDX_DRIVE_DIR = dir;
ext.start();
fs.writeFileSync(path.join(dir, "cmd.js"), "return electron.fake");
setTimeout(() => {
  clearInterval(t);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, "out.json"))), { ok: true });
  fs.rmSync(dir, { recursive: true });
  console.log("ok");
}, 700);
