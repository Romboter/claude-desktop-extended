"use strict";
// main.js: the page channels, with a fake electron and a fake download.
const assert = require("node:assert"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { EventEmitter } = require("events");
const { zip } = require("./fixtures/zip");
const main = require("../extensions/themes/main");

const read = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "themes", n + ".json"), "utf8"));
const bundle = zip([
  ["themes/gta-vi/theme.json", JSON.stringify(read("gta-vi"))],
  ["themes/gta-vi/CHANGELOG.md", "# 1.0.0\n"],
  ["themes/catppuccin-mocha/theme.json", JSON.stringify(read("catppuccin-mocha"))],
  ["themes/base/theme.json", JSON.stringify({ ...read("gta-vi"), name: "base", hidden: true, info: "javascript:alert(1)" })],
]);
const index = { version: 1, sources: [{ id: "claude", title: "Claude Extended", version: "v1", url: "u/zip", sha256: crypto.createHash("sha256").update(bundle).digest("hex") }] };
const online = async (u) => new Response(u === "u/zip" ? bundle : JSON.stringify(index));
const offline = async () => { throw new Error("getaddrinfo ENOTFOUND"); };

const tick = () => new Promise((r) => setTimeout(r, 20));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-themes-"));
function boot(fetchFn, windows = [], reduced = false) {
  const electron = {
    app: Object.assign(new EventEmitter(), { getPath: () => userData }),
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: reduced }) },
    webContents: { getAllWebContents: () => windows },
    BrowserWindow: { fromWebContents: () => null },
  };
  const channels = {}, logs = [];
  main.start({ handle: (c, f) => (channels[c] = (...a) => f({}, ...a)), log: (...a) => logs.push(a.join(" ")), dataDir: () => path.join(userData, "data") }, electron, fetchFn);
  return { c: channels, logs, electron };
}
const cfgFile = path.join(userData, "cdx-themes.json");
const saved = () => JSON.parse(fs.readFileSync(cfgFile, "utf8"));

