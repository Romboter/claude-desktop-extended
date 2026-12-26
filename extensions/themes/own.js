"use strict";
// The user's own themes, in themes.d: a file is one theme, or {"themes": {name: theme}}.
const fs = require("fs");
const path = require("path");
const jsonc = require("./jsonc");
const store = require("./store");

const log = (msg) => console.log("[cdx themes] " + msg);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 60);
const stem = (file) => file.replace(/\.jsonc?$/i, "");
const isMap = (d) => isObj(d) && isObj(d.themes) && !Object.keys(d).some((k) => ["light", "dark", "extends", "surface"].includes(k) || k.startsWith("--"));

// previous: the last result. A file that does not parse keeps what it held there.
function load(dir, previous) { // -> {themes: Map id -> theme, files: Map id -> {file, key}, errors: [{file, message}]}
  const themes = new Map(), files = new Map(), errors = [];
  const bad = (file, message) => { errors.push({ file, message }); log(file + ": " + message); };
  const add = (name, file, key, theme) => {
    const id = "own/" + name, first = files.get(id);
    if (!first) { themes.set(id, theme); files.set(id, { file, key }); }
    // x.jsonc wins over x.json without a word
    else if (first.file === file || stem(first.file) !== stem(file)) bad(file, name + " is already in " + first.file);
  };
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => /\.jsonc?$/i.test(f)).sort().sort((a, b) => /c$/i.test(b) - /c$/i.test(a)); }
  catch (e) { if (e.code !== "ENOENT") log("cannot read " + dir + ": " + e.message); }
  for (const file of names) {
    let data;
    try { data = jsonc.parse(fs.readFileSync(path.join(dir, file), "utf8")); }
    catch (e) {
      bad(file, e.message);
      for (const [id, at] of previous?.files || []) if (at.file === file) add(id.slice(4), file, at.key, previous.themes.get(id));
      continue;
    }
    const map = isMap(data);
    for (const [key, theme] of map ? Object.entries(data.themes) : [[null, data]]) {
      const name = slug(key === null ? stem(file) : key), label = key === null ? "" : key + ": ";
      if (!name) { bad(file, label + "the name has no letters or digits"); continue; }
      try { add(name, file, key, store.prepare(theme, { adjust: false, own: true })); }
      catch (e) { bad(file, label + e.message); }
    }
  }
  return { themes, files, errors };
}

// Nothing of the user's is destroyed: a file goes to the trash, and before an entry is cut, a copy does.
async function remove(dir, loaded, id, trash) {
  const at = loaded.files.get(id);
  if (!at) throw new Error("unknown theme " + String(id));
  const file = path.join(dir, at.file);
  if (at.key === null) return trash(file);
  const copy = file + ".before-remove";
  fs.copyFileSync(file, copy);
  try { await trash(copy); }
  catch (e) { fs.rmSync(copy, { force: true }); throw e; }
  fs.writeFileSync(file + ".tmp", jsonc.remove(fs.readFileSync(file, "utf8"), ["themes", at.key]));
  fs.renameSync(file + ".tmp", file);
}

// Calls onChange once a burst of changes in dir has settled. Its parent is watched too: dir can be deleted and
// made again, and the watch on the old one says nothing about the new one.
function watch(dir, onChange, { delay = 300 } = {}) {
  let inner = null, outer = null, seen = "", timer = null, closed = false;
  const fire = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { try { onChange(); } catch (e) { log("after a change in " + dir + ": " + e.message); } }, delay);
  };
  const identity = () => { try { const s = fs.statSync(dir, { bigint: true }); return s.ino + ":" + s.birthtimeNs; } catch { return ""; } };
  function open(target, listener) {
    try {
      const w = fs.watch(target, { persistent: false }, listener);
      w.on("error", () => { w.close(); if (inner === w) { inner = null; arm(); } }); // Windows: EPERM when it is deleted
      return w;
    } catch (e) { log("cannot watch " + target + ": " + e.message); return null; }
  }
  function arm() { // -> true if dir is not the one that was being watched
    const now = identity();
    if (closed || now === seen && (inner || !now)) return false;
    inner?.close();
    seen = now;
    inner = now ? open(dir, () => { arm(); fire(); }) : null;
    return true;
  }
  arm();
  const parent = path.dirname(dir);
  outer = open(parent, (_e, name) => {
    // Windows: a watch on a deleted directory reports without end, so it is closed
    if (!fs.existsSync(parent)) outer.close();
    if ((!name || name === path.basename(dir)) && arm()) fire();
  });
  return { close() { closed = true; clearTimeout(timer); inner?.close(); outer?.close(); } };
}

module.exports = { load, remove, watch, isMap, slug };
