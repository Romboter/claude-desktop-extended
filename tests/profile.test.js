"use strict";
// Default data folder: newest Claude-Data\claude_*, never over an explicit --user-data-dir.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-profile-"));
const root = path.join(tmp, "Claude-Data");
for (const [n, age] of [["claude_old", 100], ["claude_new", 10], ["other", 0]]) {
  const p = path.join(root, n);
  fs.mkdirSync(p, { recursive: true });
  const t = Date.now() / 1000 - age;
  fs.utimesSync(p, t, t);
}

const load = Module._load;
let set;
Module._load = function (req, ...rest) {
  if (req !== "electron") return load.call(this, req, ...rest);
  return { app: { setPath: (k, v) => { set = v; }, getPath: () => set || "default" }, shell: { openExternal() {} } };
};
Object.defineProperty(process, "platform", { value: "win32" });
process.env.LOCALAPPDATA = tmp;

function run(args, env) {
  set = undefined;
  if (env) process.env.CLAUDE_USER_DATA_DIR = env;
  else delete process.env.CLAUDE_USER_DATA_DIR;
  process.argv = ["claude.exe", ...args];
  delete require.cache[require.resolve("../loader/profile")];
  require("../loader/profile");
  return set;
}

assert.strictEqual(run([]), path.join(root, "claude_new"));
assert.strictEqual(run(["--user-data-dir=" + tmp]), undefined);
assert.strictEqual(run([], "chosen"), "chosen");
process.env.LOCALAPPDATA = path.join(tmp, "none");
assert.strictEqual(run([]), undefined);
fs.rmSync(tmp, { recursive: true, force: true });
console.log("profile tests passed");
