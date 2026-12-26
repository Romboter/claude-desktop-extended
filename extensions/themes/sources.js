"use strict";
// Theme sources: download a hash-pinned bundle or a GitHub repo at a commit, and swap the source's folder in whole.
// Everything downloaded is untrusted data: it is only read, checked, converted or copied.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const crypto = require("crypto");
const { inspectTree, unzipCommand } = require("../../loader/install");
const { validate } = require("./store");
const { fromBase16, fromNoctalia } = require("./convert");

const INDEX_URL = process.env.CDX_THEMES_URL || "https://raw.githubusercontent.com/Romboter/claude-desktop-extended-themes/main/index.json";
const MAX_ZIP = 20 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const ALLOWED = /\.(json|md|png|jpe?g|gif|webp)$/i;
const SHA1 = /^[0-9a-f]{40}$/, SHA256 = /^[0-9a-f]{64}$/i;
const UNREADABLE = "this repo has no theme index, base16 schemes or Noctalia palettes";
const log = (msg) => console.log("[cdx themes] " + msg);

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

async function bytes(url, fetchFn) {
  if (!/^https:\/\//.test(url)) throw new Error("downloads must use https");
  const r = await get(url, fetchFn);
  if (Number(r.headers.get("content-length")) > MAX_ZIP) throw new Error("zip is over 20 MB");
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_ZIP) throw new Error("zip is over 20 MB");
  return buf;
}

function unpack(buf, dir) {
  const zip = dir + ".zip";
  fs.writeFileSync(zip, buf);
  fs.mkdirSync(dir);
  try { cp.execFileSync(...unzipCommand(zip, dir), { stdio: "pipe", timeout: 30000 }); }
  catch (e) { throw new Error("could not unpack the zip: " + String(e.stderr || e.message).slice(0, 200)); }
  inspectTree(dir);
  return dir;
}

async function bundle(url, sha256, fetchFn, dir) { // -> the unpacked folder
  const buf = await bytes(url, fetchFn);
  if (crypto.createHash("sha256").update(buf).digest("hex") !== String(sha256).toLowerCase()) throw new Error("download does not match the index's hash");
  return unpack(buf, dir);
}

// fill(next, tmp) writes theme folders into next and returns meta. next replaces rootDir/id only if it holds a theme.
async function swap(rootDir, id, fill) {
  if (!NAME_RE.test(id || "")) throw new Error("bad source id");
  fs.mkdirSync(rootDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(rootDir, ".tmp-")); // same drive, so the renames are cheap; the dot hides it from loadThemes
  try {
    const next = path.join(tmp, "next");
    fs.mkdirSync(next);
    const meta = await fill(next, tmp);
    if (!fs.readdirSync(next).length) throw new Error("the download has no usable themes");
    fs.writeFileSync(path.join(next, "source.json"), JSON.stringify(meta));
    const target = path.join(rootDir, id), old = path.join(tmp, "old");
    if (fs.existsSync(target)) fs.renameSync(target, old);
    try { fs.renameSync(next, target); }
    catch (e) { if (fs.existsSync(old)) fs.renameSync(old, target); throw e; }
    return { version: meta.version };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function copyThemes(x, next, id) {
  const themes = path.join(x, "themes");
  for (const name of fs.existsSync(themes) ? fs.readdirSync(themes) : []) {
    let reason;
    try {
      reason = NAME_RE.test(name) ? refusal(path.join(themes, name)) : "bad name";
      if (!reason) fs.renameSync(path.join(themes, name), path.join(next, name));
    } catch (e) { reason = e.message; }
    if (reason) log("refused " + id + "/" + name + ": " + reason);
  }
}

function writeThemes(themes, next, id) {
  for (const t of themes) {
    try { // e.g. a name Windows reserves
      fs.mkdirSync(path.join(next, t.name));
      fs.writeFileSync(path.join(next, t.name, "theme.json"), JSON.stringify(t));
    } catch (e) { log("skipping theme " + id + "/" + t.name + ": " + e.message); }
  }
}

// A GitHub zip holds one top folder.
async function checkout(repo, commit, fetchFn, dir) {
  if (!SHA1.test(commit)) throw new Error("bad commit");
  const x = unpack(await bytes(`https://codeload.github.com/${repo}/zip/${commit}`, fetchFn), dir);
  const [top] = fs.readdirSync(x, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (!top) throw new Error("the download is empty");
  return path.join(x, top.name);
}

function base16Files(dir) {
  const files = [];
  for (const folder of ["base16", "base24"]) {
    const d = path.join(dir, folder);
    if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) continue;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isFile() && /\.ya?ml$/i.test(e.name)) files.push({ file: folder + "/" + e.name, text: fs.readFileSync(path.join(d, e.name), "utf8") });
    }
  }
  return files;
}

const noctaliaFolders = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, e.name + ".json"))).map((e) => e.name).sort();

