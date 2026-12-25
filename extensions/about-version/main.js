"use strict";
// Appends " · <label>" to the About window's "Version x (hash)" text. The page prints the version
// in a React button (and its aria-label), so a MutationObserver re-appends after React rewrites it.
// The manifest's claude-ui asset rule also rewrites the chunk itself; this pass covers a window the rule did
// not reach, and does nothing when the text already has " \u00b7 ".
// A rebuild of the same app version (resources/cdx-revision.txt) also shows as "19.x.y-r3".
const fs = require("fs");
const path = require("path");
const electron = require("electron");

const isAbout = (u) => /\/about_window\/about\.html(?:[?#]|$)/.test(String(u));

// Runs in the About page. Exported for the DOM test.
function pageScript(label, revision) {
  const suffix = " \u00b7 " + label;
  const rev = revision > 1 ? "-r" + revision : "";
  return "(" + function (suffix, rev) {
    var VER = /^(.*\d+\.\d+\.\d+\s*\([^)]*\))$/;
    function fix(node) {
      var t = node.nodeValue;
      if (!t) return;
      var out = t.indexOf(" \u00b7 ") < 0 && VER.test(t.trim()) ? t.replace(/\s+$/, "") + suffix : t;
      // before " (hash)" or " \u00b7 label"; once "-rN" follows the number this no longer matches
      if (rev && out.indexOf(suffix) >= 0) out = out.replace(/(\d+\.\d+\.\d+)(?= [(\u00b7])/, "$1" + rev);
      if (out !== t) node.nodeValue = out;
    }
    function scan() {
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) fix(n);
    }
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, characterData: true });
  }.toString() + ")(" + JSON.stringify(suffix) + "," + JSON.stringify(rev) + ")";
}

function start(api) {
  const label = "Extended"; // same text as the manifest's asset rule
  let revision = 1;
  try { revision = +fs.readFileSync(path.join(process.resourcesPath, "cdx-revision.txt"), "utf8") || 1; } catch {}
  electron.app.on("web-contents-created", (_e, wc) => {
    wc.on("dom-ready", () => {
      if (!isAbout(wc.getURL()) || wc.isDestroyed()) return;
      wc.executeJavaScript(pageScript(label, revision)).then(() => api.log("version label added"), (e) => api.log("failed:", String(e)));
    });
  });
}

module.exports = { start, pageScript, isAbout };
