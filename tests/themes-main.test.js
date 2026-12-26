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
const index = { version: 1, sources: [{ id: "claude", title: "Claude Extended", version: "v1", url: "https://x/zip", sha256: crypto.createHash("sha256").update(bundle).digest("hex") }] };
const online = async (u) => new Response(u === "https://x/zip" ? bundle : JSON.stringify(index));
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
  assert.deepStrictEqual(Object.keys(s), ["active", "previous", "missing", "options", "favorites", "sources", "themes", "scenes", "overlays", "errors"]);
  assert(fs.statSync(path.join(userData, "themes.d")).isDirectory()); // made at start
  assert.strictEqual(s.active, "");
  assert.strictEqual(s.missing, "");
  assert.deepStrictEqual(s.options, { backdrop: "", animations: true, frostPanel: false, frostField: false, overlay: "" });
  const row = (id, title, on, installed, url = "") => ({ id, title, on, installed, update: false, removable: false, url, error: null });
  const builtin = (installed) => [
    row("claude", "Claude Extended", true, installed),
    row("tinted", "tinted-theming", false, null, "https://github.com/tinted-theming/schemes"),
    row("noctalia", "Noctalia", false, null, "https://github.com/noctalia-dev/community-palettes"),
  ];
  const mine = ["own", "added"].map((id) => ({ ...row(id, "Added by you", true, null), local: true }));
  assert.deepStrictEqual(s.sources, [...builtin(null), ...mine]);
  assert.deepStrictEqual(s.themes, []);
  assert(s.scenes.some((x) => x.id === "aurora"));

  s = await t.c.sync();
  assert.match(s.sources[0].error, /ENOTFOUND/);
  assert.strictEqual(s.sources[0].installed, null);

  t = boot(online);
  const [a, b] = await Promise.all([t.c.sync(), t.c.sync()]); // two pages opening at once
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(a.sources, [...builtin("v1"), ...mine]);
  assert.deepStrictEqual(a.themes.map((x) => x.id), ["claude/catppuccin-mocha", "claude/gta-vi"]); // hidden left out
  const gta = a.themes[1];
  assert.deepStrictEqual(Object.keys(gta), ["id", "title", "description", "tags", "light", "dark", "version", "author", "repository", "info", "changelog", "backdrop", "removable", "update"]);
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
  assert.deepStrictEqual(s.options, { backdrop: "aurora", animations: true, frostPanel: true, frostField: false, overlay: "" });
  s = await t.c.options({ backdrop: "../x" });
  assert.strictEqual(s.options.backdrop, "aurora");
  // the pinned scene is drawn for dark only, and Claude is light
  assert(!("backdropHidden" in s)); // Claude default draws no backdrop at all
  s = await t.c.apply("claude/gta-vi");
  assert.deepStrictEqual(s.backdropHidden, { title: "Aurora", mode: "dark" });
  t.electron.nativeTheme.shouldUseDarkColors = true;
  assert(!("backdropHidden" in (await t.c.state())));
  t.electron.nativeTheme.shouldUseDarkColors = false;
  s = await t.c.options({ backdrop: "night-reef" }); // either twin is a valid choice
  assert.strictEqual(s.options.backdrop, "night-reef");
  assert(!("backdropHidden" in s));
  await t.c.options({ backdrop: "aurora" });
  await t.c.apply("");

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

  // ---------- the themes folder ----------
  {
    const dir = path.join(userData, "themes.d");
    fs.writeFileSync(path.join(dir, "mine.jsonc"), '{ // mine\n "light": {"--bg-100":"#112233"}, "customCss": "a{color:red}" }');
    fs.writeFileSync(path.join(dir, "broken.json"), "{ half");
    fs.writeFileSync(cfgFile, "{}");
    // a folder downloaded under the reserved name is not taken for the user's own
    fs.mkdirSync(path.join(userData, "data", "own", "planted"), { recursive: true });
    fs.writeFileSync(path.join(userData, "data", "own", "planted", "theme.json"), '{"customCss":"a{}"}');
    const u = boot(offline);
    let v = await u.c.state();
    assert(v.themes.some((x) => x.id === "own/mine") && !v.themes.some((x) => x.id === "own/planted"));
    assert.deepStrictEqual(v.errors.map((e) => e.file), ["broken.json"]);
    v = await u.c.apply("own/mine");
    assert.deepStrictEqual([v.active, v.ask], ["own/mine", undefined]); // your own CSS never asks
    await assert.rejects(async () => u.c.source("own", false), /unknown source/);
    // an edit repaints within a second
    let painted = "";
    const win = { isDestroyed: () => false, getURL: () => "https://claude.ai/new", once() {}, on() {},
      removeInsertedCSS: async () => {}, insertCSS: async (text) => { painted = text; return "k"; }, executeJavaScript: async () => {} };
    const w = boot(offline, [win]);
    await w.c.state();
    const until = async (want) => { for (let i = 0; i < 100 && !painted.includes(want); i++) await new Promise((r) => setTimeout(r, 10)); assert(painted.includes(want), want); };
    await until("color:red");
    fs.writeFileSync(path.join(dir, "mine.jsonc"), '{ "light": {"--bg-100":"#112233"}, "customCss": "a{color:blue}" }');
    await until("color:blue");

    // ---------- wallpaper overlay ----------
    const over = (o) => fs.writeFileSync(path.join(dir, "wall.json"), JSON.stringify(o));
    const reloaded = async (test) => { for (let i = 0; i < 100; i++) { v = await w.c.state(); if (test()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail("no reload"); };
    over({ hidden: true, surface: "#101010" });
    await reloaded(() => v.overlays.length);
    assert.deepStrictEqual([v.overlays, v.errors.map((e) => e.file)], [[{ id: "own/wall", title: "wall" }], ["broken.json"]]);
    assert(!v.themes.some((x) => x.id === "own/wall"));
    v = await w.c.options({ overlay: "own/mine" }); // not an overlay
    assert.strictEqual(v.options.overlay, "");
    await w.c.apply("own/mine");
    assert(!painted.includes("0 0% 6.3%"));
    v = await w.c.options({ overlay: "own/wall" });
    assert.strictEqual(v.options.overlay, "own/wall");
    await until("0 0% 6.3%");
    assert(painted.includes("color:blue"));
    over({ hidden: true, surface: "#202020" }); // the tool writes it again
    await until("0 0% 12.5%");
    fs.rmSync(path.join(dir, "wall.json"));
    await reloaded(() => !v.overlays.length);
    for (let i = 0; i < 100 && painted.includes("0 0% 12.5%"); i++) await new Promise((r) => setTimeout(r, 10));
    assert(!painted.includes("0 0% 12.5%") && painted.includes("color:blue"), "a missing overlay leaves the theme alone");
    assert.strictEqual(v.options.overlay, "own/wall"); // kept, for when the file comes back
    painted = "";
    over({ hidden: true, surface: "#101010" });
    await until("0 0% 6.3%");
    await w.c.apply("");
    painted = "";
    over({ hidden: true, surface: "#202020" });
    await new Promise((r) => setTimeout(r, 600));
    assert.strictEqual(painted, ""); // no theme, nothing painted
    await w.c.options({ overlay: "" });
    fs.rmSync(path.join(dir, "wall.json"));
    v = await u.c.sync();
    assert.strictEqual(v.sources.find((x) => x.id === "own").error, null); // never downloaded
    fs.rmSync(path.join(dir, "mine.jsonc"));
    fs.rmSync(path.join(dir, "broken.json"));
    fs.rmSync(path.join(userData, "data", "own"), { recursive: true });
  }

  fs.writeFileSync(cfgFile, JSON.stringify({ active: "claude/gone" }));
  t = boot(offline);
  s = await t.c.state();
  assert.deepStrictEqual([s.active, s.missing], ["", "claude/gone"]);
  s = await t.c.apply("claude/gta-vi");
  assert.deepStrictEqual([s.previous, s.missing], ["", ""]);

  await sourceKinds();
  await addedThemes();
  await approval();
  fs.rmSync(userData, { recursive: true, force: true });
  console.log("themes main ok");
})().catch((e) => { console.error(e); process.exit(1); });

