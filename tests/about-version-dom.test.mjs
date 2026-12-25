#!/usr/bin/env node
// about-version: runs the page script main.js injects in headless Chrome against the About page's
// version markup (upstream 19.39161.4 renders "Version {version}" in a ghost button, version =
// "<appVersion> (<commit6>[, <time>])"). Also checks the About URL match.
// Usage: node tests/about-version-dom.test.mjs [--chromium PATH]
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import Module from "node:module";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const load = Module._load;
Module._load = function (req, ...r) { return req === "electron" ? { app: { on() {} } } : load.call(this, req, ...r); };
const { pageScript, isAbout } = createRequire(import.meta.url)(join(ROOT, "extensions/about-version/main.js"));
const argv = process.argv.slice(2);
const CHROME = argv.includes("--chromium") ? argv[argv.indexOf("--chromium") + 1]
  : ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find((p) => { try { readFileSync(p); return true; } catch { return false; } });
if (!CHROME) { console.error("no chrome found; pass --chromium PATH"); process.exit(2); }

const html = `<!doctype html><meta charset="utf-8"><body>
<div id="root"><h3><button id="v" aria-label="Copy version 19.39161.4 (abc123) to clipboard"><!-- react-text -->Version <!-- -->19.39161.4 (abc123)</button></h3>
<p id="t">Mar 3, 2026</p><button id="help">Help</button><p id="r">Version 19.39161.4 (abc123)</p></div>
<pre id="out"></pre>
<script>
var lines = [];
function ok(c, n) { lines.push((c ? "PASS " : "FAIL ") + n); }
${/* the same source main.js injects */ ""}
(0, eval)(${JSON.stringify(pageScript("Extended"))});
var first = document.getElementById("v").textContent;
(0, eval)(${JSON.stringify(pageScript("Extended", 3))});
function later(f) { setTimeout(f, 200); }
later(function () {
  var v = document.getElementById("v");
  ok(/19\\.39161\\.4 \\(abc123\\) \\u00b7 Extended$/.test(first), "version text gets the label: " + first);
  ok(v.textContent.split("Extended").length === 2, "label added once");
  ok(first.indexOf("-r") < 0, "a first build shows no revision");
  var r = document.getElementById("r").textContent;
  ok(r === "Version 19.39161.4-r3 (abc123) \\u00b7 Extended", "a rebuild shows its revision once: " + r);
  ok(document.getElementById("t").textContent === "Mar 3, 2026" && document.getElementById("help").textContent === "Help", "other text untouched");
  // React rewrites the text (e.g. after "Copied" and back): the label is re-added.
  v.lastChild.nodeValue = "19.39161.4 (abc123, Mar 3)";
  later(function () {
    ok(/\\(abc123, Mar 3\\) \\u00b7 Extended$/.test(v.textContent), "label re-added after the text is rewritten");
    document.getElementById("out").textContent = lines.join("\\n");
  });
});
</script>`;
const dir = mkdtempSync(join(tmpdir(), "cdx-av-"));
const file = join(dir, "about.html");
writeFileSync(file, html, "utf8");
const dom = execFileSync(CHROME, ["--headless", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=5000",
  "--user-data-dir=" + join(dir, "profile"), "--dump-dom", "file://" + file], { encoding: "utf8", maxBuffer: 1 << 26 });
const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom);
const lines = m ? m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").split("\n").filter(Boolean) : [];
lines.push((isAbout("file:///C:/app/resources/app.asar/.vite/renderer/about_window/about.html") && isAbout("app://localhost/about_window/about.html?x=1") && !isAbout("https://claude.ai/") ? "PASS " : "FAIL ") + "isAbout matches the About page only");
let fail = lines.length < 2;
for (const l of lines) { console.log(l); if (!l.startsWith("PASS ")) fail = true; }
process.exit(fail ? 1 : 0);
