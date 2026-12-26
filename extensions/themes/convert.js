"use strict";
// base16/base24 (tinted-theming) and Noctalia palette files to few-color themes.
const log = (msg) => console.log("[cdx themes] " + msg);

// our key: [base16 key, Noctalia path, required]
const COLORS = {
  surface: ["base00", "surface", true],
  text: ["base05", "on_surface", true],
  accent: ["base0D", "primary", true],
  pro: ["base0E", "tertiary"],
  danger: ["base08", "error"],
  success: ["base0B", "terminal.normal.green"],
  warning: ["base0A", "terminal.normal.yellow"],
};

function mode(pick) { // pick([base16, path]) -> the file's value, or undefined
  const out = {};
  for (const [key, [base, noct, required]] of Object.entries(COLORS)) {
    const v = pick(base, noct);
    if (v === undefined && !required) continue;
    const hex = /^#?([0-9a-f]{6})$/i.exec(v);
    if (!hex) throw new Error(key + " color is " + (v === undefined ? "missing" : "not #rrggbb"));
    out[key] = "#" + hex[1].toLowerCase();
  }
  return out;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 60);

// ponytail: not a YAML parser. Reads top-level "key: value" lines and the indented ones under "palette:".
function parseBase16(text) {
  const out = { name: "", author: "", variant: "", palette: {} };
  let inPalette = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\s*)(\w+):\s*(?:"([^"]*)"|'([^']*)'|(#?[^\s#]*))/.exec(line);
    if (!m) continue;
    const [, indent, key] = m, value = m[3] ?? m[4] ?? m[5];
    if (!indent) {
      inPalette = key === "palette";
      if (key === "name" || key === "author" || key === "variant") out[key] = value;
    } else if (inPalette) out.palette[key] = value;
  }
  return out;
}

// files: [{file, text}]. "x-light" pairs with "x-dark" or "x"; the mode may sit mid-name ("g-dark-hard").
function fromBase16(files) {
  const groups = new Map();
  for (const { file, text } of files) {
    try {
      const s = parseBase16(text);
      const colors = mode((base) => s.palette[base]);
      const stem = file.replace(/^.*\//, "").replace(/\.ya?ml$/i, "");
      const key = file.slice(0, file.lastIndexOf("/") + 1) + stem.replace(/-(light|dark)(?=-|$)/i, "");
      const variant = s.variant || (/-light(-|$)/i.test(stem) ? "light" : "dark");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ stem, variant, colors, title: s.name || stem, author: s.author });
    } catch (e) { log("skipping scheme " + file + ": " + e.message); }
  }

  const names = new Set(), themes = [];
  const add = (name, title, author, light, dark) => {
    const base = slug(name);
    if (!base) return log("skipping scheme " + name + ": no usable name");
    let unique = base;
    for (let n = 2; names.has(unique); n++) unique = base + "-" + n;
    names.add(unique);
    themes.push({ name: unique, title, author, version: "", light, dark });
  };
  for (const [key, list] of groups) {
    const light = list.find((s) => s.variant === "light"), dark = list.find((s) => s.variant === "dark");
    if (list.length === 2 && light && dark) {
      const title = dark.title.replace(/\s*\(?\bdark\b\)?/i, "").trim() || dark.title;
      add(key.replace(/^.*\//, ""), title, dark.author, light.colors, dark.colors);
    } else for (const s of list) add(s.stem, s.title, s.author, s.colors, s.colors);
  }
  return themes;
}

// name: the palette's folder name. Throws on a palette we cannot use.
function fromNoctalia(name, json) {
  if (json?.version !== 2) throw new Error("unsupported Noctalia palette version " + json?.version);
  const read = (m) => m && mode((_, path) => path.split(".").reduce((o, k) => o?.[k], m));
  const light = read(json.light), dark = read(json.dark);
  if (!light && !dark) throw new Error("palette has no colors");
  if (!slug(name)) throw new Error("palette has no usable name");
  return { name: slug(name), title: name, author: "", version: "", light: light || dark, dark: dark || light };
}

module.exports = { parseBase16, fromBase16, fromNoctalia };