(async () => {
  fs.writeFileSync(cfgFile, "{nope");
  let t = boot(offline);
  let s = await t.c.state();
  assert.deepStrictEqual(Object.keys(s), ["active", "previous", "missing", "options", "favorites", "sources", "themes", "scenes"]);
  assert.strictEqual(s.active, "");
  assert.strictEqual(s.missing, "");
  assert.deepStrictEqual(s.options, { backdrop: "", animations: true, frostPanel: false, frostField: false });
  assert.deepStrictEqual(s.sources, [{ id: "claude", title: "Claude Extended", installed: null, error: null }]);
  assert.deepStrictEqual(s.themes, []);
  assert(s.scenes.some((x) => x.id === "aurora"));

  s = await t.c.sync();
  assert.match(s.sources[0].error, /ENOTFOUND/);
  assert.strictEqual(s.sources[0].installed, null);

  t = boot(online);
  const [a, b] = await Promise.all([t.c.sync(), t.c.sync()]); // two pages opening at once
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(a.sources, [{ id: "claude", title: "Claude Extended", installed: "v1", error: null }]);
  assert.deepStrictEqual(a.themes.map((x) => x.id), ["claude/catppuccin-mocha", "claude/gta-vi"]); // hidden left out
  const gta = a.themes[1];
  assert.deepStrictEqual(Object.keys(gta), ["id", "title", "description", "tags", "light", "dark", "version", "author", "repository", "info", "changelog", "backdrop"]);
  assert.strictEqual(gta.title, "GTA VI");
  // seven swatches: surface, text, accent, pro, danger, warning, success
  const vars = read("gta-vi").light, hex = require("../extensions/themes/css").hslHex;
  const keys = ["--bg-000", "--text-000", "--accent-brand", "--accent-pro-100", "--danger-100", "--warning-100", "--success-100"];
  assert.deepStrictEqual(gta.light, keys.map((k) => hex(vars[k]) || "#3a3a46"));
  assert.strictEqual(gta.dark.length, 7);
  assert.strictEqual(gta.changelog, "# 1.0.0\n");
  assert.strictEqual(gta.backdrop, "gta-vi");
  assert.strictEqual(gta.info, "");

  t = boot(offline);
  s = await t.c.sync();
  assert.strictEqual(s.sources[0].error, null); // already downloaded: an update check that fails is silent
  assert.strictEqual(s.themes.length, 2);

  s = await t.c.apply("claude/gta-vi");
  assert.strictEqual(s.active, "claude/gta-vi");
  s = await t.c.apply("claude/catppuccin-mocha");
  s = await t.c.apply("claude/catppuccin-mocha");
  assert.strictEqual(s.previous, "claude/gta-vi");
  s = await t.c.back();
  assert.deepStrictEqual([s.active, s.previous], ["claude/gta-vi", "claude/catppuccin-mocha"]);
  assert.strictEqual(saved().active, "claude/gta-vi");
  await assert.rejects(async () => t.c.apply("claude/nope"), /unknown theme/);
  await assert.rejects(async () => t.c.apply({}), /unknown theme/);
  s = await t.c.apply("");
  assert.strictEqual(s.active, "");

  s = await t.c.favorite("claude/gta-vi", true);
  s = await t.c.favorite("claude/gta-vi", true);
  assert.deepStrictEqual(s.favorites, ["claude/gta-vi"]);
  s = await t.c.favorite("claude/gta-vi", false);
  assert.deepStrictEqual(s.favorites, []);

  s = await t.c.options({ backdrop: "aurora", frostPanel: true, animations: "no", junk: 1 });
  assert.deepStrictEqual(s.options, { backdrop: "aurora", animations: true, frostPanel: true, frostField: false });
  s = await t.c.options({ backdrop: "../x" });
  assert.strictEqual(s.options.backdrop, "aurora");

  // the system asks for reduced motion: the spinner arrives without its animation
  for (const reduced of [false, true]) {
    const js = [], page = Object.assign(new EventEmitter(), { getURL: () => "https://claude.ai/", getType: () => "window", isDestroyed: () => false,
      insertCSS: async () => "k", removeInsertedCSS: async () => {}, executeJavaScript: async (x) => js.push(x) });
    fs.writeFileSync(cfgFile, JSON.stringify({ active: "claude/gta-vi" }));
    boot(offline, [page], reduced);
    await tick();
    assert.strictEqual(/__CDB_SPINNER_SPEC=[^\n]*"animation"/.test(js.at(-1)), !reduced);
  }

  // ---------- quick picker ----------
  {
    const opened = [];
    class Win extends EventEmitter {
      constructor(o) { super(); this.opts = o; this.focused = 0; this.webContents = new EventEmitter(); opened.push(this); }
      isDestroyed() { return false; }
      isMinimized() { return false; }
      setMenuBarVisibility() {}
      show() {}
      focus() { this.focused++; }
      close() { this.emit("closed"); }
      loadFile(f) { this.file = f; return Promise.resolve(); }
    }
    const app = Object.assign(new EventEmitter(), { getPath: () => userData });
    const wc = new EventEmitter(), ipc = {};
    Object.assign(wc, { getURL: () => "https://example.com/", isDestroyed: () => false });
    const BrowserWindow = Object.assign(Win, { fromWebContents: () => null });
    const electron = {
      app, BrowserWindow,
      ipcMain: { handle: (c, f) => (ipc[c] = f) },
      session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {} }) },
      nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
      systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: false }) },
      webContents: { getAllWebContents: () => [wc] }, // open before the extension started
    };
    fs.writeFileSync(cfgFile, "{}");
    main.start({ handle() {}, log() {}, dataDir: () => path.join(userData, "data") }, electron, offline);
    let prevented = 0;
    const press = (target, extra) => target.emit("before-input-event", { preventDefault: () => prevented++ }, { type: "keyDown", control: true, shift: true, key: "T", ...extra });
    press(wc, { shift: false });
    press(wc, { type: "keyUp" });
    press(wc, { alt: true });
    assert.strictEqual(opened.length, 0);
    press(wc);
    assert.strictEqual(opened.length, 1);
    assert.strictEqual(prevented, 1);
    const win = opened[0];
    assert(fs.existsSync(win.file) && fs.existsSync(win.opts.webPreferences.preload));
    assert(win.opts.webPreferences.sandbox && win.opts.webPreferences.contextIsolation && !win.opts.webPreferences.nodeIntegration);
    const later = new EventEmitter();
    app.emit("web-contents-created", {}, later);
    press(later, { key: "t" });
    assert.strictEqual(opened.length, 1);
    assert.strictEqual(win.focused, 1); // second press focuses
    // the channels answer the picker only
    const mine = { sender: win.webContents };
    assert.strictEqual((await ipc["cdx-themes-picker:state"](mine)).themes.length, 2);
    assert.strictEqual((await ipc["cdx-themes-picker:apply"](mine, "claude/gta-vi")).active, "claude/gta-vi");
    await assert.rejects(async () => ipc["cdx-themes-picker:apply"]({ sender: later }, ""), /not the picker/);
    ipc["cdx-themes-picker:close"](mine);
    press(wc);
    assert.strictEqual(opened.length, 2); // closed, so it opens again
  }

  // ---------- preview ----------
  {
    const css = require("../extensions/themes/css"), store = require("../extensions/themes/store");
    const loaded = store.loadThemes(path.join(userData, "data"));
    const sheet = (id, mode) => css.build(store.resolve(id, loaded), { dark: mode === "dark", animations: true, backdrop: "aurora", frostPanel: true, frostField: false }).css;
    const live = new Map(); let n = 0;
    const keys = [], scripts = [];
    const page = Object.assign(new EventEmitter(), { getURL: () => "https://claude.ai/new", getType: () => "window", isDestroyed: () => false,
      insertCSS: async (c) => { live.set("k" + ++n, c); return "k" + n; }, removeInsertedCSS: async (k) => { live.delete(k); },
      executeJavaScript: async (x) => { scripts.push(x); }, sendInputEvent: (e) => keys.push(e) });
    const shown = () => [...live.values()].join("");
    const views = [];
    const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
      contentView: { addChildView: (v) => views.push(v), removeChildView: (v) => views.splice(views.indexOf(v), 1) } });
    class View {
      constructor(o) { this.opts = o; this.webContents = Object.assign(new EventEmitter(), { loadFile: async (f) => { this.file = f; }, close: () => { this.closed = true; }, focus() {} }); }
      setBounds(b) { this.bounds = b; }
      setBackgroundColor() {}
    }
    const channels = {}, ipc = {};
    const electron = {
      app: Object.assign(new EventEmitter(), { getPath: () => userData }),
      nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
      systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: false }) },
      webContents: { getAllWebContents: () => [page] },
      BrowserWindow: { fromWebContents: () => null }, BaseWindow: { getFocusedWindow: () => win }, WebContentsView: View,
      ipcMain: { handle: (c, f) => (ipc[c] = f) },
      session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }) },
    };
    const before = JSON.stringify({ active: "claude/gta-vi", previous: "", backdrop: "aurora", frostPanel: true });
    fs.writeFileSync(cfgFile, before);
    main.start({ handle: (c, f) => (channels[c] = (...a) => f({ sender: page }, ...a)), log() {}, dataDir: () => path.join(userData, "data") }, electron, offline);
    await tick();
    const own = shown();

    await assert.rejects(async () => channels.preview("claude/nope", "dark"), /unknown theme/);
    await assert.rejects(async () => channels.preview("claude/gta-vi", "sepia"), /unknown mode/);
    await channels.preview("claude/catppuccin-mocha", "dark"); // Claude itself stays light
    assert.strictEqual(shown(), sheet("claude/catppuccin-mocha", "dark"));
    assert.strictEqual(fs.readFileSync(cfgFile, "utf8"), before); // nothing saved
    assert.strictEqual((await channels.state()).active, "claude/gta-vi");
    assert.strictEqual(views.length, 1);
    const bar = views[0], mine = { sender: bar.webContents };
    const held = () => scripts.filter((x) => x.includes("__cdxMode")).at(-1);
    assert(held().endsWith('("dark")')); // the page takes the previewed mode for Claude's own tokens
    assert(fs.existsSync(bar.file) && fs.existsSync(bar.opts.webPreferences.preload) && bar.opts.webPreferences.sandbox);
    assert(bar.bounds.y + bar.bounds.height <= 800 && bar.bounds.x >= 0);
    assert.deepStrictEqual(await ipc["cdx-themes-bar:state"](mine), { title: "Catppuccin Mocha", mode: "dark" });
    await assert.rejects(async () => ipc["cdx-themes-bar:apply"]({ sender: page }), /not the preview bar/);
    await ipc["cdx-themes-bar:mode"](mine, "light");
    assert.strictEqual(shown(), sheet("claude/catppuccin-mocha", "light"));
    await channels.preview("claude/catppuccin-mocha", "light");
    assert.strictEqual(views.length, 1); // still one bar

    let prevented = 0;
    page.emit("before-input-event", { preventDefault: () => prevented++ }, { type: "keyDown", key: "Escape" });
    await tick();
    assert.strictEqual(prevented, 1);
    assert.strictEqual(shown(), own);
    assert(views.length === 0 && bar.closed);
    assert(held().endsWith("(null)")); // and gets its own back
    assert(scripts.some((x) => x.includes('__cdxThemesReopen("claude/catppuccin-mocha")')));
    assert.strictEqual(keys.length, 0); // the page opens Settings itself: a key press needs the window focused
    page.emit("before-input-event", { preventDefault: () => prevented++ }, { type: "keyDown", key: "Escape" });
    assert.strictEqual(prevented, 1); // Esc is the app's again

    scripts.length = 0; keys.length = 0;
    scripts.length = 0;
    await channels.preview("claude/catppuccin-mocha", "dark", "list");
    await ipc["cdx-themes-bar:cancel"]({ sender: views[0].webContents });
    assert(scripts.some((x) => x.includes('__cdxThemesReopen("")'))); // back to the list, not the details page

    scripts.length = 0; keys.length = 0;
    await channels.preview("claude/catppuccin-mocha", "dark");
    await ipc["cdx-themes-bar:apply"]({ sender: views[0].webContents });
    assert.strictEqual(views.length, 0);
    assert.deepStrictEqual([saved().active, saved().previous], ["claude/catppuccin-mocha", "claude/gta-vi"]);
    assert(!scripts.some((x) => x.includes("__cdxThemesReopen")) && !keys.length);

    await channels.preview("claude/catppuccin-mocha", "dark");
    await channels.apply("claude/gta-vi"); // picker or list mid-preview: it wins
    assert.strictEqual(views.length, 0);
    assert.strictEqual(shown(), own);
  }

  fs.writeFileSync(cfgFile, JSON.stringify({ active: "claude/gone" }));
  t = boot(offline);
  s = await t.c.state();
  assert.deepStrictEqual([s.active, s.missing], ["", "claude/gone"]);
  s = await t.c.apply("claude/gta-vi");
  assert.deepStrictEqual([s.previous, s.missing], ["", ""]);

  fs.rmSync(userData, { recursive: true, force: true });
  console.log("themes main ok");
})().catch((e) => { console.error(e); process.exit(1); });
