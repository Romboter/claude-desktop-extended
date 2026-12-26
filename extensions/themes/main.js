"use strict";
// Wires the store, the download and the engine, and answers the Themes page and the quick picker.
const fs = require("fs");
const path = require("path");
const store = require("./store");
const sources = require("./sources");
const css = require("./css");
const colors = require("./colors");
const { createEngine } = require("./engine");

const SOURCES = [{ id: "claude", title: "Claude Extended" }];
// the fork quick picker's set: surface, text, accent, pro, danger, warning, success
const SWATCHES = ["--bg-000", "--text-000", "--accent-brand", "--accent-pro-100", "--danger-100", "--warning-100", "--success-100"];
const https = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : "");

function start(api, electron = require("electron"), fetchFn = (u) => fetch(u, { signal: AbortSignal.timeout(30000) })) {
  const cfgFile = path.join(electron.app.getPath("userData"), "cdx-themes.json");
  const root = api.dataDir();
  const cfg = store.readConfig(cfgFile);
  const errors = {};
  let themes = new Map(), pending = null;
  // Few-color themes need the helper, an ES module, so the first load waits for it and so does every channel.
  const ready = colors.ready().then(() => { themes = store.loadThemes(root); });
  const after = (fn) => async (...args) => { await ready; return fn(...args); };
  const handle = (name, fn) => api.handle(name, after(fn));
  let preview = null; // {id, mode, sender, win, view, place}: held in memory only, so a restart forgets it

  const save = () => store.writeConfig(cfgFile, cfg);
  const missing = () => (cfg.active && !themes.has(cfg.active) ? cfg.active : "");
  const reducedMotion = () => {
    try { return electron.systemPreferences.getAnimationSettings().prefersReducedMotion; } catch { return false; }
  };
  const options = () => ({ backdrop: cfg.backdrop, animations: cfg.animations, frostPanel: cfg.frostPanel, frostField: cfg.frostField });

  const engine = createEngine({
    electron,
    build: css.build,
    getTheme: () => { const id = preview ? preview.id : cfg.active; return id ? store.resolve(id, themes) : null; },
    getForced: () => (preview ? preview.mode : null),
    getOptions: () => Object.assign(options(), { animations: cfg.animations && !reducedMotion() }),
    log: api.log,
  });

  function entry(id) {
    const t = store.resolve(id, themes), v = store.variants(t) || { light: {}, dark: {} };
    let changelog = "";
    try { changelog = fs.readFileSync(path.join(root, ...id.split("/"), "CHANGELOG.md"), "utf8"); } catch {}
    const backdrop = t.backdrop || (t.light && t.light.backdrop);
    return {
      id,
      title: String(t.title || id.split("/")[1]),
      description: String(t.description || ""),
      tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
      light: SWATCHES.map((k) => css.hslHex(v.light[k]) || "#3a3a46"),
      dark: SWATCHES.map((k) => css.hslHex(v.dark[k]) || "#3a3a46"),
      version: String(t.version || ""),
      author: String(t.author || ""),
      repository: https(t.repository),
      info: https(t.info),
      changelog,
      backdrop: String((backdrop && (typeof backdrop === "string" ? backdrop : backdrop.scene || backdrop.id || "custom")) || ""),
    };
  }

  const state = () => ({
    active: missing() ? "" : cfg.active,
    previous: cfg.previous,
    missing: missing(),
    options: options(),
    favorites: cfg.favorites.slice(),
    sources: SOURCES.map((s) => ({ id: s.id, title: s.title, installed: sources.installed(root, s.id), error: errors[s.id] || null })),
    themes: [...themes.keys()].filter((id) => !themes.get(id).hidden).map(entry),
    scenes: css.scenes(),
  });

  // Downloads what is missing or out of date. A failed update check is silent when a copy is installed.
  async function download() {
    let index = null, offline = null;
    try { index = await sources.fetchIndex(sources.INDEX_URL, fetchFn); } catch (e) { offline = e; }
    for (const s of SOURCES) {
      delete errors[s.id];
      const have = sources.installed(root, s.id);
      try {
        if (offline) { if (!have) throw offline; continue; }
        const src = index.sources.find((x) => x.id === s.id);
        if (!src) throw new Error("the themes index has no source " + s.id);
        if (src.version !== have) await sources.download(src, root, fetchFn);
      } catch (e) {
        errors[s.id] = String(e.message || e);
        api.log("download of " + s.id + " failed:", errors[s.id]);
      }
    }
    themes = store.loadThemes(root);
    await engine.apply();
    return state();
  }
  const sync = () => pending || (pending = download().finally(() => { pending = null; }));

  async function apply(id) {
    if (id !== "" && !themes.has(id)) throw new Error("unknown theme " + String(id));
    const was = missing() ? "" : cfg.active;
    if (id !== was) cfg.previous = was;
    cfg.active = id;
    save();
    closeBar(); // any apply ends a preview, and wins
    await engine.apply();
    return state();
  }

  // ---------- preview ----------
  // The whole app takes a theme without saving it. The bar is a view of our own on top of the window: a
  // separate file: document, which the engine never themes, so no theme or custom CSS can restyle it.
  const BAR = { width: 600, height: 64 };
  let barReady = false;
  function openBar() {
    if (!barReady) {
      barReady = true;
      const on = (name, fn) => electron.ipcMain.handle("cdx-themes-bar:" + name, (e, arg) => {
        if (!preview || e.sender !== preview.view.webContents) throw new Error("not the preview bar");
        return fn(arg);
      });
      on("state", barState);
      on("mode", async (mode) => { await show(preview.id, mode); return barState(); });
      on("apply", () => apply(preview.id).then(() => {}));
      on("cancel", () => cancel());
    }
    const win = electron.BaseWindow.getFocusedWindow() || electron.BrowserWindow.fromWebContents(preview.sender);
    if (!win) throw new Error("no window to preview in");
    const ses = electron.session.fromPartition("cdx-themes-picker");
    ses.setPermissionRequestHandler((_wc, _p, done) => done(false));
    ses.setPermissionCheckHandler(() => false);
    const view = new electron.WebContentsView({ webPreferences: { preload: path.join(__dirname, "bar-preload.js"), partition: "cdx-themes-picker", contextIsolation: true, nodeIntegration: false, sandbox: true } });
    view.setBackgroundColor("#00000000");
    const place = () => {
      const b = win.getContentBounds(), width = Math.min(BAR.width, b.width);
      view.setBounds({ x: Math.round((b.width - width) / 2), y: Math.max(0, b.height - BAR.height - 12), width, height: BAR.height });
    };
    place();
    win.contentView.addChildView(view);
    win.on("resize", place);
    win.once("closed", cancel);
    Object.assign(preview, { win, view, place });
    view.webContents.loadFile(path.join(__dirname, "bar.html")).catch((e) => { api.log("the preview bar did not load:", e.message); cancel(); });
  }
  const barState = () => ({ title: entry(preview.id).title, mode: preview.mode });

  function closeBar() {
    const p = preview;
    preview = null;
    if (!p || !p.view) return;
    if (!p.win.isDestroyed()) {
      p.win.removeListener("resize", p.place);
      p.win.removeListener("closed", cancel);
      p.win.contentView.removeChildView(p.view);
    }
    p.view.webContents.close();
  }

  async function show(id, mode) {
    if (!themes.has(id)) throw new Error("unknown theme " + String(id));
    if (mode !== "light" && mode !== "dark") throw new Error("unknown mode " + String(mode));
    Object.assign(preview, { id, mode });
    await engine.apply();
  }

  async function startPreview(sender, id, mode, from) {
    mode = mode || (electron.nativeTheme.shouldUseDarkColors ? "dark" : "light");
    if (!themes.has(id)) throw new Error("unknown theme " + String(id));
    if (mode !== "light" && mode !== "dark") throw new Error("unknown mode " + String(mode));
    const fresh = !preview;
    preview = Object.assign(preview || {}, { id, mode, sender, from });
    if (fresh) try { openBar(); } catch (e) { preview = null; throw e; }
    await engine.apply();
  }

  // Back to the saved theme, and to the list or details page the preview started from.
  async function cancel() {
    if (!preview) return;
    const { sender } = preview, back = preview.from === "list" ? "" : preview.id;
    closeBar();
    await engine.apply();
    if (sender.isDestroyed()) return;
    // The page opens Settings and waits for our Themes entry in it.
    sender.executeJavaScript("window.__cdxThemesReopen && window.__cdxThemesReopen(" + JSON.stringify(back) + ")").catch((e) => api.log("could not return to the theme:", e.message));
  }

  handle("preview", (c, id, mode, from) => startPreview(c.sender, id, mode, from));
  handle("state", () => state());
  handle("sync", () => sync());
  handle("apply", (_c, id) => apply(id));
  handle("back", () => apply(cfg.previous));
  handle("favorite", (_c, id, on) => {
    const rest = cfg.favorites.filter((x) => x !== id);
    cfg.favorites = on && themes.has(id) ? rest.concat(id) : rest;
    save();
    return state();
  });
  handle("options", async (_c, patch) => {
    const p = patch || {};
    for (const k of ["animations", "frostPanel", "frostField"]) if (typeof p[k] === "boolean") cfg[k] = p[k];
    if (p.backdrop === "" || p.backdrop === "off" || css.scenes().some((s) => s.id === p.backdrop)) cfg.backdrop = p.backdrop;
    save();
    await engine.apply();
    return state();
  });

  // ---------- quick picker (Ctrl+Shift+T) ----------
  // Ported from claude-desktop-extra (patches/community/add_feature_theme_picker.nim), MIT License.
  // It does not depend on the Settings page, and the engine never themes it (a file: page outside the app).
  let picker = null, channels = false;
  function openPicker() {
    if (picker && !picker.isDestroyed()) {
      if (picker.isMinimized()) picker.restore();
      picker.show();
      return picker.focus();
    }
    if (!channels) {
      channels = true;
      const on = (name, fn) => electron.ipcMain.handle("cdx-themes-picker:" + name, (e, arg) => {
        if (!picker || e.sender !== picker.webContents) throw new Error("not the picker window");
        return fn(arg);
      });
      on("state", after(state));
      on("sync", after(sync));
      on("apply", after(apply));
      on("close", () => picker.close());
    }
    // Its own session: the app blocks file: pages in the default one.
    const ses = electron.session.fromPartition("cdx-themes-picker");
    ses.setPermissionRequestHandler((_wc, _p, done) => done(false));
    ses.setPermissionCheckHandler(() => false);
    picker = new electron.BrowserWindow({
      width: 820, height: 620, minWidth: 460, minHeight: 360, title: "Themes", backgroundColor: "#0e0e11", autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, "picker-preload.js"), partition: "cdx-themes-picker", contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    picker.setMenuBarVisibility(false);
    picker.on("closed", () => { picker = null; });
    picker.loadFile(path.join(__dirname, "picker.html")).catch((e) => api.log("the quick picker did not load:", e.message));
  }

  function listen(wc) {
    wc.on("before-input-event", (e, input) => {
      if (preview && input.type === "keyDown" && input.key === "Escape" && !(picker && wc === picker.webContents)) {
        e.preventDefault();
        return void cancel();
      }
      if (input.type !== "keyDown" || !input.control || !input.shift || input.alt || input.meta || String(input.key).toLowerCase() !== "t") return;
      if (picker && wc === picker.webContents) return; // its page closes itself on the same keys
      e.preventDefault();
      try { openPicker(); } catch (err) { api.log("could not open the quick picker:", err.message); }
    });
  }
  electron.app.on("web-contents-created", (_e, wc) => listen(wc));
  for (const wc of electron.webContents.getAllWebContents()) listen(wc);

  engine.attach();
  ready.then(() => {
    if (missing() && themes.size) api.log("the theme " + missing() + " is not installed; using Claude default");
    return engine.apply(); // windows that are already open
  }).catch((e) => api.log("could not load the themes:", e.message));
}

module.exports = { start };
