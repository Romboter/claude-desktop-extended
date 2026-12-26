"use strict";
// Puts the active theme on every window of the app. Window selection, title bar painting and pop-out
// detection are ported from claude-desktop-extra (patches/core/add_feature_custom_themes.nim), MIT License.

const fs = require("fs");
const path = require("path");
// The fork's in-page engines (spinner glyph, backdrop scene), copied unchanged. Each installs once per page
// and afterwards only takes the new spec.
const INJECTORS = ["spinner.js", "backdrop.js"].map((f) => fs.readFileSync(path.join(__dirname, f), "utf8")).join("\n");

const HOLD_MODE = fs.readFileSync(path.join(__dirname, "mode.js"), "utf8").trim();

const ORIGINS = ["https://claude.ai", "https://preview.claude.ai", "https://claude.com", "https://preview.claude.com", "app://localhost"];
const STOCK = { light: { color: "#fcfcfb", symbolColor: "#3d3d3a" }, dark: { color: "#151515", symbolColor: "#c2c0b6" } };
const originOf = (u) => u.protocol + "//" + u.host;

// Only the app's own pages: never the browser pane, file previews or local dev servers.
function ours(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "file:") return u.pathname.includes("/app.asar/.vite/renderer/");
    if (u.protocol === "claude-ui:") return u.host === "bundle";
    return ORIGINS.includes(originOf(u));
  } catch { return false; }
}

function createEngine({ electron, build, getTheme, getOptions, getForced = () => null, log }) {
  const tracked = new Map(); // webContents -> {key: inserted sheet, gen: latest style call, doc: page loads, js: scripts hold a spec}
  const popouts = new WeakSet();
  const shells = new Set(); // shell pages whose process is gone: no sheet to insert, but their window still has buttons to color
  let cache = null;

  const isDark = () => (getForced() ? getForced() === "dark" : !!electron.nativeTheme.shouldUseDarkColors);
  function current() {
    const dark = isDark();
    if (!cache || cache.dark !== dark) {
      let out = null;
      try { const t = getTheme(); if (t) out = build(t, Object.assign({}, getOptions(), { dark })); }
      catch (e) { log("could not build the theme: " + e.message); }
      cache = { dark, out };
    }
    return cache.out;
  }

  // A pop-out (Code session, chat, artifact) is an about:blank window its claude.ai opener draws into.
  // wc.opener is null for these, so they are noted when the opener creates them.
  const popout = (wc) => popouts.has(wc) && wc.getURL() === "about:blank";

  // Window background and title bar buttons. A window never themed is never touched.
  function paint(wc, out) {
    try {
      if (!wc.getURL().includes("/main_window/") && !popout(wc)) return;
      const w = electron.BrowserWindow.fromWebContents(wc);
      if (!w || w.isDestroyed() || (!out && !w.__cdxTheme)) return;
      const mode = isDark() ? "dark" : "light";
      let s = w.__cdxTheme;
      if (!s) {
        const orig = w.setTitleBarOverlay;
        s = w.__cdxTheme = { last: null, colors: null, orig };
        if (orig) w.setTitleBarOverlay = (o) => { s.last = o; return orig.call(w, Object.assign({}, o, s.colors)); }; // the app's own pushes
      }
      const hex = out && out.chrome[mode], text = out && out.chrome[mode + "Text"];
      s.colors = hex ? Object.assign({ color: hex }, text ? { symbolColor: text } : null) : null;
      w.setBackgroundColor(hex || STOCK[mode].color);
      try { if (s.orig) s.orig.call(w, Object.assign({}, s.last || STOCK[mode], s.colors)); } catch {} // no overlay on this window
    } catch (e) { log("window color: " + e.message); }
  }

  // A page that never had a spinner or a scene gets no script.
  function script(wc, s, out) {
    const spinner = (out && out.spinner) || null, backdrop = (out && out.backdrop) || null;
    if (!spinner && !backdrop && !s.js) return;
    s.js = !!(spinner || backdrop);
    wc.executeJavaScript("var __CDB_SPINNER_SPEC=" + JSON.stringify(spinner) + ";\nvar __CDB_BACKDROP_SPEC=" + JSON.stringify(backdrop) +
      ";\nvar __CDB_IS_DARK=" + isDark() + ";\n" + INJECTORS).catch((e) => log("spinner and backdrop failed: " + e.message));
  }

  // A preview holds the page's light or dark as well; a page never held gets no script.
  function hold(wc, s) {
    const mode = getForced();
    if (!mode && !s.held) return;
    s.held = !!mode;
    wc.executeJavaScript(HOLD_MODE + "(" + JSON.stringify(mode) + ")").catch((e) => log("could not hold the page's mode: " + e.message));
  }

  async function style(wc) {
    const s = tracked.get(wc);
    if (!s || wc.isDestroyed()) return;
    const out = current(), gen = ++s.gen, doc = s.doc, old = s.key;
    s.key = null;
    const remove = (k) => wc.removeInsertedCSS(k).catch(() => {});
    try {
      paint(wc, out);
      hold(wc, s);
      script(wc, s, out);
      if (old) remove(old);
      if (!out) return;
      const key = await wc.insertCSS(out.css);
      if (s.doc !== doc) return; // the page is gone, and the sheet with it
      if (s.gen !== gen) return remove(key); // a newer call took over while this one was inserting
      s.key = key;
    } catch (e) { log("could not style a window: " + e.message); }
  }

  function watch(wc) {
    const loaded = () => {
      const s = tracked.get(wc) || { key: null, gen: 0, doc: 0 };
      s.doc++; s.key = null; s.js = false; s.held = false;
      if (!ours(wc.getURL()) && !popout(wc)) return tracked.delete(wc);
      tracked.set(wc, s);
    };
    wc.on("dom-ready", () => { shells.delete(wc); loaded(); style(wc); });
    wc.on("did-create-window", (child) => { if (ours(wc.getURL())) popouts.add(child.webContents); });
    wc.once("destroyed", () => { tracked.delete(wc); shells.delete(wc); });
    wc.on("render-process-gone", () => { // dom-ready brings it back if it reloads
      if (tracked.delete(wc) && wc.getURL().includes("/main_window/")) shells.add(wc);
    });
    return loaded;
  }

  function apply() {
    cache = null;
    for (const wc of shells) if (!wc.isDestroyed()) paint(wc, current());
    return Promise.all([...tracked.keys()].map(style)).then(() => {});
  }

  function attach() {
    electron.app.on("web-contents-created", (_e, wc) => watch(wc));
    for (const wc of electron.webContents.getAllWebContents()) { const loaded = watch(wc); if (wc.getURL()) loaded(); } // apply() styles them
    electron.nativeTheme.on("updated", () => { if (cache && cache.dark !== isDark()) apply(); });
  }

  return { apply, attach, ours };
}

module.exports = { createEngine };