function noctaliaThemes(dir) {
  const themes = [], names = new Set();
  for (const folder of noctaliaFolders(dir)) {
    try {
      const t = fromNoctalia(folder, JSON.parse(fs.readFileSync(path.join(dir, folder, folder + ".json"), "utf8")));
      let name = t.name;
      for (let n = 2; names.has(name); n++) name = t.name + "-" + n;
      names.add(name);
      themes.push({ ...t, name });
    } catch (e) { log("skipping palette " + folder + ": " + e.message); }
  }
  return themes;
}

// A source in our index: a zip bundle, or Noctalia's repo at the commit the index pins. Any failure leaves the old copy.
async function download(source, rootDir, fetchFn) { // -> {version}
  return swap(rootDir, source.id, async (next, tmp) => {
    if (source.kind === "noctalia") {
      if (!/^[\w-]+\/[\w-]+$/.test(source.repo)) throw new Error("bad repo in the themes index");
      writeThemes(noctaliaThemes(await checkout(source.repo, source.commit, fetchFn, path.join(tmp, "x"))), next, source.id);
      return { version: source.commit };
    }
    copyThemes(await bundle(source.url, source.sha256, fetchFn, path.join(tmp, "x")), next, source.id);
    return { version: source.version, sha256: source.sha256 };
  });
}

// ---------- repos the user adds ----------
function parseRepo(url) { // -> {repo: "owner/name", name, url}
  const m = /^https:\/\/github\.com\/([A-Za-z0-9][\w-]*)\/([\w.-]+?)(?:\.git)?\/?$/.exec(typeof url === "string" ? url.trim() : "");
  if (!m || /^\.+$/.test(m[2])) throw new Error("that is not a GitHub repo link (https://github.com/owner/name)");
  return { repo: m[1] + "/" + m[2], name: m[2], url: `https://github.com/${m[1]}/${m[2]}` };
}

async function latestCommit(repo, fetchFn) {
  const r = await fetchFn(`https://api.github.com/repos/${repo}/commits/HEAD`);
  if (r.status === 404) throw new Error("there is no GitHub repo at that link, or it is private");
  if (r.status === 403 || r.status === 429) throw new Error("GitHub is limiting requests; try again later");
  if (!r.ok) throw new Error("GitHub answered HTTP " + r.status);
  const sha = (await r.json()).sha;
  if (!SHA1.test(sha)) throw new Error("GitHub did not name a commit");
  return sha;
}

// A repo with an index.json in our format -> {bundles, version}; null if it has none.
async function repoIndex(repo, fetchFn) {
  const r = await fetchFn(`https://raw.githubusercontent.com/${repo}/HEAD/index.json`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("download failed: HTTP " + r.status);
  let index;
  try { index = await r.json(); } catch { return null; }
  if (!index || index.version !== 1 || !Array.isArray(index.sources)) return null;
  const bundles = index.sources.filter((s) => s && typeof s.url === "string" && SHA256.test(s.sha256));
  if (!bundles.length) return null;
  return { bundles, version: crypto.createHash("sha256").update(bundles.map((s) => s.sha256).join()).digest("hex").slice(0, 16) };
}

// repo: {id, url}. Read, in order, as: our index.json, base16/base24, Noctalia folders.
async function installRepo(source, rootDir, fetchFn) { // -> {version}
  const { repo, url } = parseRepo(source.url);
  const index = await repoIndex(repo, fetchFn).catch(() => null); // the API call below says what is wrong
  return swap(rootDir, source.id, async (next, tmp) => {
    if (index) {
      for (const [i, b] of index.bundles.entries()) copyThemes(await bundle(b.url, b.sha256, fetchFn, path.join(tmp, "x" + i)), next, source.id);
      return { url, format: "index", version: index.version };
    }
    const commit = await latestCommit(repo, fetchFn);
    const dir = await checkout(repo, commit, fetchFn, path.join(tmp, "x"));
    const schemes = base16Files(dir);
    if (!schemes.length && !noctaliaFolders(dir).length) throw new Error(UNREADABLE);
    writeThemes(schemes.length ? fromBase16(schemes) : noctaliaThemes(dir), next, source.id);
    return { url, format: schemes.length ? "base16" : "noctalia", version: commit };
  });
}

async function repoChanged(source, rootDir, fetchFn) {
  const { repo } = parseRepo(source.url), have = meta(rootDir, source.id);
  if (have.format !== "index") return (await latestCommit(repo, fetchFn)) !== have.version;
  const index = await repoIndex(repo, fetchFn);
  return !!index && index.version !== have.version;
}

function meta(rootDir, id) { // -> source.json, or null
  try { return JSON.parse(fs.readFileSync(path.join(rootDir, id, "source.json"), "utf8")); }
  catch { return null; }
}

const installed = (rootDir, id) => meta(rootDir, id)?.version || null;

module.exports = { bytes, unpack, refusal, INDEX_URL, fetchIndex, download, parseRepo, installRepo, repoChanged, installed, meta };
