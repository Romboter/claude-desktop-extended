"use strict";
// engine.js and main.js against a fake electron.
const assert = require("node:assert"), fs = require("fs"), path = require("path"), os = require("os");
const { EventEmitter } = require("events");
const css = require("../extensions/themes/css");
const { createEngine } = require("../extensions/themes/engine");

const tick = () => new Promise((r) => setImmediate(r));
let nextId = 0;
class WC extends EventEmitter {
  constructor(url) { super(); this.url = url; this.inserted = []; this.removed = []; this.live = new Map(); this.js = []; }
  getURL() { return this.url; }
  getType() { return "window"; }
  isDestroyed() { return false; }
  insertCSS(c) { const k = "k" + ++nextId; this.inserted.push(c); this.live.set(k, c); return Promise.resolve(k); }
  removeInsertedCSS(k) { this.removed.push(k); this.live.delete(k); return Promise.resolve(); }
  executeJavaScript(s) { this.js.push(s); return Promise.resolve(); }
}
function fakeElectron(...windows) {
  const win = { bg: [], overlay: [], setBackgroundColor(c) { this.bg.push(c); }, setTitleBarOverlay(o) { this.overlay.push(o); }, isDestroyed: () => false };
  return {
    win, app: new EventEmitter(),
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: false }),
    systemPreferences: { reduced: false, getAnimationSettings() { return { prefersReducedMotion: this.reduced }; } },
    webContents: { getAllWebContents: () => windows },
    BrowserWindow: { fromWebContents: (wc) => (wc.url.includes("/main_window/") ? win : null) },
  };
}
const theme = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "themes", n + ".json"), "utf8"));

