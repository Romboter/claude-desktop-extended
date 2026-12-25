"use strict";
// Updates, shown through the app's own updater. Upstream's code still calls Electron's autoUpdater and
// draws its usual "Relaunch to update" button; only autoUpdater's methods are replaced here. This works on
// an app built by patcher/ (Windows). Linux copies are updated by apt. Layout:
//   <root>\app               the running app; resources\cdx\installed.json says what it was built from
//   <root>\next, previous    a finished newer build, and the one before the current
//   <root>\cdx-patcher.exe   builds and swaps; it checks the payload's signature, so nothing here does
//   <root>\Update.exe        empty file: upstream only enables its updater when it exists
//   <root>\download          payload zips and their .sig
//   <root>\update            pending.json (switched, not yet proven), bad.json
// A build that never finishes a start is swapped back out on the next launch and not taken again.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const REPO = "Romboter/claude-desktop-extended";
const RELEASES = "https://api.github.com/repos/" + REPO + "/releases?per_page=30";
const DOWNLOADS = "https://github.com/" + REPO + "/releases/download/";
const CONFIRM_MS = 10000; // a page loaded and the process lived this long: the build works
// What a payload's .sig signs: the name too, so an old signed zip cannot be served as a newer one.
const signed = (name, sha256) => Buffer.from("claude-extended " + name + " " + sha256);
const ASSET = /^cdx-payload-(\d+)\.zip$/;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function layout(execPath) {
  const app = path.dirname(execPath), root = path.dirname(app);
  const installed = path.join(app, "resources", "cdx", "installed.json");
  if (path.basename(app).toLowerCase() !== "app" || !fs.existsSync(installed) || !fs.existsSync(path.join(root, "cdx-patcher.exe"))) return null;
  return { root, installed, exe: path.join(root, "cdx-patcher.exe"), download: path.join(root, "download"),
    pending: path.join(root, "update", "pending.json"), bad: path.join(root, "update", "bad.json") };
}

// ponytail: two profiles of one install checking at once would share <root>\work; add a lock if that happens
const run = (exe, args) => new Promise((resolve, reject) => cp.execFile(exe, args, { windowsHide: true },
  (e, stdout, stderr) => (e ? reject(new Error(String(stderr || e.message).trim())) : resolve(stdout))));
const detach = (exe, args) => cp.spawn(exe, args, { detached: true, stdio: "ignore" }).unref();

function create({ execPath, args, fetch, log, releasesUrl = RELEASES, downloadBase = DOWNLOADS, exec = run, start = detach }) {
  const L = layout(execPath);
  const installed = () => readJson(L.installed) || {};
  const label = () => installed().claude + "+" + installed().payload;
  let ready = null, again = false, back = false;
  const get = async (url, ms) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
    return res;
  };

  // The zip to build from: the newest released payload, or the one already here when nothing newer is out.
  async function payload() {
    let best = +installed().payload || 0, tag = null;
    for (const r of await (await get(releasesUrl, 15000)).json()) {
      if (r.draft || r.prerelease) continue;
      for (const a of r.assets || []) {
        const m = ASSET.exec(a.name);
        if (m && +m[1] >= best) { best = +m[1]; tag = r.tag_name; }
      }
    }
    const zip = path.join(L.download, "cdx-payload-" + best + ".zip");
    if (fs.existsSync(zip) && fs.existsSync(zip + ".sig")) return zip;
    if (!tag) throw new Error("payload " + best + " is neither downloaded nor released");
    fs.mkdirSync(L.download, { recursive: true });
    for (const file of [zip + ".sig", zip]) {
      const body = await (await get(downloadBase + tag + "/" + path.basename(file), 10 * 60000)).arrayBuffer();
      fs.writeFileSync(file + ".part", Buffer.from(body));
      fs.renameSync(file + ".part", file);
    }
    return zip;
  }

  // Has the patcher build <root>\next when Claude or the payload moved on: the new build's name, or null.
  async function newest() {
    const zip = await payload();
    let out;
    try { out = await exec(L.exe, ["prepare", L.root, zip]); }
    catch (e) {
      if (/bad signature/.test(e.message)) { fs.rmSync(zip, { force: true }); fs.rmSync(zip + ".sig", { force: true }); }
      throw e;
    }
    const m = /^ready (\S+) (\d+)$/.exec(out.trim().split(/\r?\n/).pop());
    const name = m && m[1] + "+" + m[2];
    ready = name && !(readJson(L.bad) || []).includes(name) ? name : null;
    return ready;
  }

  const stage = async () => {}; // prepare already built it

  // On quit: the patcher waits for this process to go, swaps, and starts the new build if asked to.
  function apply() {
    if (!ready) return false;
    writeJson(L.pending, { to: ready, pid: 0 });
    start(L.exe, ["apply", L.root, ...(again ? ["--", ...args] : [])]);
    log("switching to", ready);
    return true;
  }

  // At start: true when the last switch never finished a start; restart() then goes back.
  function rollBack() {
    const p = readJson(L.pending);
    if (!p) return false;
    if (p.to !== label()) { fs.rmSync(L.pending, { force: true }); return false; } // never switched
    if (!p.pid) { writeJson(L.pending, { ...p, pid: process.pid }); return false; } // first start
    if (p.pid !== process.pid && alive(p.pid)) return false; // still proving itself in another process
    writeJson(L.bad, (readJson(L.bad) || []).concat(p.to));
    fs.rmSync(L.pending, { force: true });
    log("build", p.to, "did not finish a start; going back");
    return (back = true);
  }

  // Starting an app is the patcher's job: at once when going back, after the swap when updating.
  function restart() {
    if (back) start(L.exe, ["rollback", L.root, "--", ...args]);
    else again = true;
  }

  const confirm = () => fs.rmSync(L.pending, { force: true });

  return { layout: L, newest, stage, apply, rollBack, restart, confirm };
}

