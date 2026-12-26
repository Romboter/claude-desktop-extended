"use strict";
// Themes added by link or zip, in <root>/added/<name>/: theme.json and origin.json {url, sha256}; url is "" for
// a zip file. What arrives is untrusted: all of it is checked before any of it is installed.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jsonc = require("./jsonc");
const store = require("./store");
const sources = require("./sources");
const { isMap, slug } = require("./own");

const LINKS = "paste a GitHub repo (https://github.com/owner/name) or a theme file (.json, .jsonc or .zip)";
const ALLOWED = /\.(json|md|png|jpe?g|gif|webp)$/i;
const ID_RE = /^added\/([a-z0-9][a-z0-9_-]{0,63})$/i;
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

function kind(url) { // -> "json", "jsonc" or "zip"
  let u = null;
  try { u = new URL(url); } catch {}
  const m = u && u.protocol === "https:" && /\.(jsonc?|zip)$/i.exec(u.pathname);
  if (!m) throw new Error(LINKS);
  return { type: m[1].toLowerCase(), stem: decodeURIComponent(u.pathname.split("/").pop()).slice(0, -m[0].length) };
}

function origin(root, id) { // -> {url, sha256}
  const m = ID_RE.exec(id);
  try { return JSON.parse(fs.readFileSync(path.join(root, "added", m[1], "origin.json"), "utf8")); }
  catch { throw new Error("unknown theme " + String(id)); }
}

function check(dir, label) { // throws why the folder is not a theme we take
  let reason;
  try {
    reason = sources.refusal(dir);
    if (!reason) {
      const t = JSON.parse(fs.readFileSync(path.join(dir, "theme.json"), "utf8"));
      if (!Object.keys(t).some((k) => ["light", "dark", "extends", "surface"].includes(k) || k.startsWith("--"))) reason = "no theme in it";
      else store.prepare(t);
    }
  } catch (e) { reason = e.message; }
  if (reason) throw new Error(label + ": " + reason);
}

// items(tmp) -> [{name, dir}] | [{name, theme}]. Installs all of them or none, and drops what the same link
// brought before and no longer does.
function install(root, url, sha256, items) { // -> ids
  const top = path.join(root, "added");
  fs.mkdirSync(top, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(root, ".tmp-")); // same drive, and the dot hides it from loadThemes
  try {
    const list = items(tmp);
    if (!list.length) throw new Error("there is no theme in it");
    const have = fs.readdirSync(top);
    const mine = url ? have.filter((n) => { try { return origin(root, "added/" + n).url === url; } catch { return false; } }) : [];
    const taken = new Set(have.filter((n) => !mine.includes(n)));
    const staged = list.map(({ name, dir, theme }, i) => {
      const base = slug(String(name)) || "theme";
      // the same link again keeps its ids, so favorites and the CSS answer stay with them
      let id = mine.find((n) => !taken.has(n) && (n === base || n.startsWith(base + "-") && /^\d+$/.test(n.slice(base.length + 1))));
      if (!id) { id = base; for (let n = 2; taken.has(id); n++) id = base + "-" + n; }
      taken.add(id);
      const at = path.join(tmp, "next-" + i);
      if (dir) fs.renameSync(dir, at);
      else { fs.mkdirSync(at); fs.writeFileSync(path.join(at, "theme.json"), JSON.stringify(theme)); }
      check(at, String(name));
      fs.writeFileSync(path.join(at, "origin.json"), JSON.stringify({ url, sha256 }));
      return { id, at, old: path.join(tmp, "old-" + i) };
    });
    const done = [];
    try {
      for (const s of staged) {
        const target = path.join(top, s.id);
        if (fs.existsSync(target)) fs.renameSync(target, s.old);
        done.push(s);
        fs.renameSync(s.at, target);
      }
    } catch (e) {
      for (const s of done) {
        const target = path.join(top, s.id);
        if (!fs.existsSync(s.at)) fs.rmSync(target, { recursive: true, force: true });
        if (fs.existsSync(s.old)) fs.renameSync(s.old, target);
      }
      throw e;
    }
    for (const n of mine) if (!staged.some((s) => s.id === n)) fs.rmSync(path.join(top, n), { recursive: true, force: true });
    return staged.map((s) => "added/" + s.id);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// theme.json at the top, or themes/<name>/theme.json. fallback names a top theme that names itself nothing.
function fromZip(buf, root, url, fallback = "theme") {
  return install(root, url, sha(buf), (tmp) => {
    const x = sources.unpack(buf, path.join(tmp, "x"));
    for (const e of fs.readdirSync(x, { withFileTypes: true, recursive: true })) {
      if (!e.isDirectory() && !ALLOWED.test(e.name)) throw new Error("the zip contains " + e.name);
    }
    if (fs.existsSync(path.join(x, "theme.json"))) {
      let name;
      try { name = JSON.parse(fs.readFileSync(path.join(x, "theme.json"), "utf8")).name; } catch {} // check() says why
      return [{ name: typeof name === "string" && slug(name) ? name : fallback, dir: x }];
    }
    const themes = path.join(x, "themes");
    return (fs.existsSync(themes) ? fs.readdirSync(themes).sort() : []).map((name) => ({ name, dir: path.join(themes, name) }));
  });
}

// the page GitHub shows for a file -> the file itself
const raw = (url) => String(url).trim().replace(/^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/blob\/([^?#]+).*$/, "https://raw.githubusercontent.com/$1/$2");

async function fromLink(link, root, fetchFn) { // -> ids
  const url = raw(link);
  const { type, stem } = kind(url), buf = await sources.bytes(url, fetchFn);
  if (type === "zip") return fromZip(buf, root, url, stem);
  const data = jsonc.parse(buf.toString("utf8"));
  const map = isMap(data);
  return install(root, url, sha(buf), () => Object.entries(map ? data.themes : { [stem]: data }).map(([name, theme]) => {
    if (!isObj(theme)) throw new Error(name + ": not a theme object");
    return { name, theme };
  }));
}

// Has what the link serves changed? A theme from a zip file never has.
async function changed(root, id, fetchFn) {
  const o = origin(root, id);
  return !!o.url && sha(await sources.bytes(o.url, fetchFn)) !== o.sha256;
}

function remove(root, id) {
  origin(root, id);
  fs.rmSync(path.join(root, "added", ID_RE.exec(id)[1]), { recursive: true, force: true });
}

module.exports = { fromLink, fromZip, changed, remove, origin };