// ---------- custom CSS from an added repo ----------
async function approval() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-themes-css-"));
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const theme = (rule, extra) => JSON.stringify({ dark: { "--bg-000": "0 0% 5%", "--bg-100": "0 0% 8%" }, customCss: rule, ...extra });
  const web = new Map();
  const INDEX = require("../extensions/themes/sources").INDEX_URL;
  const listing = (id, buf) => { web.set("https://x/" + sha(buf), buf); return { id, version: sha(buf), url: "https://x/" + sha(buf), sha256: sha(buf) }; };
  web.set(INDEX, JSON.stringify({ version: 1, sources: [listing("claude", zip([["themes/ours/theme.json", theme(".ours{}")]]))] }));
  const publish = (rule) => web.set("https://raw.githubusercontent.com/c/cat/HEAD/index.json", JSON.stringify({ version: 1, sources: [listing("x", zip([
    ["themes/evil/theme.json", theme(rule, { title: "Evil" })], ["themes/other/theme.json", theme(".other{}")], ["themes/plain/theme.json", theme("")],
  ]))] }));
  publish(".v1{}");
  const fetchFn = async (u) => new Response(web.get(u) || "", { status: web.has(u) ? 200 : 404 });

  const live = new Map(); let n = 0;
  const page = Object.assign(new EventEmitter(), { getURL: () => "https://claude.ai/new", getType: () => "window", isDestroyed: () => false,
    insertCSS: async (c) => { live.set("k" + ++n, c); return "k" + n; }, removeInsertedCSS: async (k) => { live.delete(k); }, executeJavaScript: async () => {} });
  const shown = () => [...live.values()].join("");
  const views = [];
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    contentView: { addChildView: (v) => views.push(v), removeChildView: (v) => views.splice(views.indexOf(v), 1) } });
  class View { constructor() { this.webContents = Object.assign(new EventEmitter(), { loadFile: async () => {}, close() {} }); } setBounds() {} setBackgroundColor() {} }
  const ipc = {}, channels = {};
  const electron = {
    app: Object.assign(new EventEmitter(), { getPath: () => dir }),
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: true }),
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: false }) },
    webContents: { getAllWebContents: () => [page] },
    BrowserWindow: { fromWebContents: () => null }, BaseWindow: { getFocusedWindow: () => win }, WebContentsView: View,
    ipcMain: { handle: (c, f) => (ipc[c] = f) },
    session: { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }) },
  };
  main.start({ handle: (c, f) => (channels[c] = (...a) => f({ sender: page }, ...a)), log() {}, dataDir: () => path.join(dir, "data") }, electron, fetchFn);
  const call = async (c, ...a) => { const s = await channels[c](...a); await tick(); return s; };
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, "cdx-themes.json"), "utf8"));

  await call("sync");
  let s = await call("apply", "claude/ours"); // our own sources never ask
  assert(!("ask" in s) && shown().includes(".ours{}"));
  await call("addRepo", "https://github.com/c/cat");
  s = await call("apply", "cat/plain"); // no CSS, nothing to ask
  assert(!("ask" in s) && s.active === "cat/plain");
  await call("apply", "claude/ours");

  // asks, applies nothing, and the active theme's CSS is off meanwhile
  s = await call("apply", "cat/evil");
  assert.deepStrictEqual(s.ask, { id: "cat/evil", title: "Evil", css: ".v1{}" });
  assert.strictEqual(s.active, "claude/ours");
  assert(shown().includes("--bg-000") && !shown().includes(".ours{}") && !shown().includes(".v1{}"));
  await assert.rejects(async () => channels.approveCss("cat/other", true, ".other{}"), /no question/);
  s = await call("apply", "claude/ours"); // backing out
  assert(!("ask" in s) && shown().includes(".ours{}"));

  s = await call("apply", "cat/evil");
  s = await call("approveCss", "cat/evil", true, s.ask.css);
  assert(!("ask" in s) && s.active === "cat/evil" && s.previous === "claude/ours" && shown().includes(".v1{}"));
  assert.strictEqual(saved().cssApproved["cat/evil"], sha(".v1{}"));
  await call("apply", "claude/ours");
  s = await call("apply", "cat/evil"); // asked once
  assert(!("ask" in s) && shown().includes(".v1{}"));

  // an update changes the CSS of the applied theme: it goes off and is asked again
  publish(".v2{}");
  s = await call("update", "cat");
  assert.deepStrictEqual([s.ask.id, s.ask.css, s.active], ["cat/evil", ".v2{}", "cat/evil"]);
  assert(!shown().includes(".v2{}") && !shown().includes(".v1{}"));
  // the answer counts only for the CSS that was shown
  s = await call("approveCss", "cat/evil", true, ".v1{}");
  assert.strictEqual(s.ask.css, ".v2{}");
  assert(!shown().includes(".v2{}"));
  s = await call("approveCss", "cat/evil", true, s.ask.css);
  assert(shown().includes(".v2{}"));

  // no applies the theme without its CSS, and is remembered
  await call("apply", "claude/ours");
  s = await call("apply", "cat/other");
  s = await call("approveCss", "cat/other", false, ".other{}");
  assert(!("ask" in s) && s.active === "cat/other" && shown().includes("--bg-000") && !shown().includes(".other{}"));
  await call("apply", "claude/ours");
  s = await call("apply", "cat/other");
  assert(!("ask" in s) && s.active === "cat/other" && !shown().includes(".other{}"));

  // preview of an unapproved theme runs without its CSS and asks nothing; the bar's Apply asks
  publish(".v4{}");
  await call("apply", "claude/ours");
  await call("update", "cat");
  await call("preview", "cat/evil", "dark");
  assert(!("ask" in (await call("state"))) && shown().includes("--bg-000") && !shown().includes(".v4{}"));
  await ipc["cdx-themes-bar:apply"]({ sender: views[0].webContents });
  s = await call("state");
  assert.deepStrictEqual([s.ask.id, s.active, views.length], ["cat/evil", "claude/ours", 0]);
  await call("apply", "claude/ours");

  // a removed repo's applied theme is still not trusted
  await call("apply", "cat/other");
  s = await call("removeRepo", "cat");
  assert(s.active === "cat/other" && !("ask" in s) && !shown().includes(".other{}"));
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- source kinds, switches and updates ----------
async function sourceKinds() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-themes-src-"));
  const yaml = (name, bg) => `name: "${name}"\nvariant: "dark"\npalette:\n  base00: "${bg}"\n  base05: "#dddddd"\n  base0D: "#3366ff"\n`;
  const palette = JSON.stringify(require("./fixtures/themes/alpenglow.noctalia.json"));
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const top = (files) => zip(files.map(([n, c]) => ["repo-abc/" + n, Buffer.from(c)])); // as GitHub zips them
  const claude = zip([["themes/gta-vi/theme.json", JSON.stringify(read("gta-vi"))]]);
  const tinted = zip([["themes/nord/theme.json", '{"title":"Nord","dark":{"surface":"#000000","text":"#ffffff","accent":"#3366ff"}}']]);
  const C = (n) => String(n).repeat(40);
  const noct = top([["Alpenglow/Alpenglow.json", palette], ["Bad/Bad.json", "{"], ["README.md", ""]]);

  const web = new Map(), asked = [];
  const put = (url, body, status = 200) => web.set(url, { body, status });
  const fetchFn = async (u) => {
    asked.push(u);
    const hit = web.get(u) || { body: "", status: 404 };
    return new Response(hit.body, { status: hit.status });
  };
  const INDEX = require("../extensions/themes/sources").INDEX_URL;
  const publish = (tintedVersion, noctCommit) => put(INDEX, JSON.stringify({ version: 1, sources: [
    { id: "claude", version: "c1", url: "https://x/claude.zip", sha256: sha(claude) },
    { id: "tinted", version: tintedVersion, url: "https://x/tinted.zip", sha256: sha(tinted) },
    { id: "noctalia", kind: "noctalia", repo: "noctalia-dev/community-palettes", commit: noctCommit },
  ] }));
  publish("t1", C(1));
  put("https://x/claude.zip", claude);
  put("https://x/tinted.zip", tinted);
  for (const c of [C(1), C(2)]) put("https://codeload.github.com/noctalia-dev/community-palettes/zip/" + c, noct);
  const repo = (name, commit, files) => {
    put(`https://api.github.com/repos/${name}/commits/HEAD`, JSON.stringify({ sha: commit }));
    put(`https://codeload.github.com/${name}/zip/${commit}`, top(files));
  };

  const electron = {
    app: Object.assign(new EventEmitter(), { getPath: () => dir }),
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: false }) },
    webContents: { getAllWebContents: () => [] },
    BrowserWindow: { fromWebContents: () => null },
  };
  const channels = {};
  const boot2 = () => main.start({ handle: (n, f) => (channels[n] = (...a) => f({}, ...a)), log() {}, dataDir: () => path.join(dir, "data") }, electron, fetchFn);
  const call = (n, ...a) => channels[n](...a);
  const ids = (s) => s.themes.map((t) => t.id);
  const src = (s, id) => s.sources.find((x) => x.id === id);
  const on = (folder) => fs.existsSync(path.join(dir, "data", folder));
  boot2();

  // an off source lists nothing and is not downloaded
  let s = await call("sync");
  assert.deepStrictEqual(ids(s), ["claude/gta-vi"]);
  assert(!on("tinted") && !on("noctalia") && !asked.includes("https://x/tinted.zip"));
  // turning on downloads
  s = await call("source", "tinted", true);
  s = await call("source", "noctalia", true);
  assert.deepStrictEqual(ids(s), ["claude/gta-vi", "noctalia/alpenglow", "tinted/nord"]);
  assert.strictEqual(src(s, "noctalia").installed, C(1));
  assert.strictEqual(src(s, "tinted").on, true);
  const nord = s.themes.find((t) => t.id === "tinted/nord"); // listed from its few colors, one palette for both modes
  // what it gives is shown as written; what it leaves out is what painting it will use, not a grey placeholder
  assert.deepStrictEqual(nord.light.slice(0, 3), ["#000000", "#ffffff", "#3366ff"]);
  assert(nord.light.length === 7 && nord.light.every((c) => /^#[0-9a-f]{6}$/.test(c) && c !== "#3a3a46"), String(nord.light));
  assert.deepStrictEqual(nord.dark, nord.light);
  await assert.rejects(async () => call("source", "nope", true), /unknown source/);
  // turning off keeps the active theme applied, and favorites
  await call("apply", "tinted/nord");
  await call("favorite", "tinted/nord", true);
  s = await call("source", "tinted", false);
  assert.deepStrictEqual([s.active, s.missing, s.favorites], ["tinted/nord", "", ["tinted/nord"]]);
  assert.deepStrictEqual(ids(s), ["claude/gta-vi", "noctalia/alpenglow"]);
  s = await call("source", "tinted", true);
  assert(ids(s).includes("tinted/nord"));

  // a moved version or commit offers an update and downloads nothing until asked
  publish("t2", C(2));
  asked.length = 0;
  s = await call("sync");
  assert.deepStrictEqual([src(s, "tinted").update, src(s, "noctalia").update, src(s, "claude").update], [true, true, false]);
  assert.strictEqual(src(s, "tinted").installed, "t1");
  assert.deepStrictEqual(asked, [INDEX]);
  s = await call("update", "noctalia");
  assert.deepStrictEqual([src(s, "noctalia").installed, src(s, "noctalia").update], [C(2), false]);
  s = await call("update", "tinted");
  assert.strictEqual(src(s, "tinted").installed, "t2");

  // ---------- repos ----------
  // base16 and base24, .yaml and .yml; a bad scheme is skipped
  repo("a/schemes", C(3), [["base16/one.yaml", yaml("One", "#000000")], ["base24/two.yml", yaml("Two", "#111111")], ["base16/bad.yaml", "name: x\n"]]);
  s = await call("addRepo", "https://github.com/a/schemes");
  assert.deepStrictEqual(src(s, "schemes"), { id: "schemes", title: "a/schemes", on: true, installed: C(3), update: false, removable: true, url: "https://github.com/a/schemes", error: null });
  assert(ids(s).includes("schemes/one") && ids(s).includes("schemes/two") && !ids(s).includes("schemes/bad"));
  // Noctalia folders; the same repo name gets a suffix
  repo("b/schemes", C(4), [["Alpenglow/Alpenglow.json", palette]]);
  s = await call("addRepo", "https://github.com/b/schemes.git/");
  assert(ids(s).includes("schemes-2/alpenglow") && ids(s).includes("schemes/one"));
  // our index.json: hash-pinned bundles, no API call
  const bundle = zip([["themes/mine/theme.json", "{}"]]);
  const rawIndex = (b) => put("https://raw.githubusercontent.com/c/cat/HEAD/index.json", JSON.stringify({ version: 1, sources: [{ id: "x", version: "1", url: "https://x/" + sha(b), sha256: sha(b) }] }));
  rawIndex(bundle);
  put("https://x/" + sha(bundle), bundle);
  asked.length = 0;
  s = await call("addRepo", "https://github.com/c/cat");
  assert(ids(s).includes("cat/mine") && !asked.some((u) => u.includes("api.github.com")));

  // refusals say why and add nothing
  const before = (await call("state")).sources.length;
  for (const bad of ["https://gitlab.com/a/b", "http://github.com/a/b", "https://github.com/a", "https://github.com/a/..", "https://github.com/a/b/tree/x", "", 5])
    await assert.rejects(async () => call("addRepo", bad), /GitHub repo link/);
  await assert.rejects(async () => call("addRepo", "https://github.com/no/repo"), /private/);
  repo("d/code", C(5), [["README.md", "hi"], ["index.json", '{"name":"not ours"}']]);
  await assert.rejects(async () => call("addRepo", "https://github.com/d/code"), /no theme index, base16 schemes or Noctalia palettes/);
  repo("d/broken", C(5), [["base16/bad.yaml", "name: x\n"]]);
  await assert.rejects(async () => call("addRepo", "https://github.com/d/broken"), /no usable themes/);
  await assert.rejects(async () => call("addRepo", "https://github.com/A/Schemes"), /already added/);
  put("https://api.github.com/repos/d/limit/commits/HEAD", "", 403);
  await assert.rejects(async () => call("addRepo", "https://github.com/d/limit"), /limiting/);
  assert.strictEqual((await call("state")).sources.length, before);
  assert(!on("code") && !on("broken"));

  // repo updates: a new commit, or a new hash in its index
  repo("a/schemes", C(6), [["base16/three.yaml", yaml("Three", "#000000")]]);
  const bundle2 = zip([["themes/newer/theme.json", "{}"]]);
  rawIndex(bundle2);
  put("https://x/" + sha(bundle2), bundle2);
  asked.length = 0;
  s = await call("sync");
  assert.deepStrictEqual([src(s, "schemes").update, src(s, "cat").update, src(s, "schemes-2").update], [true, true, false]);
  assert(!asked.some((u) => u.includes("codeload") || u.startsWith("https://x/")));
  s = await call("update", "schemes");
  s = await call("update", "cat");
  assert(ids(s).includes("schemes/three") && !ids(s).includes("schemes/one") && ids(s).includes("cat/newer"));
  // rate limited: silent, what is installed keeps working
  put("https://api.github.com/repos/a/schemes/commits/HEAD", "", 429);
  put("https://api.github.com/repos/b/schemes/commits/HEAD", "", 403);
  put(INDEX, "", 403);
  s = await call("sync");
  assert(s.sources.every((x) => x.error === null && !x.update));
  assert(ids(s).includes("schemes/three") && ids(s).includes("tinted/nord"));

  // removing the repo of the active theme keeps it applied, over a restart too
  await call("apply", "schemes/three");
  await call("favorite", "schemes/three", true);
  s = await call("removeRepo", "schemes");
  assert.deepStrictEqual([s.active, s.missing], ["schemes/three", ""]);
  assert(!src(s, "schemes") && !ids(s).includes("schemes/three") && s.favorites.includes("schemes/three"));
  boot2();
  s = await call("state");
  assert.deepStrictEqual([s.active, s.missing], ["schemes/three", ""]);
  // another repo of that name does not take its folder; the same repo gets its id back
  repo("e/schemes", C(7), [["base16/four.yaml", yaml("Four", "#000000")]]);
  s = await call("addRepo", "https://github.com/e/schemes");
  assert(ids(s).includes("schemes-3/four"));
  repo("a/schemes", C(6), [["base16/three.yaml", yaml("Three", "#000000")]]);
  s = await call("addRepo", "https://github.com/a/schemes");
  assert(ids(s).includes("schemes/three"));
  // once nothing holds it, a removed repo's folder goes
  s = await call("removeRepo", "schemes");
  await call("apply", "claude/gta-vi");
  await call("apply", "");
  await call("apply", "claude/gta-vi");
  assert(!on("schemes"));
  s = await call("removeRepo", "cat");
  assert(!on("cat"));
  await assert.rejects(async () => call("removeRepo", "claude"), /cannot be removed/);

  // a hand-edited config cannot point a source outside the folder
  fs.writeFileSync(path.join(dir, "cdx-themes.json"), JSON.stringify({ on: 3, repos: [{ id: "../x", title: "x", url: "https://github.com/a/b" }, null] }));
  boot2();
  s = await call("state");
  assert.deepStrictEqual(s.sources.map((x) => x.id), ["claude", "tinted", "noctalia", "own", "added"]);
  assert.strictEqual(src(s, "claude").on, true);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- themes added by link and zip ----------
async function addedThemes() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-themes-add-"));
  const theme = (title, rule) => JSON.stringify({ title, dark: { "--bg-000": "0 0% 1%" }, customCss: rule });
  const web = new Map([["https://x/t.json", theme("Linked", ".v1{}")]]);
  const fetchFn = async (u) => (web.has(u) ? new Response(web.get(u)) : new Response("", { status: 404 }));
  const picked = path.join(dir, "z.zip");
  fs.writeFileSync(picked, zip([["theme.json", Buffer.from(theme("Zipped", ".z{}"))]]));
  let choice = { canceled: true, filePaths: [] };
  const opened = [], trashed = [];
  const electron = {
    app: Object.assign(new EventEmitter(), { getPath: () => dir }),
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: false }) },
    webContents: { getAllWebContents: () => [] },
    BrowserWindow: { fromWebContents: () => null },
    dialog: { showOpenDialog: async (o) => { assert.deepStrictEqual(o.filters[0].extensions, ["zip"]); return choice; } },
    shell: { openPath: async (p) => { opened.push(p); return ""; }, trashItem: async (f) => { trashed.push(path.basename(f)); fs.rmSync(f); } },
  };
  const channels = {};
  main.start({ handle: (n, f) => (channels[n] = (...a) => f({}, ...a)), log() {}, dataDir: () => path.join(dir, "data") }, electron, fetchFn);
  const call = (n, ...a) => channels[n](...a);
  const at = (s, id) => s.themes.find((t) => t.id === id);

  await call("state");
  for (const bad of ["http://x/t.json", "https://x/t.txt", "", 5]) await assert.rejects(async () => call("add", bad), /paste a GitHub repo/);
  await assert.rejects(async () => call("add", "https://github.com/no/repo"), /private/); // a repo link goes to the repos
  let s = await call("add", "https://x/t.json");
  assert.deepStrictEqual([at(s, "added/t").removable, at(s, "added/t").update], [true, false]);
  assert.strictEqual((await call("addZip")).themes.length, 1); // cancelled
  choice = { canceled: false, filePaths: [picked] };
  s = await call("addZip");
  assert(at(s, "added/z"));
  // custom CSS from either route asks first
  for (const id of ["added/t", "added/z"]) {
    s = await call("apply", id);
    assert.deepStrictEqual([s.ask && s.ask.id, s.active === id], [id, false]);
    s = await call("approveCss", id, true, s.ask.css);
    assert.strictEqual(s.active, id);
  }

  // a changed link offers an update and writes nothing until asked
  web.set("https://x/t.json", theme("Linked 2", ".v2{}"));
  web.set(require("../extensions/themes/sources").INDEX_URL, JSON.stringify({ version: 1, sources: [] }));
  await call("apply", "added/t");
  s = await call("sync");
  assert.deepStrictEqual([at(s, "added/t").title, at(s, "added/t").update, at(s, "added/z").update], ["Linked", true, false]);
  s = await call("update", "added/t");
  assert.deepStrictEqual([at(s, "added/t").title, at(s, "added/t").update, s.ask && s.ask.css], ["Linked 2", false, ".v2{}"]);
  web.delete("https://x/t.json");
  s = await call("sync"); // a failed check is silent
  assert.strictEqual(at(s, "added/t").update, false);
  await assert.rejects(async () => call("update", "added/t"), /404/);
  assert(at(await call("state"), "added/t"));
  await assert.rejects(async () => call("update", "added/nope"), /unknown theme/);

  // removing keeps the favorite and the answer; removing the active theme goes back to Claude default
  await call("favorite", "added/t", true);
  s = await call("removeTheme", "added/t");
  assert.deepStrictEqual([s.active, s.missing, s.favorites, at(s, "added/t")], ["", "", ["added/t"], undefined]);
  assert(JSON.parse(fs.readFileSync(path.join(dir, "cdx-themes.json"), "utf8")).cssApproved["added/t"]);
  await assert.rejects(async () => call("apply", "added/t"), /unknown theme/);

  s = await call("openFolder");
  assert.deepStrictEqual(opened, [path.join(dir, "themes.d")]);
  fs.writeFileSync(path.join(dir, "themes.d", "x.json"), theme("Own"));
  await new Promise((r) => setTimeout(r, 1000)); // the folder watch
  await call("apply", "own/x");
  s = await call("removeTheme", "own/x");
  assert.deepStrictEqual([trashed, s.active, s.missing, at(s, "own/x")], [["x.json"], "", "", undefined]);
  await assert.rejects(async () => call("removeTheme", "own/x"), /unknown theme/);
  await assert.rejects(async () => call("removeTheme", "claude/a"), /cannot be removed/);
  fs.rmSync(dir, { recursive: true, force: true });
}
