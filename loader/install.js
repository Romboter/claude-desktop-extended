"use strict";
// Stage a zip (local path, https URL or GitHub repo URL), show what is inside, then copy it into
// <userData>/cdx-extensions. Installing switches nothing on; the loader records the approval (see boot.js).
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const crypto = require("crypto");

const MAX_ZIP = 20 * 1024 * 1024, MAX_FILES = 2000, MAX_UNPACKED = 100 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const ID_RE = /^[a-f0-9]{16}$/;
const RISKY = ["page", "main", "patches", "preload", "assets"];
// Windows ships bsdtar, which reads zips (Git Bash's GNU tar does not, so name the system one).
// Linux's tar cannot, so it is unzip there; the .deb depends on it.
const unzipCommand = (zip, dest) => (process.platform === "win32"
  ? [path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", dest]]
  : ["unzip", ["-qo", zip, "-d", dest]]);

// bsdtar refuses a ".." entry. Linux's unzip drops the ".." and carries on, so list the names and refuse it there too.
function unzip(zip, dest) {
  const run = (cmd, args) => cp.execFileSync(cmd, args, { stdio: "pipe", timeout: 30000 });
  if (process.platform !== "win32" && /(^|[\/\\])\.\.([\/\\]|$)/m.test(String(run("unzip", ["-Z1", zip])))) throw new Error('zip contains a ".." path');
  run(...unzipCommand(zip, dest));
}

function resolve(input) { // -> {url} | {file}
  const s = String(input || "").trim();
  let m = s.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (m) return { url: `https://codeload.github.com/${m[1]}/${m[2]}/zip/HEAD` };
  m = s.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)\/tree\/([\w./-]+)$/);
  if (m) return { url: `https://codeload.github.com/${m[1]}/${m[2]}/zip/refs/heads/${m[3]}` };
  if (/^https:\/\//i.test(s)) return { url: s };
  if (path.isAbsolute(s) && /\.zip$/i.test(s)) return { file: s };
  throw new Error("Give an https URL, a github.com repo URL or the full path of a .zip file");
}

async function bytesOf(src, fetchFn) {
  if (src.file) {
    if (fs.statSync(src.file).size > MAX_ZIP) throw new Error("zip is over 20 MB");
    return fs.readFileSync(src.file);
  }
  const r = await fetchFn(src.url);
  if (!r.ok) throw new Error("download failed: HTTP " + r.status);
  if (Number(r.headers.get("content-length")) > MAX_ZIP) throw new Error("zip is over 20 MB");
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_ZIP) throw new Error("zip is over 20 MB");
  return buf;
}

function notesFor(root, version) { // the CHANGELOG.md section for this version, if the zip carries one
  try {
    const t = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    const esc = String(version).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = t.match(new RegExp("^##\\s+\\[?v?" + esc + "\\]?[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))", "m"));
    const text = m ? m[1].split(/\s+/).filter(Boolean).join(" ") : "";
    return text.length > 500 ? text.slice(0, 497) + "..." : text;
  } catch { return ""; }
}

function inspectTree(dir) { // refuse links, and absurd sizes; throws
  let files = 0, bytes = 0;
  (function walk(d) {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n), st = fs.lstatSync(p);
      if (st.isSymbolicLink()) throw new Error("zip contains a link: " + n);
      if (st.isDirectory()) walk(p);
      else { files++; bytes += st.size; if (files > MAX_FILES || bytes > MAX_UNPACKED) throw new Error("zip unpacks to too much"); }
    }
  })(dir);
}

function findRoot(x) { // manifest.json at the top, or inside the single top folder (GitHub zips)
  if (fs.existsSync(path.join(x, "manifest.json"))) return x;
  const subs = fs.readdirSync(x).filter((n) => fs.statSync(path.join(x, n)).isDirectory());
  if (subs.length === 1 && fs.existsSync(path.join(x, subs[0], "manifest.json"))) return path.join(x, subs[0]);
  throw new Error("no manifest.json at the top of the zip");
}

async function stage(input, stagingRoot, fetchFn, expectedSha) { // expectedSha: catalog entries are hash-pinned
  const src = resolve(input);
  const buf = await bytesOf(src, fetchFn);
  if (expectedSha && crypto.createHash("sha256").update(buf).digest("hex") !== String(expectedSha).toLowerCase()) throw new Error("download does not match the catalog's hash; not installed");
  const id = crypto.randomBytes(8).toString("hex"), dir = path.join(stagingRoot, id), x = path.join(dir, "x");
  fs.mkdirSync(x, { recursive: true });
  try {
    const zip = path.join(dir, "src.zip");
    fs.writeFileSync(zip, buf);
    try { unzip(zip, x); }
    catch (e) { throw new Error("could not unpack the zip: " + String(e.stderr || e.message).slice(0, 200)); }
    inspectTree(x);
    const root = findRoot(x);
    const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
    if (!NAME_RE.test(m.name || "")) throw new Error("manifest needs a name of letters, digits, - or _");
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const meta = {
      id, name: m.name, version: m.version, description: m.description, sha256, source: String(input).trim(), notes: notesFor(root, m.version),
      kinds: ["css", ...RISKY].filter((k) => m[k]), risky: RISKY.some((k) => m[k]), root: path.relative(dir, root),
    };
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
    return meta;
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
}

function discard(stagingRoot, id) {
  if (ID_RE.test(id)) fs.rmSync(path.join(stagingRoot, id), { recursive: true, force: true });
}

function commit(stagingRoot, id, userRoot) { // -> {name, replaced}
  if (!ID_RE.test(id)) throw new Error("bad install id");
  const dir = path.join(stagingRoot, id);
  let meta;
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")); } catch { throw new Error("nothing staged; preview again"); }
  const target = path.join(userRoot, meta.name), replaced = fs.existsSync(target);
  fs.mkdirSync(userRoot, { recursive: true });
  const tmp = target + ".new";
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.cpSync(path.join(dir, meta.root), tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, ".cdx-source.json"), JSON.stringify({ source: meta.source, sha256: meta.sha256 }));
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(tmp, target);
  discard(stagingRoot, id);
  return { name: meta.name, replaced };
}

module.exports = { resolve, stage, commit, discard, inspectTree, unzip };
