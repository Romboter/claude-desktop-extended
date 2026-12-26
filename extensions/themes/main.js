"use strict";
// Wires the store, the download and the engine, and answers the Themes page and the quick picker.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const store = require("./store");
const sources = require("./sources");
const own = require("./own");
const added = require("./added");
const css = require("./css");
const colors = require("./colors");
const { createEngine } = require("./engine");

const BUILTIN = [
  { id: "claude", title: "Claude Extended", url: "" },
  { id: "tinted", title: "tinted-theming", url: "https://github.com/tinted-theming/schemes" },
  { id: "noctalia", title: "Noctalia", url: "https://github.com/noctalia-dev/community-palettes" },
];
// the user's own themes: always on, never downloaded
const LOCAL = [{ id: "own", title: "Added by you" }, { id: "added", title: "Added by you" }];
// the fork quick picker's set: surface, text, accent, pro, danger, warning, success
const SWATCHES = ["--bg-000", "--text-000", "--accent-brand", "--accent-pro-100", "--danger-100", "--warning-100", "--success-100"];
const FEW_SWATCHES = ["surface", "text", "accent", "pro", "danger", "warning", "success"];
const https = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : "");

function start(api, electron = require("electron"), fetchFn = (u) => fetch(u, { signal: AbortSignal.timeout(30000) })) {
  const cfgFile = path.join(electron.app.getPath("userData"), "cdx-themes.json");
  const root = api.dataDir();
  const ownDir = path.join(electron.app.getPath("userData"), "themes.d");
  const cfg = store.readConfig(cfgFile);
  const errors = {}, updates = {};
  let themes = new Map(), stored = new Map(), loaded, pending = null, chain = Promise.resolve();
  // Few-color themes need the helper, an ES module, so the first load waits for it and so does every channel.
  const merge = () => { themes = new Map([...stored, ...loaded.themes]); };
  // Their own folder alone is read again when a file in it changes: the downloads hold hundreds of themes.
  const rescanOwn = () => { loaded = own.load(ownDir, loaded); merge(); };
  function scan() {
    // a downloaded folder named "own" is not the user's: it would skip the question about its CSS
    stored = new Map([...store.loadThemes(root)].filter(([id]) => !id.startsWith("own/")));
    rescanOwn();
  }
  const ready = colors.ready().then(() => {
    try { fs.mkdirSync(ownDir, { recursive: true }); } catch (e) { api.log("could not make " + ownDir + ":", e.message); }
    scan();
    own.watch(ownDir, () => {
      rescanOwn();
      if (preview && !themes.has(preview.id)) cancel().catch((e) => api.log(e.message));
      else engine.apply().catch((e) => api.log(e.message));
    });
  });
  const after = (fn) => async (...args) => { await ready; return fn(...args); };
  const handle = (name, fn) => api.handle(name, after(fn));
  let preview = null; // {id, mode, sender, win, view, place}: held in memory only, so a restart forgets it

  const save = () => store.writeConfig(cfgFile, cfg);
  const missing = () => (cfg.active && !themes.has(cfg.active) ? cfg.active : "");
  const reducedMotion = () => {
    try { return electron.systemPreferences.getAnimationSettings().prefersReducedMotion; } catch { return false; }
  };
  const options = () => ({ backdrop: cfg.backdrop, animations: cfg.animations, frostPanel: cfg.frostPanel, frostField: cfg.frostField, overlay: cfg.overlay });

  const isOverlay = (id) => id.startsWith("own/") && !!themes.get(id)?.hidden;
  const overlays = () => [...themes.keys()].filter(isOverlay).map((id) => ({ id, title: String(themes.get(id).title || id.slice(4)) }));

  const engine = createEngine({
    electron,
    build: css.build,
    getTheme: () => {
      const id = preview ? preview.id : cfg.active;
      // the overlay is not resolved through "extends", and only its colors are taken
      return id ? store.overlay(store.resolve(id, themes), isOverlay(cfg.overlay) ? themes.get(cfg.overlay) : null) : null;
    },
    getForced: () => (preview ? preview.mode : null),
    getOptions: () => Object.assign(options(), { animations: cfg.animations && !reducedMotion(), customCss: !question() && cssAllowed(preview ? preview.id : cfg.active) }),
    log: api.log,
  });

  const list = () => [...BUILTIN, ...cfg.repos.map((r) => ({ ...r, removable: true }))];
  const find = (id) => {
    const s = list().find((x) => x.id === id);
    if (!s) throw new Error("unknown source " + String(id));
    return s;
  };
  const isOn = (id) => cfg.on[id] !== false;
  const shown = (id) => { const source = id.split("/")[0]; return isOn(source) && [...LOCAL, ...list()].some((s) => s.id === source) && !themes.get(id).hidden; };

  function entry(id) {
    // A few-color theme that gives all seven is listed from them, without expanding it; one that leaves some
    // out is expanded, so those swatches show the colors it will be painted with.
    const few = store.fewColors(themes.get(id));
    const plain = few && ["light", "dark"].every((m) => FEW_SWATCHES.every((k) => few[m][k]));
    const t = plain ? themes.get(id) : store.resolve(id, themes);
    const v = (!plain && store.variants(t)) || { light: {}, dark: {} };
    const swatches = (m) => SWATCHES.map((k, i) => (few && few[m][FEW_SWATCHES[i]]) || css.hslHex(v[m][k]) || "#3a3a46");
    let changelog = "";
    try { changelog = fs.readFileSync(path.join(root, ...id.split("/"), "CHANGELOG.md"), "utf8"); } catch {}
    const backdrop = t.backdrop || (!plain && t.light && t.light.backdrop);
    return {
      id,
      title: String(t.title || id.split("/")[1]),
      description: String(t.description || ""),
      tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
      light: swatches("light"),
      dark: swatches("dark"),
      version: String(t.version || ""),
      author: String(t.author || ""),
      repository: https(t.repository),
      info: https(t.info),
      changelog,
      backdrop: String((backdrop && (typeof backdrop === "string" ? backdrop : backdrop.scene || backdrop.id || "custom")) || ""),
      removable: LOCAL.some((s) => id.startsWith(s.id + "/")),
      update: !!updates[id],
    };
  }

  // ---------- custom CSS from outside ----------
  // CSS can hide or disguise parts of the app, permission prompts included, so CSS from anything but our own
  // sources applies only once the user has said yes to exactly that text.
  let asking = ""; // the theme an apply is waiting on
  const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
  function outsideCss(id) {
    if (!id || !themes.has(id) || [...BUILTIN, { id: "own" }].some((b) => b.id === id.split("/")[0])) return "";
    return css.customCss(store.resolve(id, themes));
  }
  const cssAllowed = (id) => { const text = outsideCss(id); return !text || cfg.cssApproved[id] === sha(text); };
  const unanswered = (id) => { const text = outsideCss(id); return !!text && ![cfg.cssApproved[id], cfg.cssDeclined[id]].includes(sha(text)); };
  // The applied theme asks by itself when an update changes its CSS.
  const question = () => (unanswered(asking) ? asking : unanswered(cfg.active) ? cfg.active : "");
  function ask() {
    const id = question();
    if (!id) return {};
    return { ask: { id, title: String(store.resolve(id, themes).title || id.split("/")[1]), css: outsideCss(id) } };
  }
  // seen is the text the answer is about: it counts for nothing else
  async function approveCss(id, yes, seen) {
    if (!id || id !== question()) throw new Error("there is no question about that theme");
    const text = outsideCss(id);
    if (seen !== text) return state(); // the CSS changed since it was shown: ask again
    const hash = sha(text);
    const [to, from] = yes ? [cfg.cssApproved, cfg.cssDeclined] : [cfg.cssDeclined, cfg.cssApproved];
    to[id] = hash;
    delete from[id];
    return apply(id); // saves
  }

  // so Options can say why the chosen scene is not on screen
  function sceneLeftOff() {
    if (!cfg.active || missing()) return {};
    const hidden = css.hiddenBackdrop(store.resolve(cfg.active, themes), { backdrop: cfg.backdrop, dark: electron.nativeTheme.shouldUseDarkColors });
    return hidden ? { backdropHidden: hidden } : {};
  }

  const state = () => ({
    active: missing() ? "" : cfg.active,
    previous: cfg.previous,
    missing: missing(),
    options: options(),
    favorites: cfg.favorites.slice(),
    sources: [...list().map((s) => ({
      id: s.id, title: s.title, on: isOn(s.id), installed: sources.installed(root, s.id),
      update: isOn(s.id) && !!updates[s.id], removable: !!s.removable, url: s.url, error: errors[s.id] || null,
    })), ...LOCAL.map((s) => ({ ...s, local: true, on: true, installed: null, update: false, removable: false, url: "", error: null }))],
    themes: [...themes.keys()].filter(shown).map(entry),
    scenes: css.scenes(),
    overlays: overlays(),
    errors: loaded.errors.slice(),
    ...ask(),
    ...sceneLeftOff(),
  });

  // ---------- sources ----------
  // One source operation at a time: they share the folders and the config.
  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const failed = (id, e) => { errors[id] = String(e.message || e); api.log("download of " + id + " failed:", errors[id]); };
  function fromIndex(id, index) {
    const src = index.sources.find((x) => x.id === id);
    if (!src) throw new Error("the themes index has no source " + id);
    return src;
  }
  async function reload() {
    scan();
    await engine.apply();
    return state();
  }

  // Downloads what is missing. Our own catalog updates itself; the others only say there is an update.
  // A failed update check is silent when a copy is installed.
  async function refresh(wanted, links) {
    let index = null, offline = null;
    if (wanted.some((s) => !s.removable)) try { index = await sources.fetchIndex(sources.INDEX_URL, fetchFn); } catch (e) { offline = e; }
    for (const s of wanted) {
      delete errors[s.id];
      delete updates[s.id];
      const have = sources.installed(root, s.id);
      try {
        if (s.removable) {
          if (!have) await sources.installRepo(s, root, fetchFn);
          else updates[s.id] = await sources.repoChanged(s, root, fetchFn).catch(() => false);
          continue;
        }
        if (offline) { if (!have) throw offline; continue; }
        if (have && !index.sources.some((x) => x.id === s.id)) continue;
        const src = await fromIndex(s.id, index), latest = src.commit || src.version;
        if (!have || (s.id === "claude" && latest !== have)) await sources.download(src, root, fetchFn);
        else updates[s.id] = latest !== have;
      } catch (e) { failed(s.id, e); }
    }
    if (links) await checkLinks();
    return reload();
  }
  const sync = () => pending || (pending = queue(() => refresh(list().filter((s) => isOn(s.id)), true)).finally(() => { pending = null; }));

  async function setSource(id, on) {
    find(id);
    cfg.on[id] = on === true;
    save();
    if (on !== true) { delete errors[id]; delete updates[id]; return state(); }
    return queue(() => (sources.installed(root, id) ? state() : refresh([find(id)])));
  }

  // ---------- themes added by link or zip ----------
  const linked = () => [...themes.keys()].filter((id) => id.startsWith("added/"));
  const linkOf = (id) => { try { return added.origin(root, id).url; } catch { return ""; } };
  async function checkLinks() {
    const seen = new Map(); // one link can bring many themes
    for (const id of linked()) {
      const url = linkOf(id);
      delete updates[id];
      if (!url) continue;
      if (!seen.has(url)) seen.set(url, await added.changed(root, id, fetchFn).catch(() => false));
      updates[id] = seen.get(url);
    }
  }
  async function updateTheme(id) {
    const url = linkOf(id);
    if (!url) throw new Error("unknown theme " + String(id));
    const same = linked().filter((x) => linkOf(x) === url);
    await added.fromLink(url, root, fetchFn); // a failure keeps the old copy
    for (const x of same) delete updates[x];
    return reload();
  }

  const add = (link) => {
    let repo = null;
    try { repo = sources.parseRepo(link); } catch {}
    if (repo) return addRepo(repo.url);
    return queue(async () => { await added.fromLink(link, root, fetchFn); return reload(); });
  };

  async function addZip(sender) {
    const opts = { properties: ["openFile"], filters: [{ name: "Zip files", extensions: ["zip"] }] };
    const win = electron.BrowserWindow.fromWebContents(sender);
    const pick = await (win ? electron.dialog.showOpenDialog(win, opts) : electron.dialog.showOpenDialog(opts));
    const file = !pick.canceled && pick.filePaths[0];
    if (!file) return state();
    return queue(async () => {
      if (fs.statSync(file).size > 20 * 1024 * 1024) throw new Error("zip is over 20 MB");
      added.fromZip(fs.readFileSync(file), root, "", path.basename(file, path.extname(file)));
      return reload();
    });
  }

  async function openFolder() {
    fs.mkdirSync(ownDir, { recursive: true });
    const failure = await electron.shell.openPath(ownDir);
    if (failure) throw new Error(failure);
    return state();
  }

  // The favorite and the CSS answer stay, for when the theme comes back.
  const removeTheme = (id) => queue(async () => {
    if (typeof id === "string" && id.startsWith("own/")) await own.remove(ownDir, loaded, id, (f) => electron.shell.trashItem(f));
    else if (typeof id === "string" && id.startsWith("added/")) added.remove(root, id);
    else throw new Error("this theme cannot be removed");
    delete updates[id];
    if (asking === id) asking = "";
    if (cfg.active === id) cfg.active = "";
    if (cfg.previous === id) cfg.previous = "";
    save();
    if (preview && preview.id === id) await cancel();
    return reload();
  });

  const update = (id) => queue(async () => {
    if (typeof id === "string" && id.startsWith("added/")) return updateTheme(id);
    const s = find(id);
    delete errors[id];
    try {
      if (s.removable) await sources.installRepo(s, root, fetchFn);
      else await sources.download(await fromIndex(id, await sources.fetchIndex(sources.INDEX_URL, fetchFn)), root, fetchFn);
      delete updates[id];
    } catch (e) { failed(id, e); }
    return reload();
  });

  const folders = () => { try { return fs.readdirSync(root).filter((n) => !n.startsWith(".")); } catch { return []; } };
  // A removed repo's folder stays while the active or previous theme is in it.
  function prune() {
    for (const id of folders()) {
      if (!sources.meta(root, id)?.url || cfg.repos.some((r) => r.id === id)) continue;
      if ([cfg.active, cfg.previous].some((x) => x.startsWith(id + "/"))) continue;
      fs.rmSync(path.join(root, id), { recursive: true, force: true });
      for (const key of [...themes.keys()]) if (key.startsWith(id + "/")) { themes.delete(key); stored.delete(key); }
    }
  }

  const addRepo = (link) => queue(async () => {
    const { repo, name, url } = sources.parseRepo(link), same = (u) => String(u).toLowerCase() === url.toLowerCase();
    if (cfg.repos.some((r) => same(r.url))) throw new Error("that repo is already added");
    // a repo removed and added again takes its old folder back, so its favorites return
    let id = folders().find((f) => !store.RESERVED.includes(f) && same(sources.meta(root, f)?.url) && !cfg.repos.some((r) => r.id === f));
    if (!id) {
      const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 60) || "repo";
      const taken = new Set([...store.RESERVED, ...list().map((s) => s.id), ...folders()]);
      id = base;
      for (let n = 2; taken.has(id); n++) id = base + "-" + n;
    }
    const source = { id, title: repo, url };
    await sources.installRepo(source, root, fetchFn); // a refusal adds nothing
    cfg.repos = cfg.repos.concat(source);
    cfg.on[id] = true;
    save();
    return reload();
  });

  const removeRepo = (id) => queue(async () => {
    if (!cfg.repos.some((r) => r.id === id)) throw new Error("this source cannot be removed");
    cfg.repos = cfg.repos.filter((r) => r.id !== id);
    delete cfg.on[id];
    delete errors[id];
    delete updates[id];
    save();
    prune();
    return reload();
  });

  async function apply(id) {
    if (id !== "" && !themes.has(id)) throw new Error("unknown theme " + String(id));
    if (unanswered(id)) { // ask first; nothing is applied
      asking = id;
      if (preview) await cancel(); // the question is on the Themes page, behind the preview
      else await engine.apply();
      return state();
    }
    asking = "";
    const was = missing() ? "" : cfg.active;
    if (id !== was) cfg.previous = was;
    cfg.active = id;
    save();
    closeBar(); // any apply ends a preview, and wins
    prune();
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
  handle("source", (_c, id, on) => setSource(id, on));
  handle("addRepo", (_c, url) => addRepo(url));
  handle("removeRepo", (_c, id) => removeRepo(id));
  handle("update", (_c, id) => update(id));
  handle("add", (_c, link) => add(link));
  handle("addZip", (c) => addZip(c.sender));
  handle("openFolder", () => openFolder());
  handle("removeTheme", (_c, id) => removeTheme(id));
  handle("apply", (_c, id) => apply(id));
  handle("approveCss", (_c, id, yes, seen) => approveCss(id, yes === true, seen));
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
    if (p.backdrop === "" || p.backdrop === "off" || css.scenes().some((s) => s.id === p.backdrop || s.twin === p.backdrop)) cfg.backdrop = p.backdrop;
    if (p.overlay === "" || typeof p.overlay === "string" && isOverlay(p.overlay)) cfg.overlay = p.overlay;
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
      on("approveCss", after((a) => approveCss(a && a.id, !!a && a.yes === true, a && a.css)));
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
    picker.on("closed", () => {
      picker = null;
      if (asking) { asking = ""; engine.apply().catch((e) => api.log(e.message)); } // closed without an answer
    });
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