(async () => {
  // ---------- engine ----------
  const claude = new WC("https://claude.ai/new"), shell = new WC("claude-ui://bundle/main_window/index.html");
  const thirdParty = new WC("https://example.com/"), blank = new WC("about:blank"), dev = new WC("http://localhost:3000/");
  const electron = fakeElectron(claude, shell, thirdParty, blank, dev);
  let current = theme("gta-vi"), options = { animations: true };
  const engine = createEngine({ electron, build: css.build, getTheme: () => current, getOptions: () => options, log: () => {} });
  engine.attach();

  assert(engine.ours("https://claude.ai/x") && engine.ours("claude-ui://bundle/about_window/about.html") && engine.ours("app://localhost/y"));
  assert(!engine.ours("https://claude.ai.evil.com/") && !engine.ours("file:///tmp/a.html") && !engine.ours("claude-ui://other/") && !engine.ours("junk"));

  await engine.apply();
  assert.strictEqual(claude.inserted.length, 1);
  assert.strictEqual(shell.inserted.length, 1);
  assert.strictEqual(thirdParty.inserted.length + blank.inserted.length + dev.inserted.length, 0);
  assert.strictEqual(electron.win.bg.at(-1), "#fef0e9");
  assert.deepStrictEqual(electron.win.overlay.at(-1), { color: "#fef0e9", symbolColor: "#44195d" });
  electron.win.setTitleBarOverlay({ color: "#111111", symbolColor: "#222222", height: 30 }); // upstream's own push
  assert.deepStrictEqual(electron.win.overlay.at(-1), { color: "#fef0e9", symbolColor: "#44195d", height: 30 });

  await engine.apply();
  assert.strictEqual(claude.removed.length, 1);
  assert.strictEqual(claude.live.size, 1); // no stacking
  await Promise.all([engine.apply(), engine.apply()]);
  assert.strictEqual(claude.live.size, 1); // not even when applies overlap

  shell.emit("render-process-gone"); // the app does this to its shell page on Code -> Chat
  shell.live.clear(); // its sheets die with the process
  current = theme("catppuccin-mocha");
  const inserted = shell.inserted.length, painted = electron.win.overlay.length;
  await engine.apply();
  assert.strictEqual(shell.inserted.length, inserted);
  assert(electron.win.overlay.length > painted && electron.win.overlay.at(-1).color !== "#fef0e9");
  current = theme("gta-vi");
  shell.emit("dom-ready");
  await engine.apply();

  const later = new WC("claude-ui://bundle/quick_window/quick-window.html");
  electron.app.emit("web-contents-created", {}, later);
  later.emit("dom-ready");
  assert.strictEqual(later.inserted.length, 1); // window opened afterwards
  await tick();
  later.url = "https://example.com/";
  later.emit("dom-ready");
  await engine.apply();
  assert.strictEqual(later.inserted.length, 1); // navigated away: left alone

  // pop-out: an about:blank window opened by the claude.ai view
  const popout = new WC("about:blank"), popwin = { setBackgroundColor() {}, webContents: popout, isDestroyed: () => false };
  const from = electron.BrowserWindow.fromWebContents;
  electron.BrowserWindow.fromWebContents = (wc) => (wc === popout ? popwin : from(wc));
  electron.app.emit("web-contents-created", {}, popout);
  claude.emit("did-create-window", popwin); // wc.opener is null in the app, so the opener is what tells
  popout.emit("dom-ready");
  assert.strictEqual(popout.inserted.length, 1);

  const stray = new WC("about:blank");
  electron.app.emit("web-contents-created", {}, stray);
  thirdParty.emit("did-create-window", { webContents: stray });
  stray.emit("dom-ready");
  assert.strictEqual(stray.inserted.length, 0);

  // the app kills the title bar renderer on some tab switches: leave the dead one alone
  const dead = new WC("claude-ui://bundle/main_window/index.html");
  electron.app.emit("web-contents-created", {}, dead);
  dead.emit("dom-ready");
  dead.emit("render-process-gone", {}, { reason: "killed" });
  const before = dead.inserted.length;
  await engine.apply();
  assert.strictEqual(dead.inserted.length, before);

  const lightSheet = claude.inserted.at(-1);
  electron.nativeTheme.shouldUseDarkColors = true;
  electron.nativeTheme.emit("updated");
  await tick();
  assert(claude.inserted.at(-1) !== lightSheet);
  assert.strictEqual(electron.win.bg.at(-1), "#1f0330");

  current = null;
  await engine.apply();
  assert.strictEqual(claude.live.size + shell.live.size + popout.live.size, 0); // Claude default leaves no trace
  assert.strictEqual(electron.win.bg.at(-1), "#151515");
  assert.deepStrictEqual(electron.win.overlay.at(-1), { color: "#111111", symbolColor: "#222222", height: 30 }); // upstream's again

  // ---------- spinner and backdrop ----------
  const page = new WC("https://claude.ai/"), other = new WC("https://example.com/");
  const e2 = fakeElectron(page, other);
  let t2 = null, opts = { animations: true };
  const eng = createEngine({ electron: e2, build: css.build, getTheme: () => t2, getOptions: () => opts, log: (m) => assert.fail(m) });
  eng.attach();
  await eng.apply();
  assert.strictEqual(page.js.length, 0); // never themed: no script at all

  t2 = theme("gta-vi");
  await eng.apply();
  const on = page.js.at(-1);
  assert(on.includes("__cdbSpinnerApply") && on.includes("__cdbBackdropApply"));
  assert.match(on, /__CDB_SPINNER_SPEC=\{/);
  assert.match(on, /__CDB_BACKDROP_SPEC=\{"id":"gta-vi"/);
  assert.match(on, /__CDB_IS_DARK=false;/);
  assert.strictEqual(other.js.length, 0);
  new Function("window", "document", on); // the payload parses

  opts = { animations: true, backdrop: "off" };
  await eng.apply();
  assert.match(page.js.at(-1), /__CDB_BACKDROP_SPEC=null;/);

  opts = { animations: false };
  await eng.apply();
  assert(!/__CDB_SPINNER_SPEC=[^\n]*"animation"/.test(page.js.at(-1)));

  page.emit("dom-ready"); // reload: the new document gets it again
  assert.match(page.js.at(-1), /__CDB_SPINNER_SPEC=\{/);

  t2 = null;
  await eng.apply();
  assert.match(page.js.at(-1), /__CDB_SPINNER_SPEC=null;\nvar __CDB_BACKDROP_SPEC=null;/);
  const n = page.js.length;
  page.emit("dom-ready"); // a fresh document on Claude default: nothing to undo
  await eng.apply();
  assert.strictEqual(page.js.length, n);

  console.log("themes engine ok");
})().catch((e) => { console.error(e); process.exit(1); });
