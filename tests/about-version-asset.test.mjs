#!/usr/bin/env node
// about-version asset rule: find matches exactly count times in the About chunk (the real file when
// CDX_APP_DIR names an extracted app.asar, else a made-up stand-in) and the result parses.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const a = JSON.parse(readFileSync(join(ROOT, "extensions/about-version/manifest.json"), "utf8")).assets[0];
const dir = join(process.env.CDX_APP_DIR || "", ".vite/renderer/about_window/assets");
let text, name = "AboutWindow-x.js", src = "stand-in";
if (process.env.CDX_APP_DIR && existsSync(dir)) { name = readdirSync(dir).find((f) => /^AboutWindow-.*\.js$/.test(f)); text = readFileSync(join(dir, name), "utf8"); src = "real chunk"; }
else text = readFileSync(join(ROOT, "tests/fixtures/about-window.txt"), "utf8");
let fail = 0;
const ok = (c, n) => { console.log((c ? "  ok   " : "  FAIL ") + n); if (!c) fail++; };
const re = new RegExp(a.find, "g");
ok(new RegExp(a.match).test("/about_window/assets/" + name), "match selects the About chunk");
ok(!new RegExp(a.match).test("/about_window/assets/main-BBL3Lfkg.js"), "match skips other chunks");
ok((text.match(re) || []).length === a.count, `find matches exactly ${a.count} time(s) in the ${src}`);
const out = text.replace(re, a.replace);
ok(out.includes('(process.version+" \\u00b7 Extended",'), "replacement applied");
if (src === "real chunk") {
  const f = join(tmpdir(), "cdx-about-patched.mjs");
  writeFileSync(f, out);
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); ok(true, "patched chunk parses"); } catch (e) { ok(false, "patched chunk parses: " + e.stderr); }
} else ok(/process\.version\+" \\u00b7 Extended",l,c\)/.test(out), "snippet result reads as expected");
process.exit(fail ? 1 : 0);
