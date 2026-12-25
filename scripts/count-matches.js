"use strict";
// Do a manifest's patches match an unpacked app? node scripts/count-matches.js <manifest.json> <unpacked app.asar dir>
const fs = require("fs"), path = require("path");
const source = require("../loader/source");

const [manifest, app] = process.argv.slice(2);
if (!app) { console.error("usage: count-matches.js <manifest.json> <unpacked app dir>"); process.exit(2); }
const build = path.join(app, ".vite", "build");
let bad = 0;
for (const p of JSON.parse(fs.readFileSync(manifest, "utf8")).patches || []) {
  const dir = path.dirname(p.target);
  const name = new RegExp("^" + path.basename(p.target).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
  const files = fs.readdirSync(path.join(build, dir)).filter((f) => name.test(f));
  const found = files.reduce((n, f) => n + source.count(p.find, fs.readFileSync(path.join(build, dir, f), "utf8")), 0);
  const want = p.count == null ? 1 : p.count;
  if (found !== want) bad++;
  console.log(`${found === want ? "ok  " : "FAIL"} ${p.target}: ${found} match(es), want ${want}`);
}
process.exit(bad ? 1 : 0);
