"use strict";
// cdx loader: the only code injected into upstream. Runs first in index.pre.js.
// Hooks: window options, source patches (main + worker files), app:// asset patches, preload scripts,
// page injection, a per-extension IPC bridge. Extensions are folders under ../extensions with a
// manifest.json; which ones run is listed in <userData>/cdx.json.
const fs = require("fs");
const path = require("path");
const os = require("os");
const electron = require("electron");
const profile = require("./profile"); // first: may repoint userData before anything reads it
const source = require("./source");
const installer = require("./install");
const guard = require("./guard");
const bridge = require("./bridge");
const health = require("./health").create();

const rfs = fs.readFileSync; // the original; the source hook replaces fs.readFileSync
const buildDir = path.join(process.resourcesPath, "app.asar", ".vite", "build"); // the app's code; the loader sits beside the archive
const extRoot = path.join(__dirname, "..", "extensions");
const cdx = (globalThis.__cdx = { status: {}, windowHooks: [], pages: [], preloads: [], channels: new Map(), table: null, assets: [], replaced: new Set(), removed: new Set(), running: null }); // replaced: installs over a running extension; running: what this process started with

function logFile() {
  try { return path.join(electron.app.getPath("userData"), "cdx.log"); } catch { return path.join(os.tmpdir(), "cdx.log"); }
}
function log(...a) {
  const line = new Date().toISOString() + " " + a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n";
  try { fs.appendFileSync(logFile(), line); } catch {}
}
cdx.log = log;
profile.sink = (m) => log("[profile]", m);
setImmediate(() => { for (const n of profile.notes.splice(0)) log("[profile]", n); });
log("started, userData", electron.app.getPath("userData"));
if (process.platform === "win32") {
  try { require("./update").install(electron, (...a) => log("[update]", ...a)); }
  catch (e) { log("[update] not installed:", String((e && e.stack) || e)); }
}

// Crash guard: see guard.js. The counter is cleared when the first page finishes loading.
function startGuard(cfg) {
  const f = path.join(electron.app.getPath("userData"), "cdx-boot.json");
  let st = {};
  try { st = JSON.parse(rfs(f, "utf8")); } catch {}
  const core = new Set(discover().filter((e) => e.m.core).map((e) => e.name));
  const g = guard.begin(st, cfg, core, Date.now());
  if (g.disabled) { writeCfg(); log("crash guard: " + st.attempts + " starts in a row never finished loading; disabled " + g.disabled); }
  try { fs.writeFileSync(f, JSON.stringify({ attempts: g.attempts })); } catch {}
  let cleared = false;
  const ok = () => { if (!cleared) { cleared = true; try { fs.writeFileSync(f, JSON.stringify({ attempts: 0 })); } catch {} } };
  electron.app.on("web-contents-created", (_e, wc) => wc.once("did-finish-load", ok));
  setTimeout(ok, 30000).unref(); // alive for 30 s counts as started, even if no page loads
}

