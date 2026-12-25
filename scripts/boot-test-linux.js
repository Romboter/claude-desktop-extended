"use strict";
// Linux twin of boot-test.ps1: launches a built .deb (unpacked, no root) or an installed binary with a throwaway
// HOME and profile and requires the loader and every core extension to report healthy.
//   node scripts/boot-test-linux.js <built.deb | app binary> [app args...]      opens a window on the current display
//   xvfb-run -a node scripts/boot-test-linux.js <built.deb> --ozone-platform=x11    no window
// (Electron's --ozone-platform=headless is no use: the official app segfaults under it.)
//   node scripts/boot-test-linux.js --log <cdx.log>      only judge an existing log
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");

const coreNames = () => ["extensions", "packaging/linux/extensions"].flatMap((d) => {
  const root = path.join(__dirname, "..", d);
  return fs.readdirSync(root).filter((n) => JSON.parse(fs.readFileSync(path.join(root, n, "manifest.json"), "utf8")).core);
});

// -> what is still missing from the log; empty when the start was healthy (same conditions as boot-test.ps1)
function problems(log, core = coreNames()) {
  const out = ["electron hooks installed", "source hook installed"].filter((w) => !log.includes(w)).map((w) => `no '${w}' line`);
  const ready = log.split("\n").filter((l) => l.includes(" ready; extensions: ")).pop();
  if (!ready) out.push("no 'ready' line");
  else {
    const status = JSON.parse(ready.split(" ready; extensions: ")[1]);
    for (const n of core) if (!status[n] || status[n].state !== "ok") out.push(`core extension ${n}: ${status[n] ? status[n].state + " " + (status[n].error || "") : "missing"}`);
  }
  if (!log.includes(" settings-panel page ran: ")) out.push("settings-panel never ran in a page");
  return out;
}

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };

async function launch(target, args) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-boot-"));
  const app = path.join(work, "app"), home = path.join(work, "home"), data = path.join(work, "userdata");
  for (const d of [home, data]) fs.mkdirSync(d);
  const unpack = target.endsWith(".deb");
  if (unpack) cp.execFileSync("dpkg-deb", ["-x", target, app]);
  const env = { ...process.env, HOME: home };
  for (const k of ["XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"]) delete env[k];
  const child = cp.spawn(unpack ? path.join(app, "usr/lib/claude-desktop/claude-desktop") : target, ["--user-data-dir=" + data, ...args], { env, detached: true, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "", exit = null;
  child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-4000); });
  child.on("exit", (code, signal) => { exit = signal || code; });
  child.on("error", (e) => { exit = e.message; });
  const cdxLog = path.join(data, "cdx.log");
  let found;
  try {
    const deadline = Date.now() + 120000;
    do { await sleep(3); found = problems(read(cdxLog)); } while (found.length && exit === null && Date.now() < deadline);
    if (!found.length) await sleep(15); // it has to survive, not only start
    if (exit !== null) found.push("the app exited: " + exit);
  } finally {
    try { process.kill(-child.pid, "SIGKILL"); } catch {} // only the group this script started
  }
  console.log("--- cdx.log ---\n" + read(cdxLog));
  if (found.length) console.log("--- stderr (end) ---\n" + stderr);
  await sleep(2);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  return found;
}

module.exports = { problems };
if (require.main === module) (async () => {
  const [first, ...rest] = process.argv.slice(2);
  if (!first || (first === "--log" && !rest[0])) { console.error("usage: boot-test-linux.js <built.deb | app binary> [app args] | --log <cdx.log>"); process.exit(2); }
  const found = first === "--log" ? problems(read(rest[0])) : await launch(path.resolve(first), rest);
  for (const p of found) console.log("FAIL: " + p);
  if (!found.length) console.log(`PASS: loader and core extensions (${coreNames().join(", ")}) started`);
  process.exit(found.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