// Hook the running app. Does nothing for a copy that was not installed.
function install(electron, log) {
  const { app, autoUpdater } = electron;
  // CDX_UPDATE_TEST_URL=http://127.0.0.1:<port> serves releases from this machine (loopback only).
  const test = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.exec(process.env.CDX_UPDATE_TEST_URL || "");
  if (!layout(process.execPath)) return;
  // the arguments keep --user-data-dir and friends: without them the new build starts on the default profile
  const up = create({ execPath: process.execPath, args: process.argv.slice(1), log, fetch: (u, o) => electron.net.fetch(u, o),
    releasesUrl: test ? test[0] + "/releases" : RELEASES, downloadBase: test ? test[0] + "/download/" : DOWNLOADS });
  if (up.rollBack()) { up.restart(); app.exit(0); return; }

  let busy = false, ready = null;
  autoUpdater.setFeedURL = () => {}; // Anthropic's feed would replace this build with the official one
  autoUpdater.checkForUpdates = async () => {
    if (busy) return;
    busy = true;
    try {
      autoUpdater.emit("checking-for-update");
      const name = await up.newest();
      if (!name) return void autoUpdater.emit("update-not-available");
      autoUpdater.emit("update-available");
      await up.stage(name);
      ready = name;
      autoUpdater.emit("update-downloaded", {}, "", "Claude " + name, new Date(), "https://github.com/" + REPO + "/releases");
    } catch (e) {
      log("check failed:", String(e.message || e));
      autoUpdater.emit("error", e);
    } finally { busy = false; }
  };
  autoUpdater.quitAndInstall = () => {
    up.restart();
    app.quit();
  };
  // Only the instance that holds the lock switches: a second launch quits at once and must not.
  app.on("quit", () => {
    try {
      if (ready && app.hasSingleInstanceLock()) up.apply();
      else if (ready) log("not switching to", ready, "without the single-instance lock");
      else if (app.hasSingleInstanceLock()) up.confirm(); // closed by the user before the timer: it worked
    } catch (e) { log("switch failed:", String(e.message || e)); }
  });
  app.on("web-contents-created", (_e, wc) => wc.once("did-finish-load", () =>
    setTimeout(() => { try { up.confirm(); } catch (e) { log(String(e.message || e)); } }, CONFIRM_MS).unref()));
  log("armed, build", app.getVersion(), test ? "TEST SERVER " + test[0] : "");
}

module.exports = { create, install, layout, signed };
