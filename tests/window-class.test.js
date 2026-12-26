"use strict";
// boot.js hands the app a BrowserWindow subclass. Electron's getAllWindows, fromId and getFocusedWindow keep only
// windows whose constructor.name is "BrowserWindow", so the subclass has to carry that name.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "loader", "boot.js"), "utf8");
const a = src.indexOf("  class CdxBrowserWindow"), b = src.indexOf("  // workers:", a);
assert(a > 0 && b > a, "window class block not found");

const all = [];
class BrowserWindow { // stands in for Electron's: the same name filter as lib/browser/api/browser-window
  constructor(opts) { this.opts = opts; all.push(this); }
  static getAllWindows() { return all.filter((w) => w.constructor.name === "BrowserWindow"); }
}
const ctx = { electron: { BrowserWindow }, cdx: { windowHooks: [(o) => ({ ...o, hooked: true })] }, log: () => {} };
vm.runInNewContext(src.slice(a, b) + ";this.Win=CdxBrowserWindow;", ctx);

const win = new ctx.Win({});
assert.deepStrictEqual(ctx.Win.getAllWindows(), [win], "getAllWindows sees a window made through the loader");
assert(win.opts.hooked, "window hooks still run");
console.log("window-class.test ok");
