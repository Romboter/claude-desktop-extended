"use strict";
// Profile-aware sign-in routing. Ported from claude-desktop-extra (js/windows_profiles_main.js), but a profile
// here is a --user-data-dir folder, not a --profile name.
//
// claude:// is registered to one exe with no profile argument, so a sign-in callback always launches the
// DEFAULT profile, whichever window asked for the sign-in. So: an instance that opens an auth URL in the
// browser leaves a marker naming its userData folder; a process started with a claude:// URL and no explicit
// --user-data-dir takes the newest fresh marker and points userData at that folder BEFORE upstream asks for
// the single-instance lock. If that profile is running, the lock fails and Electron hands the URL to it
// (second-instance); if not, it starts as that profile.
// Runs first in boot.js, before anything reads userData. Lines are queued in `notes` for boot's log.
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { app, shell } = require("electron");

const MAX_AGE_MS = 5 * 60 * 1000;
const AUTH_RE = /(?:^|[/?&#])(?:oauth|sso|auth|login|signin|callback|accounts)(?:[/?&#=]|$)/i;
// per-user state that every instance of this user sees, whatever its --user-data-dir
const stateRoot = process.platform === "win32"
  ? process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local")
  : process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
const dirOfMarkers = path.join(stateRoot, "claude-desktop-extended");
const notes = [];
exports.notes = notes;
exports.sink = null; // boot.js sets its logger here; notes made before that are queued
const note = (m) => (exports.sink ? exports.sink(m) : notes.push(m));

function explicitDir(argv) {
  for (let i = 1; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a.startsWith("--user-data-dir=")) return a.slice(16).replace(/^"|"$/g, "");
    if (a === "--user-data-dir" && i + 1 < argv.length) return String(argv[i + 1]);
  }
  return null;
}

function takeNewestMarker() {
  let best = null;
  let names = [];
  try { names = fs.readdirSync(dirOfMarkers); } catch { return null; }
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    const p = path.join(dirOfMarkers, n);
    try {
      const m = JSON.parse(fs.readFileSync(p, "utf8"));
      if (typeof m.dir !== "string" || Date.now() - m.t > MAX_AGE_MS) continue;
      if (!best || m.t > best.t) best = { dir: m.dir, t: m.t, p };
    } catch {}
  }
  if (best) { try { fs.unlinkSync(best.p); } catch {} }
  return best;
}

// The newer official Claude keeps its data in %LOCALAPPDATA%\Claude-Data\claude_<package hash> (older ones in
// %APPDATA%\Claude). It only switches there with an MSIX package identity, which this build lacks, so without an
// explicit --user-data-dir take the newest claude_* folder.
function modernDataDir() {
  const root = path.join(stateRoot, "Claude-Data");
  let best = null;
  try {
    for (const n of fs.readdirSync(root)) {
      if (!/^claude_/i.test(n)) continue;
      const p = path.join(root, n);
      const st = fs.statSync(p);
      if (st.isDirectory() && (!best || st.mtimeMs > best.t)) best = { p, t: st.mtimeMs };
    }
  } catch {}
  return best && best.p;
}

// Before the routing below, which compares against userData.
try {
  if (process.platform === "win32" && !explicitDir(process.argv)) {
    // a variable already set wins; it is also how a relaunch inherits the folder
    const dir = process.env.CLAUDE_USER_DATA_DIR || modernDataDir();
    if (dir) {
      app.setPath("userData", dir);
      process.env.CLAUDE_USER_DATA_DIR = dir;
      note("default profile: userData " + dir);
    }
  }
} catch (e) { note("default data folder failed: " + e); }

try {
  const argv = process.argv;
  const hasUrl = argv.slice(1).some((a) => /^claude:\/\//i.test(String(a)));
  const here = explicitDir(argv);
  if (!here && hasUrl) {
    const m = takeNewestMarker();
    const cur = app.getPath("userData");
    if (m && path.resolve(m.dir) !== path.resolve(cur)) {
      app.setPath("userData", m.dir);
      process.env.CLAUDE_USER_DATA_DIR = m.dir;
      note("sign-in callback routed to " + m.dir + " (marker " + Math.round((Date.now() - m.t) / 1000) + "s old)");
    } else {
      note("sign-in callback stays on " + cur + (m ? "" : " (no fresh marker)"));
    }
  }
} catch (e) { note("profile routing failed: " + e); }

// Mark auth URLs this instance opens in the browser, naming its own userData folder.
try {
  const open = shell.openExternal;
  shell.openExternal = function (url, opts) {
    try {
      if (typeof url === "string" && AUTH_RE.test(url)) {
        const dir = app.getPath("userData");
        fs.mkdirSync(dirOfMarkers, { recursive: true });
        fs.writeFileSync(path.join(dirOfMarkers, crypto.createHash("sha1").update(process.platform === "win32" ? path.resolve(dir).toLowerCase() : path.resolve(dir)).digest("hex").slice(0, 16) + ".json"), JSON.stringify({ dir, t: Date.now() }));
        note("auth marker written for " + dir);
      }
    } catch (e) { note("auth marker failed: " + e); }
    return open.call(shell, url, opts);
  };
} catch (e) { note("openExternal hook failed: " + e); }
