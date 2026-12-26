"use strict";
// Theme sources: read the index, download a hash-pinned bundle and swap it in whole.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const crypto = require("crypto");
const { inspectTree, unzipCommand } = require("../../loader/install");
const { validate } = require("./store");

const INDEX_URL = process.env.CDX_THEMES_URL || "https://raw.githubusercontent.com/Romboter/claude-desktop-extended-themes/main/index.json";
const MAX_ZIP = 20 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const ALLOWED = /\.(json|md|png|jpe?g|gif|webp)$/i;

async function get(url, fetchFn) {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error("download failed: HTTP " + r.status);
  return r;
}

async function fetchIndex(url, fetchFn) {
  const index = await (await get(url, fetchFn)).json();
  if (!index || index.version !== 1 || !Array.isArray(index.sources)) throw new Error("not a themes index this version can read");
  return index;
}

function refusal(dir) { // -> why a theme folder is refused, or null
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isDirectory() && !ALLOWED.test(e.name)) return "it contains " + e.name;
  }
  return validate(JSON.parse(fs.readFileSync(path.join(dir, "theme.json"), "utf8")));
}

async function download(source, rootDir, fetchFn) { // -> {version}; any failure leaves the old copy
  if (!NAME_RE.test(source.id || "")) throw new Error("bad source id");
  const r = await get(source.url, fetchFn);
  if (Number(r.headers.get("content-length")) > MAX_ZIP) throw new Error("zip is over 20 MB");
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_ZIP) throw new Error("zip is over 20 MB");
  if (crypto.createHash("sha256").update(buf).digest("hex") !== String(source.sha256).toLowerCase()) throw new Error("download does not match the index's hash");
  fs.mkdirSync(rootDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(rootDir, ".tmp-")); // same drive, so the renames are cheap; the dot hides it from loadThemes
  try {
    const zip = path.join(tmp, "src.zip"), x = path.join(tmp, "x"), next = path.join(tmp, "next");
    fs.writeFileSync(zip, buf);
    fs.mkdirSync(x);
    try { cp.execFileSync(...unzipCommand(zip, x), { stdio: "pipe", timeout: 30000 }); }
    catch (e) { throw new Error("could not unpack the zip: " + String(e.stderr || e.message).slice(0, 200)); }
    inspectTree(x);
    fs.mkdirSync(next);
    let count = 0;
    const themes = path.join(x, "themes");
    for (const name of fs.existsSync(themes) ? fs.readdirSync(themes) : []) {
      let reason;
      try { reason = NAME_RE.test(name) ? refusal(path.join(themes, name)) : "bad name"; } catch (e) { reason = e.message; }
      if (reason) { console.log("[cdx themes] refused " + source.id + "/" + name + ": " + reason); continue; }
      fs.renameSync(path.join(themes, name), path.join(next, name));
      count++;
    }
    if (!count) throw new Error("the download has no usable themes");
    fs.writeFileSync(path.join(next, "source.json"), JSON.stringify({ version: source.version, sha256: source.sha256 }));
    const target = path.join(rootDir, source.id), old = path.join(tmp, "old");
    if (fs.existsSync(target)) fs.renameSync(target, old);
    try { fs.renameSync(next, target); }
    catch (e) { if (fs.existsSync(old)) fs.renameSync(old, target); throw e; }
    return { version: source.version };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function installed(rootDir, id) {
  try { return JSON.parse(fs.readFileSync(path.join(rootDir, id, "source.json"), "utf8")).version || null; }
  catch { return null; }
}

module.exports = { INDEX_URL, fetchIndex, download, installed };