// ---------- settings and patch validation (lazy: userData is final only after upstream's own startup) ----------
function settings() {
  const f = path.join(electron.app.getPath("userData"), "cdx.json");
  try { return JSON.parse(rfs(f, "utf8")); } catch {}
  const s = { enabled: [] };
  try { fs.writeFileSync(f, JSON.stringify(s, null, 2)); } catch {}
  return s;
}
// Extensions live in two places: bundled ones inside the asar, and the user's own in <userData>/cdx-extensions.
// A user folder must not shadow a bundled name. User extensions that can run code need the user's approval.
const userRoot = () => path.join(electron.app.getPath("userData"), "cdx-extensions");
const CATALOG_URL = "https://raw.githubusercontent.com/Romboter/claude-desktop-extended-extensions/main/index.json"; // private until launch: raw URLs need a token until the repo is public
const stagingRoot = () => path.join(electron.app.getPath("userData"), "cdx-staging");
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const RESERVED = new Set(["enabled", "enabledAt", "trusted", "guard", "catalogUrl", "favorites", "trustUserFolder", "noticed"]); // keys of cdx.json
const RISKY = ["page", "main", "patches", "preload", "assets"]; // each of these runs code in the app
function discover() {
  const out = [], seen = new Set();
  for (const [root, origin] of [[extRoot, "bundled"], [userRoot(), "user"]]) {
    let names = [];
    try { names = fs.readdirSync(root).sort(); } catch {}
    for (const name of names) {
      if (!NAME_RE.test(name) || RESERVED.has(name)) continue;
      if (seen.has(name)) { if (origin === "user") log("user extension", name, "ignored: a bundled one has that name"); continue; }
      const dir = path.join(root, name);
      try {
        const m = JSON.parse(rfs(path.join(dir, "manifest.json"), "utf8"));
        if (origin === "user") delete m.core; // only bundled extensions may be always-on
        out.push({ name, dir, origin, m }); seen.add(name);
      } catch {}
    }
  }
  return out;
}
// Approval is per capability, not per version: a record holds the risky kinds and patch targets the user
// accepted, and a later version stays trusted while it asks for nothing beyond them. A string record is the
// old "approved version" form. cfg.trustUserFolder trusts every user extension (for hand-copied dev folders).
const capsOf = (m) => ({ kinds: RISKY.filter((k) => m[k]), targets: [...new Set((Array.isArray(m.patches) ? m.patches : []).map((p) => String(p && p.target)))] });
const recordTrust = (cfg, e) => { cfg.trusted = Object.assign({}, cfg.trusted, { [e.name]: Object.assign({ version: e.m.version }, capsOf(e.m)) }); };
function isTrusted(e, cfg) {
  if (cfg.trustUserFolder === true) return true;
  const rec = cfg.trusted && cfg.trusted[e.name];
  if (typeof rec === "string") return rec === e.m.version;
  if (!rec || !Array.isArray(rec.kinds)) return false;
  const c = capsOf(e.m);
  return c.kinds.every((k) => rec.kinds.includes(k)) && c.targets.every((t) => (rec.targets || []).includes(t));
}
const needsApproval = (e, cfg) => e.origin === "user" && RISKY.some((k) => e.m[k]) && !isTrusted(e, cfg);
const API = 1; // the extension API this loader offers; a manifest "api" above it is refused. Raise it when adding to the API.
// manifest or catalog entry "platforms": ["linux"]: the process.platform values it works on; none listed = all
const runsHere = (m) => !Array.isArray(m.platforms) || m.platforms.includes(process.platform);
function incompatible(e) { // "api" is the loader API it needs; "upstream": ["19.39.*"] lists the app versions it was tested on
  if (!runsHere(e.m)) return "does not run on this operating system";
  const need = e.m.api === undefined ? 1 : e.m.api;
  if (!(Number.isInteger(need) && need <= API)) return "needs a newer Claude Extended (extension API " + need + ", this one has " + API + ")";
  if (!Array.isArray(e.m.upstream)) return null;
  const v = electron.app.getVersion();
  const ok = e.m.upstream.some((g) => new RegExp("^" + String(g).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$").test(v));
  return ok ? null : "tested on " + e.m.upstream.join(", ") + ", running " + v;
}
function enabledEntries(cfg) { // the entries that should load; the others get a status
  const enabled = new Set(cfg.enabled || []), out = [];
  for (const e of discover()) {
    if (!enabled.has(e.name)) { cdx.status[e.name] = { state: "disabled" }; continue; }
    if (needsApproval(e, cfg)) { cdx.status[e.name] = { state: "blocked", error: "needs your approval: it can run code in the app" }; continue; }
    const why = incompatible(e);
    if (why) { cdx.status[e.name] = { state: "incompatible", error: why }; continue; }
    out.push(e);
  }
  return out;
}
function globFiles(root, target) { // "dir/pre-*.js" -> ["dir/pre-1.js", ...] relative to root
  if (!target.includes("*")) return [target];
  const dir = path.dirname(target);
  const rx = new RegExp("^" + path.basename(target).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
  try { return fs.readdirSync(path.join(root, dir)).filter((f) => rx.test(f)).map((f) => (dir === "." ? f : dir + "/" + f)); } catch { return []; }
}
function walk(root, dir = "") { // every file under root, "/"-joined
  let out = [];
  let ents = [];
  try { ents = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch {}
  for (const e of ents) out = e.isDirectory() ? out.concat(walk(root, dir ? dir + "/" + e.name : e.name)) : out.concat(dir ? dir + "/" + e.name : e.name);
  return out;
}

// ponytail: validation reads every file a glob matches (1200 chunks, ~85 ms); results are cached in
// <userData>/cdx-cache.json keyed by both asars' size+mtime. Upgrade: ship the scan result in the build.
function init() {
  if (cdx.table) return cdx.table;
  cdx.table = {};
  const t0 = Date.now();
  const cfg = (cdx.cfg = settings());
  { // core extensions are always on: add any missing one to the enabled list
    const need = discover().filter((e) => e.m.core && !(cfg.enabled || []).includes(e.name)).map((e) => e.name);
    if (need.length) { cfg.enabled = (cfg.enabled || []).concat(need); writeCfg(); }
  }
  startGuard(cfg);
  cdx.running = { enabled: new Set(cfg.enabled || []), opts: Object.fromEntries(Object.entries(cfg).filter(([k]) => k !== "enabled" && k !== "trusted" && k !== "trustUserFolder").map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])) };
  const cacheFile = path.join(electron.app.getPath("userData"), "cdx-cache.json");
  const ofs = require("original-fs");
  let key = "";
  try {
    for (const a of ["app.asar", "ion-dist.asar"]) { const st = ofs.statSync(path.join(process.resourcesPath, a)); key += st.size + ":" + st.mtimeMs + ";"; }
  } catch {}
  let cache = {};
  try { cache = JSON.parse(rfs(cacheFile, "utf8")); } catch {}
  if (cache.key !== key) cache = { key, results: {} };
  let dirty = false;
  const ionRoot = path.join(process.resourcesPath, "ion-dist.asar");
  const treeCache = {}; // scheme -> every file under its root
  const rootOf = { app: ionRoot, "claude-ui": path.join(buildDir, "..", "renderer") }; // renderer pages load as claude-ui://bundle/<page>
  const scan = (id, sig, find, files, root) => {
    let res = cache.results[id];
    if (!res || res.sig !== sig) {
      const found = {};
      for (const f of files()) { let c = 0; try { c = source.count(find, rfs(path.join(root, f), "utf8")); } catch {} if (c) found[f] = c; }
      res = cache.results[id] = { sig, files: found }; dirty = true;
    }
    return res.files;
  };
  const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);

  for (const { name, m } of enabledEntries(cfg)) {
    const add = [], rules = [];
    try {
      (m.patches || []).forEach((p, i) => {
        const want = p.count == null ? 1 : p.count;
        const files = scan(name + "#" + i, p.target + "|" + p.find + "|" + want, p.find, () => globFiles(buildDir, p.target), buildDir);
        if (total(files) !== want) throw new Error("patch " + i + " (" + p.target + "): found " + total(files) + " matches, expected " + want);
        for (const [f, c] of Object.entries(files)) add.push([f, { ext: name, find: p.find, replace: p.replace, count: c }]);
      });
      (m.assets || []).forEach((a, i) => {
        const want = a.count == null ? 1 : a.count;
        const scheme = a.scheme == null ? "app" : a.scheme;
        if (!rootOf[scheme]) throw new Error("asset " + i + ": unknown scheme " + scheme);
        const tree = (treeCache[scheme] = treeCache[scheme] || walk(rootOf[scheme]));
        const mrx = new RegExp(a.match);
        const files = scan(name + "@" + i, scheme + "|" + a.match + "|" + a.find + "|" + want, a.find, () => tree.filter((f) => mrx.test("/" + f)), rootOf[scheme]);
        if (total(files) !== want) throw new Error("asset " + i + " (" + a.match + "): found " + total(files) + " matches, expected " + want);
        rules.push({ ext: name, scheme, match: a.match, find: a.find, replace: a.replace, count: want });
      });
    } catch (e) {
      cdx.status[name] = { state: "failed", error: String(e.message || e) };
      log("extension", name, "disabled:", cdx.status[name].error);
      continue;
    }
    for (const [f, q] of add) (cdx.table[f] = cdx.table[f] || []).push(q);
    cdx.assets.push(...rules);
  }
  log("source init", Date.now() - t0, "ms, cache", dirty ? "miss" : "hit");
  if (dirty) { try { fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch {} }
  return cdx.table;
}

source.install(fs, path, buildDir, () => init(), log);
log("source hook installed");

// ---------- hooks that hand upstream a modified require("electron") ----------
try {
  const Module = require("module");
  class CdxBrowserWindow extends electron.BrowserWindow {
    constructor(opts, ...rest) {
      for (const h of cdx.windowHooks) { try { opts = h(opts) || opts; } catch (e) { log("window hook failed:", String(e)); } }
      super(opts, ...rest);
    }
  }
  // Electron's getAllWindows, fromId and getFocusedWindow skip windows whose constructor has any other name
  Object.defineProperty(CdxBrowserWindow, "name", { value: "BrowserWindow" });
  // workers: fork through a shim that installs the source hook in the child before requiring the worker
  const shimFor = (modulePath) => {
    try {
      const table = init();
      if (typeof modulePath !== "string" || !Object.keys(table).some((k) => k.includes("/"))) return modulePath;
      const rel = path.relative(buildDir, modulePath).split(path.sep).join("/");
      if (rel.startsWith("..") || path.isAbsolute(rel)) return modulePath;
      const dir = path.join(electron.app.getPath("userData"), "cdx-shims");
      fs.mkdirSync(dir, { recursive: true });
      const shim = path.join(dir, rel.replace(/[^\w.-]/g, "_"));
      fs.writeFileSync(shim, '"use strict";\n' +
        "const fs=require(\"fs\"),path=require(\"path\");\n" +
        "const table=" + JSON.stringify(table) + ";\n" +
        "const log=(m)=>{try{fs.appendFileSync(" + JSON.stringify(logFile()) + ",new Date().toISOString()+\" [worker \"+process.pid+\"] \"+m+\"\\n\")}catch{}};\n" +
        "require(" + JSON.stringify(path.join(__dirname, "source.js")) + ").install(fs,path," + JSON.stringify(buildDir) + ",()=>table,log);\n" +
        "require(" + JSON.stringify(modulePath) + ");\n");
      log("worker shim for", rel);
      return shim;
    } catch (e) { log("worker shim failed:", String(e)); return modulePath; }
  };
  // Patch the real object (not a Proxy): upstream's own index.pre.js wraps utilityProcess.fork by assignment,
  // and a get-trap proxy made that wrapper and ours call each other forever.
  const realFork = electron.utilityProcess.fork;
  electron.utilityProcess.fork = function (m, ...r) { return realFork.call(this, shimFor(m), ...r); };
  const protocol = new Proxy(electron.protocol, {
    get: (t, k) => {
      if (k !== "handle") return typeof t[k] === "function" ? t[k].bind(t) : t[k];
      return (scheme, handler, ...r) => {
        if (scheme !== "app" && scheme !== "claude-ui") return t.handle(scheme, handler, ...r);
        return t.handle(scheme, source.wrapHandler(handler, () => (init(), cdx.assets), log, scheme), ...r);
      };
    },
  });
  const override = { BrowserWindow: CdxBrowserWindow, protocol };
  const patched = {};
  for (const k of Object.getOwnPropertyNames(electron)) {
    Object.defineProperty(patched, k, { enumerable: true, get: () => (k in override ? override[k] : electron[k]) });
  }
  const load = Module._load;
  Module._load = function (request, ...rest) {
    const m = load.call(this, request, ...rest);
    return request === "electron" && m === electron ? patched : m;
  };
  log("electron hooks installed");
} catch (e) {
  log("electron hooks NOT installed:", String(e));
}

// ---------- page injection ----------
// The claude sites over https and the app's own pages; never a local web server (same rule as preload.js).
const PAGE_HOSTS = new Set(["https://claude.ai", "https://claude.com", "app://localhost"]);
const hostOf = (u) => { try { const x = new URL(u); return PAGE_HOSTS.has(x.protocol + "//" + x.hostname) && !x.pathname.startsWith("/setup-desktop-3p") ? x : null; } catch { return null; } };
const cssKeys = new WeakMap(); // webContents -> Map(extension -> insertCSS key of the live document)
const pageJs = (p, opts) => "var __CDX_OPTS=" + JSON.stringify(opts || p.opts) + ";\n" + p.src;
function dropCss(wc, name) {
  const m = cssKeys.get(wc), k = m && m.get(name);
  if (k) { m.delete(name); wc.removeInsertedCSS(k).catch(() => {}); }
}
function injectPage(wc, p) {
  const u = hostOf(wc.getURL());
  if (!u || wc.isDestroyed()) return;
  dropCss(wc, p.name);
  if (p.css) {
    wc.insertCSS(p.css).then((k) => { let m = cssKeys.get(wc); if (!m) cssKeys.set(wc, (m = new Map())); m.set(p.name, k); }, (e) => log(p.name, "css failed:", String(e)));
  }
  if (p.src) {
    const source = wc.id + ":script";
    wc.executeJavaScript(pageJs(p))
      .then(() => { health.set(p.name, source, "ok"); return p.probe ? wc.executeJavaScript(p.probe) : "ok"; },
        (e) => { health.set(p.name, source, "broken", "page script failed: " + String((e && e.message) || e)); throw e; })
      .then((r) => log(p.name, "page ran:", r, u.hostname), (e) => log(p.name, "page failed:", String(e)));
  }
}
function removePage(wc, p) { // live disable: drop the css and run the page script once more with enabled:false
  dropCss(wc, p.name);
  if (p.src && !wc.isDestroyed()) wc.executeJavaScript(pageJs(p, Object.assign({}, p.opts, { enabled: false }))).catch(() => {});
}
function eachPage(fn) {
  for (const wc of electron.webContents.getAllWebContents()) { try { if (hostOf(wc.getURL())) fn(wc); } catch {} }
}
electron.app.on("web-contents-created", (_e, wc) => {
  const id = wc.id;
  wc.on("dom-ready", () => { health.drop(id + ":"); for (const p of cdx.pages) injectPage(wc, p); });
  wc.once("destroyed", () => health.drop(id + ":"));
});

// ---------- IPC bridge: window.cdx.invoke(ext, channel, ...args), only to channels an extension registered ----------
// Handlers get (ctx, ...args), ctx = { url, sender (the calling WebContents), frame, frameId }.
electron.ipcMain.handle("cdx:invoke", (e, ext, channel, ...args) => bridge.invoke(cdx.channels, hostOf, e, ext, channel, args));
// window.cdx.setOption(name, key, value): a page saves one of its extension's declared settings.
electron.ipcMain.handle("cdx:setOption", (e, name, key, value) => {
  if (!hostOf(e.senderFrame && e.senderFrame.url)) throw new Error("cdx: sender not allowed");
  cdx.api.pageSetOption(name, key, value);
});

// window.cdx.health(name, state, reason): a page says its extension works ("ok"), partly works ("degraded")
// or does not ("broken").
electron.ipcMain.handle("cdx:health", (e, name, state, reason) => {
  if (!hostOf(e.senderFrame && e.senderFrame.url)) throw new Error("cdx: sender not allowed");
  if (!((cdx.cfg && cdx.cfg.enabled) || []).includes(String(name))) throw new Error("cdx: " + name + " is not enabled");
  health.set(String(name), e.sender.id + ":page", String(state), reason);
});

// ---------- preload scripts: sessions get the bridge plus each extension's preload.js ----------
function registerPreloads(ses) {
  for (const p of cdx.preloads) {
    try { ses.registerPreloadScript({ type: "frame", filePath: p.file }); } catch (e) { log("preload failed:", p.name, String(e)); }
  }
}
electron.app.on("session-created", (ses) => { if (cdx.ready) registerPreloads(ses); });

// ---------- extensions ----------
function copyOut(name, src) { // preload files must be real files, so copy out of the asar
  const dir = path.join(electron.app.getPath("userData"), "cdx-preloads");
  fs.mkdirSync(dir, { recursive: true });
  const dst = path.join(dir, name + "-" + path.basename(src));
  fs.writeFileSync(dst, rfs(src));
  return dst;
}
const dataDirOf = (name) => path.join(electron.app.getPath("userData"), "cdx-data", name);
const defaultsOf = (m) => Object.fromEntries((m.settings || []).filter((x) => "default" in x).map((x) => [x.key, x.default]));
const optsOf = (name, m, cfg) => Object.assign({}, defaultsOf(m), m.options, cfg[name], { enabled: true });
function load({ name, dir, m }, cfg) {
  const why = incompatible({ m });
  if (why) { cdx.status[name] = { state: "incompatible", error: why }; return; }
  const st = (cdx.status[name] = { state: "loading" });
  try {
    const opts = optsOf(name, m, cfg);
    const read = (f) => (f ? rfs(path.join(dir, f), "utf8") : undefined);
    if (m.liveOptions) (cdx.liveOptions ||= new Map()).set(name, opts);
    const api = {
      name,
      options: opts,
      log: (...a) => log("[" + name + "]", ...a),
      windowOptions: (fn) => cdx.windowHooks.push(fn),
      handle: (channel, fn) => cdx.channels.set(name + "/" + channel, fn),
      health: (state, reason) => health.set(name, "main", state, reason),
      dataDir: () => { const d = dataDirOf(name); fs.mkdirSync(d, { recursive: true }); return d; }, // removed on uninstall
    };
    if (m.page || m.css) cdx.pages.push({ name, src: read(m.page), css: read(m.css), probe: m.probe, opts });
    if (m.preload) cdx.preloads.push({ name, file: copyOut(name, path.join(dir, m.preload)) });
    if (m.main) require(path.join(dir, m.main)).start(api);
    st.state = "ok";
  } catch (e) {
    st.state = "failed"; st.error = String(e);
    log("extension", name, "failed:", String(e.stack || e).slice(0, 700));
  }
}

// "liveOptions": true: main reads api.options on every use, so a changed setting is written into that object.
function applyLive(name, m) {
  const live = m.liveOptions && cdx.liveOptions && cdx.liveOptions.get(name);
  if (live) Object.assign(live, optsOf(name, m, cdx.cfg));
  return !!live;
}

// ---------- settings: enable switches and per-extension options, stored in <userData>/cdx.json ----------
// An extension applies LIVE only when its manifest says "live": true and it is page/css only (its page script
// must handle __CDX_OPTS.enabled === false by tearing itself down). Anything else applies after a restart.
const isLive = (m) => m.live === true && !m.main && !m.patches && !m.preload && !m.assets;
function writeCfg() {
  const f = path.join(electron.app.getPath("userData"), "cdx.json");
  fs.writeFileSync(f + ".tmp", JSON.stringify(cdx.cfg, null, 2));
  fs.renameSync(f + ".tmp", f);
}
// manifest "repository": "https://github.com/o/r" or {url: "git+https://github.com/o/r.git"} -> a plain https page URL
const repoOf = (m) => {
  const u = String((m.repository && m.repository.url) || m.repository || "").replace(/^git\+/, "").replace(/\.git$/, "");
  return /^https:\/\//.test(u) ? u : null;
};
const tagsOf = (m) => (Array.isArray(m.tags) ? m.tags : []).filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim().slice(0, 24)).slice(0, 6);
// manifest "info": the "More info" link, https only
const infoOf = (m) => (/^https:\/\//.test(String(m.info || "")) ? String(m.info) : null);
const catalogInfos = {};
const catalogRepos = {}; // name -> source page, from the last catalog read
const titleOf = (m) => (typeof m.title === "string" && m.title.trim().slice(0, 60)) || undefined; // readable name; "name" stays the id
const detailsOf = (m) => (typeof m.details === "string" && m.details.trim().slice(0, 2000)) || undefined; // the fuller text behind "description"
const deprecatedOf = (m) => (typeof m.deprecated === "string" && m.deprecated.trim().slice(0, 2000)) || undefined; // why it is deprecated
const authorsOf = (m) => (Array.isArray(m.author) ? m.author : m.author ? [m.author] : []).map((a) => String(a).slice(0, 40)).slice(0, 8);
const entryOf = (name) => { const e = discover().find((x) => x.name === name); if (!e) throw new Error("unknown extension " + name); return e; };
cdx.api = {
  list() {
    const cfg = cdx.cfg, enabled = new Set(cfg.enabled || []);
    // pending = what is configured now differs from what this process started with (a change toggled back is not pending)
    const pendingOf = (name, m) => !isLive(m) && (cdx.replaced.has(name) || enabled.has(name) !== cdx.running.enabled.has(name)
      || (enabled.has(name) && !(m.liveOptions && cdx.liveOptions?.has(name)) && eff(m, cfg[name]) !== eff(m, cdx.running.opts[name])));
    const eff = (m, raw) => JSON.stringify(Object.assign({}, defaultsOf(m), m.options, raw)); // effective options
    const exts = discover();
    return {
      guard: cfg.guard || null,
      trustFolder: cfg.trustUserFolder === true,
      restartPending: cdx.removed.size > 0 || exts.some((e) => pendingOf(e.name, e.m)),
      extensions: exts.map((e) => {
        const { name, m } = e;
        const st = cdx.status[name] || { state: "disabled" };
        const h = enabled.has(name) ? health.worst(name) : null;
        return {
          name, title: titleOf(m), version: m.version, description: m.description, details: detailsOf(m), deprecated: deprecatedOf(m), core: !!m.core, origin: e.origin,
          authors: authorsOf(m), tags: tagsOf(m), favorite: (cfg.favorites || []).includes(name),
          repository: repoOf(m), info: infoOf(m), hasChangelog: fs.existsSync(path.join(e.dir, "CHANGELOG.md")),
          hasSaved: !!cfg[name] && Object.keys(cfg[name]).length > 0,
          hasData: (!!cfg[name] && Object.keys(cfg[name]).length > 0) || fs.existsSync(dataDirOf(name)),
          appVersion: electron.app.getVersion(),
          needsApproval: needsApproval(e, cfg), pending: pendingOf(name, m),
          enabled: enabled.has(name), state: h && h.crashed ? "failed" : st.state, error: st.error || (h ? h.reason : undefined),
          health: h ? h.state : null,
          apply: isLive(m) ? "live" : "restart",
          kinds: ["page", "main", "patches", "preload", "assets"].filter((k) => m[k]),
          settings: m.settings || [],
          values: Object.assign({}, defaultsOf(m), m.options, cfg[name]),
        };
      }),
    };
  },
  setEnabled(name, on, ack) {
    const e = entryOf(name), m = e.m;
    if (m.core && !on) throw new Error(name + " cannot be disabled here");
    if (on && needsApproval(e, cdx.cfg)) {
      if (ack !== true) throw new Error(name + " needs your approval first");
      recordTrust(cdx.cfg, e);
    }
    const wasBlocked = on && cdx.status[name] && cdx.status[name].state === "blocked";
    if (wasBlocked && !isLive(m)) { cdx.replaced.add(name); cdx.status[name] = { state: "disabled" }; } // approved now: loads after a restart
    const set = new Set(cdx.cfg.enabled || []);
    if (on) set.add(name); else set.delete(name);
    cdx.cfg.enabled = [...set];
    if (on) cdx.cfg.enabledAt = Object.assign({}, cdx.cfg.enabledAt, { [name]: Date.now() });
    writeCfg();
    if (!isLive(m)) return { restart: true };
    if (on) {
      if (!cdx.pages.some((p) => p.name === name)) load(e, cdx.cfg);
      const p = cdx.pages.find((x) => x.name === name);
      if (p) eachPage((wc) => injectPage(wc, p));
    } else {
      const i = cdx.pages.findIndex((p) => p.name === name);
      if (i >= 0) { const [p] = cdx.pages.splice(i, 1); eachPage((wc) => removePage(wc, p)); }
      cdx.status[name] = { state: "disabled" };
    }
    return { restart: false };
  },
  setOption(name, key, value) {
    const m = entryOf(name).m;
    cdx.cfg[name] = bridge.checked(m, cdx.cfg[name], name, key, value);
    writeCfg();
    if (!(cdx.cfg.enabled || []).includes(name)) return { restart: false };
    if (applyLive(name, m)) return { restart: false };
    if (!isLive(m)) return { restart: true };
    const p = cdx.pages.find((x) => x.name === name);
    if (p) { p.opts = optsOf(name, m, cdx.cfg); eachPage((wc) => injectPage(wc, p)); }
    return { restart: false };
  },
  // A page persisting its own value (cdx.setOption): same validation and atomic write, but it takes effect
  // for later page loads only (no re-injection, no restart flag: the page already holds the value).
  pageSetOption(name, key, value) {
    name = String(name); key = String(key);
    if (!(cdx.cfg.enabled || []).includes(name)) throw new Error("cdx: " + name + " is not enabled");
    const e = entryOf(name);
    cdx.cfg[name] = bridge.checked(e.m, cdx.cfg[name], name, key, value);
    writeCfg();
    cdx.running.opts[name] = Object.assign({}, cdx.running.opts[name], { [key]: value }); // not a pending change
    const p = cdx.pages.find((x) => x.name === name);
    if (p) p.opts[key] = value;
  },
  async preview(input, sha) {
    const root = stagingRoot(), meta = await installer.stage(input, root, (u) => fetch(u), sha);
    if (fs.existsSync(path.join(extRoot, meta.name))) { installer.discard(root, meta.id); throw new Error(meta.name + " is a bundled extension name"); }
    try { // updating: say what the new version adds over the installed one
      const old = JSON.parse(rfs(path.join(userRoot(), meta.name, "manifest.json"), "utf8"));
      meta.installed = old.version || "unknown";
      meta.newKinds = meta.kinds.filter((k) => !old[k]);
      meta.newRisky = meta.newKinds.filter((k) => RISKY.includes(k));
    } catch {}
    return meta;
  },
  async previewData(fileName, bytes) { // a zip dropped on the panel arrives as bytes; stage it from a temp file
    const buf = Buffer.from(bytes);
    if (buf.length > 20 * 1024 * 1024) throw new Error("zip is over 20 MB");
    fs.mkdirSync(stagingRoot(), { recursive: true });
    const tmp = path.join(stagingRoot(), "drop-" + require("crypto").randomBytes(6).toString("hex") + ".zip");
    fs.writeFileSync(tmp, buf);
    try { return await cdx.api.preview(tmp); } finally { fs.rmSync(tmp, { force: true }); }
  },
  install(id) {
    const r = installer.commit(stagingRoot(), String(id), userRoot());
    cdx.removed.delete(r.name);
    // Installing is the approval: the preview card listed what the extension contains before the user confirmed.
    try { const ne = entryOf(r.name); if (ne.origin === "user" && RISKY.some((k) => ne.m[k])) { recordTrust(cdx.cfg, ne); writeCfg(); } } catch {}
    if (r.replaced && (cdx.cfg.enabled || []).includes(r.name)) { cdx.replaced.add(r.name); cdx.cfg.enabledAt = Object.assign({}, cdx.cfg.enabledAt, { [r.name]: Date.now() }); writeCfg(); }
    return r;
  },
  setTrustFolder(on) { // trust every extension in the user folder; blocked ones load after a restart
    if (on) cdx.cfg.trustUserFolder = true; else delete cdx.cfg.trustUserFolder;
    writeCfg();
    return { restart: [...(cdx.cfg.enabled || [])].some((n) => cdx.status[n] && cdx.status[n].state === "blocked") };
  },
  setFavorite(name, on) {
    const set = new Set(cdx.cfg.favorites || []);
    if (!NAME_RE.test(String(name))) throw new Error("unknown extension " + name);
    if (on) set.add(String(name)); else set.delete(String(name));
    cdx.cfg.favorites = [...set];
    writeCfg();
  },
  // What is really broken, and the one to raise a notice about (once per extension version and app version).
  notice() {
    const seen = cdx.cfg.noticed || {};
    const broken = cdx.api.list().extensions
      .filter((e) => e.enabled && (e.health === "broken" || e.state === "failed" || e.state === "incompatible"))
      .map((e) => ({ name: e.name, title: e.title, core: e.core, reason: e.error || "it did not load", key: (e.version || "?") + "@" + e.appVersion }));
    return { broken, show: broken.find((b) => seen[b.name] !== b.key) || null };
  },
  noticeDone(name, key) {
    cdx.cfg.noticed = Object.assign({}, cdx.cfg.noticed, { [entryOf(String(name)).name]: String(key) });
    writeCfg();
  },
  dismissGuard() { delete cdx.cfg.guard; writeCfg(); },
  openLog() { return electron.shell.openPath(logFile()); },
  diagnostics() { // a block to paste into a bug report
    let tail = "";
    try { tail = rfs(logFile(), "utf8").trim().split("\n").slice(-40).join("\n"); } catch {}
    const exts = cdx.api.list().extensions.map((e) => "- " + e.name + " " + (e.version || "?") + " (" + e.origin + ") " + e.state + (e.enabled ? ", on" : ", off") + (e.error ? " | " + e.error : ""));
    return ["Claude " + electron.app.getVersion() + ", Electron " + process.versions.electron + ", " + process.platform + " " + os.release(),
      "Extensions:", ...exts, "Log (last lines):", tail].join("\n");
  },
  resetOptions(name) { // back to the manifest defaults
    const e = entryOf(String(name)), m = e.m;
    delete cdx.cfg[e.name];
    writeCfg();
    if (!(cdx.cfg.enabled || []).includes(e.name)) return { restart: false };
    if (applyLive(e.name, m)) return { restart: false };
    if (!isLive(m)) return { restart: true };
    const p = cdx.pages.find((x) => x.name === e.name);
    if (p) { p.opts = optsOf(e.name, m, cdx.cfg); eachPage((wc) => injectPage(wc, p)); }
    return { restart: false };
  },
  disableAll() { // everything switchable off, for troubleshooting; core extensions stay
    let n = 0;
    for (const e of discover()) if (!e.m.core && (cdx.cfg.enabled || []).includes(e.name)) { try { cdx.api.setEnabled(e.name, false); n++; } catch {} }
    return { turnedOff: n };
  },
  reveal(name) { const e = entryOf(String(name)); if (e.origin === "user") electron.shell.showItemInFolder(path.join(e.dir, "manifest.json")); },
  openSource(name) { // only the https source link the manifest declares
    const e = discover().find((x) => x.name === name), u = (e && repoOf(e.m)) || catalogRepos[name];
    if (!u) throw new Error("no source link");
    return electron.shell.openExternal(u);
  },
  changelog(name) { // the CHANGELOG.md the installed copy carries; "" when it has none or is not installed
    const e = discover().find((x) => x.name === name);
    if (!e) return "";
    try { return rfs(path.join(e.dir, "CHANGELOG.md"), "utf8").slice(0, 100000); } catch { return ""; }
  },
  openInfo(name) {
    const e = discover().find((x) => x.name === name), u = (e && infoOf(e.m)) || catalogInfos[name];
    if (!u) throw new Error("no more-info link");
    return electron.shell.openExternal(u);
  },
  uninstall(name, deleteData) { // user extensions only: delete the folder; settings and saved data stay unless asked
    const e = entryOf(String(name));
    if (e.origin !== "user") throw new Error(e.name + " is bundled and cannot be uninstalled");
    const root = path.resolve(userRoot()), dir = path.resolve(e.dir);
    if (path.dirname(dir) !== root) throw new Error("unexpected extension location");
    const wasRunning = cdx.running.enabled.has(e.name) && !isLive(e.m);
    if ((cdx.cfg.enabled || []).includes(e.name)) cdx.api.setEnabled(e.name, false); // live ones tear down their page now
    fs.rmSync(dir, { recursive: true, force: true });
    if (deleteData === true) { fs.rmSync(dataDirOf(e.name), { recursive: true, force: true }); delete cdx.cfg[e.name]; }
    if (cdx.cfg.noticed) delete cdx.cfg.noticed[e.name];
    cdx.cfg.enabled = (cdx.cfg.enabled || []).filter((n) => n !== e.name);
    if (cdx.cfg.trusted) delete cdx.cfg.trusted[e.name];
    writeCfg();
    delete cdx.status[e.name];
    cdx.replaced.delete(e.name);
    if (wasRunning) cdx.removed.add(e.name); // its code stays loaded until the app restarts
    return { restart: wasRunning };
  },
  discard(id) { installer.discard(stagingRoot(), String(id)); },
  async catalog() { // the marketplace index: {version:1, extensions:[{name,version,description,author,url,sha256}]}
    const where = process.env.CDX_CATALOG_URL || (cdx.cfg.catalogUrl) || CATALOG_URL;
    let text;
    if (/^https:\/\//i.test(where)) {
      const r = await fetch(where);
      if (!r.ok) throw new Error("catalog unavailable: HTTP " + r.status);
      text = await r.text();
    } else text = rfs(where, "utf8"); // a local file, for testing
    const idx = JSON.parse(text), have = new Map(discover().map((e) => [e.name, e]));
    if (!idx || !Array.isArray(idx.extensions)) throw new Error("catalog has no extensions list");
    return idx.extensions
      .filter((x) => x && NAME_RE.test(x.name || "") && /^https:\/\//i.test(x.url || "") && /^[a-f0-9]{64}$/i.test(x.sha256 || "") && (runsHere(x) || have.has(x.name)))
      .map((x) => {
        const e = have.get(x.name);
        return { name: x.name, title: titleOf(x), version: x.version, description: x.description, details: detailsOf(x), deprecated: deprecatedOf(x), author: x.author, changelog: String(x.changelog || "").slice(0, 500), tags: tagsOf(x), url: x.url, sha256: x.sha256, repository: (catalogRepos[x.name] = repoOf(x)), info: (catalogInfos[x.name] = infoOf(x)), favorite: (cdx.cfg.favorites || []).includes(x.name),
          installed: e ? e.m.version || "unknown" : null, bundled: !!e && e.origin === "bundled" };
      });
  },
  async pickZip() {
    const win = electron.BrowserWindow.getFocusedWindow();
    const r = await electron.dialog.showOpenDialog(win, { title: "Choose an extension zip", properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }] });
    return r.canceled ? null : r.filePaths[0];
  },
  openFolder() {
    fs.mkdirSync(userRoot(), { recursive: true });
    return electron.shell.openPath(userRoot());
  },
  relaunch() {
    electron.app.relaunch({ args: process.argv.slice(1) });
    electron.app.exit(0);
  },
};

electron.app.whenReady().then(() => {
  init();
  cdx.preloads.push({ name: "cdx", file: copyOut("cdx", path.join(__dirname, "preload.js")) });
  for (const e of enabledEntries(cdx.cfg)) {
    if (cdx.status[e.name] && cdx.status[e.name].state === "failed") continue;
    load(e, cdx.cfg);
  }
  cdx.ready = true;
  registerPreloads(electron.session.defaultSession);
  log("ready; extensions:", cdx.status);
});
