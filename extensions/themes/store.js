"use strict";
// Config, theme loading, "extends" and validation. "extends" is ported from claude-desktop-extra
// (patches/core/add_feature_custom_themes.nim), MIT License.
const fs = require("fs");
const path = require("path");
const colors = require("./colors");

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const INHERIT = ["chatFont", "spinner", "backdrop", "customCss", "messageStyle"];
const MAX_DEPTH = 8;
const log = (msg) => console.log("[cdx themes] " + msg);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const RESERVED = ["own", "added"]; // the user's own sources: no repo may take these ids
const defaults = () => ({ active: "", previous: "", favorites: [], backdrop: "", animations: true, frostPanel: false, frostField: false, overlay: "",
  cssApproved: {}, cssDeclined: {}, on: { claude: true, tinted: false, noctalia: false }, repos: [] });

function readConfig(file) {
  const cfg = defaults();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!isObj(raw)) throw new Error("not an object");
  } catch (e) {
    if (e.code !== "ENOENT") log("ignoring " + file + ": " + e.message);
    return cfg;
  }
  for (const [k, d] of Object.entries(cfg)) {
    const v = raw[k];
    if (isObj(d)) cfg[k] = { ...d, ...(isObj(v) ? v : {}) };
    else if (Array.isArray(d) ? Array.isArray(v) : typeof v === typeof d) cfg[k] = v;
  }
  // a repo's id names a folder, so it is checked like any other name
  cfg.repos = cfg.repos.filter((r) => isObj(r) && typeof r.id === "string" && NAME_RE.test(r.id) && !(r.id in defaults().on) && !RESERVED.includes(r.id) && typeof r.url === "string" && typeof r.title === "string");
  return cfg;
}

function writeConfig(file, cfg) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(cfg, null, 2));
  fs.renameSync(file + ".tmp", file);
}

// Validation: every string that can reach CSS or markup is checked, not only customCss.
const META = new Set(["name", "title", "description", "version", "author", "repository", "info", "changelog", "tags", "category"]);
const TAGS = new Set(("svg g defs path rect circle ellipse line polyline polygon text tspan textpath title desc lineargradient radialgradient stop " +
  "pattern mask clippath use symbol marker filter style animate animatetransform animatemotion mpath set image").split(" "));
const SAFE_HREF = /^(#|data:image\/(png|jpe?g|gif|webp)[;,])/i;

const cssEscapes = (s) => s.replace(/\\([0-9a-f]{1,6})\s?|\\(\r\n|[\n\f\r])|\\(.)/gi,
  (_, hex, nl, ch) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : nl ? "" : ch);

function cssProblem(text) {
  const s = cssEscapes(text);
  if (/@import/i.test(s)) return "@import";
  if (/url\(\s*(?!["']?\s*(data:|#))/i.test(s)) return "a remote url()";
  // image-set() and friends take a bare string. data: URLs hold their own quoted namespaces, so drop them first.
  const rest = s.replace(/url\(\s*(["'])\s*data:(?:(?!\1)[\s\S])*\1/gi, "");
  if (/["']\s*(https?:|[\\/]{2})/i.test(rest)) return "a remote address";
  return null;
}

// A <style> in an SVG applies to the whole page. css.js holds it to the backdrop by putting a selector in front
// of each rule, so only what that reliably holds is let through. Read on the text as written, as css.js reads it.
const HELD_AT = /@(?!(keyframes\s+[A-Za-z_][\w-]*|media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\))\s*\{)/;
function styleProblem(text) {
  let problem = null;
  // bare <style> with plain text inside: no tags, comments or character references for the parser to read differently
  const rest = text.replace(/<style>([^<&]*)<\/style>/g, (_, css) => {
    if (HELD_AT.test(css)) problem = "an at-rule in a style";
    else if (/["'\\]|\/\*/.test(css)) problem = "a quote, escape or comment in a style";
    // a selector that starts with a sibling combinator reaches past the backdrop
    else if ([...css.matchAll(/([^{};]*)\{/g)].some(([, sel]) => sel.split(",").some((x) => /^\s*[~+|]/.test(x)))) problem = "a selector that cannot be scoped";
    return "";
  });
  return problem || (/<\/?style|<[!?]/i.test(rest) ? "a style or comment that cannot be scoped" : null);
}

function markupProblem(text) {
  const s = text.replace(/&#(x[0-9a-f]+|\d+);?/gi, (_, n) => String.fromCodePoint(Math.min(n[0] === "x" || n[0] === "X" ? parseInt(n.slice(1), 16) : +n, 0x10ffff)))
    .replace(/\sxmlns(:\w+)?\s*=\s*(["'])http:\/\/www\.w3\.org\/[^"']*\2/gi, "");
  if (/&(?!(amp|lt|gt|quot|apos|nbsp);)[a-z]+;/i.test(s)) return "a named character reference";
  for (const [, tag] of s.matchAll(/<\/?\s*([a-z][^\s/>]*)/gi)) if (!TAGS.has(tag.toLowerCase())) return "a <" + tag + "> element";
  if (/[\s/"'`]on[a-z]+\s*=/i.test(s)) return "an event handler";
  if (/attributeName\s*=\s*["']?\s*(on|(xlink:)?href)/i.test(s)) return "an animated link or handler";
  for (const [, v] of s.matchAll(/(?:href|src)\s*=\s*["']?\s*([^"'\s>]*)/gi)) if (!SAFE_HREF.test(v)) return "a remote or script link";
  return styleProblem(text) || cssProblem(s);
}

// ---------- message styles ----------
const STYLE_KEYS = ["background", "color", "radius", "border", "shadow", "fontStyle", "fontWeight"];
const SIDES = ["user", "claude"];

// Each string is one CSS value in css.js: no way out of the declaration, no quotes, nothing that loads anything.
function styleShapeProblem(style) {
  if (!isObj(style)) return "messageStyle is not an object";
  for (const [who, s] of Object.entries(style)) {
    if (!SIDES.includes(who) || !isObj(s)) return "messageStyle has " + who + ", not user or claude styles";
    for (const [k, v] of Object.entries(s)) {
      if (!STYLE_KEYS.includes(k)) return "messageStyle has " + k;
      let open = 0;
      for (const c of typeof v === "string" ? v : "") if (c === "(") open++; else if (c === ")" && --open < 0) break;
      if (typeof v !== "string" || !/^[\w\s#.,%()+-]*(\/[\w\s#.,%()+-]*)?$/.test(v) || open || /url\s*\(/i.test(v)) return "messageStyle " + k + " is not a plain value";
    }
  }
  return null;
}

function hexOf(value) { // "#rrggbb" or "H S% L%" -> "#rrggbb"; anything else -> undefined
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const m = /^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/.exec(String(value));
  if (!m) return undefined;
  const l = m[3] / 100, a = (m[2] / 100) * Math.min(l, 1 - l);
  return "#" + [0, 8, 4].map((n) => { const k = (n + m[1] / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }).join("");
}
function contrast(a, b) {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .reduce((s, c, i) => s + (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Why a style would hide a message's text, or null. A side that changes no color leaves Claude's own pair.
function unreadable(theme) {
  for (const m of ["light", "dark"]) {
    const mode = (theme.light || theme.dark ? theme[m] || theme.light || theme.dark : theme) || {};
    // a few-color mode that is not expanded yet is read as written, so that checking it does not expand it
    const written = Object.getOwnPropertyDescriptor(theme, m)?.get ? unexpanded.get(theme)[m] || unexpanded.get(theme)[m === "light" ? "dark" : "light"] : mode;
    const color = (name, few) => hexOf(written.overrides?.[name] ?? written[name] ?? written[few]);
    for (const who of SIDES) {
      const s = { ...theme.messageStyle?.[who], ...written.messageStyle?.[who] };
      if (s.background === undefined && s.color === undefined) continue;
      for (const k of ["background", "color"]) if (s[k] !== undefined && !/^#[0-9a-f]{6}$/i.test(s[k])) return "messageStyle " + k + " is not a #rrggbb color";
      const bg = s.background ?? color("--bg-100", "surface"), fg = s.color ?? color("--text-000", "text");
      if (!bg || !fg) return "messageStyle needs both color and background, or the theme's own colors";
      if (contrast(fg, bg) < 4.5) return "messageStyle for " + who + " is hard to read in " + m + " mode";
    }
  }
  return null;
}

// own: the user's own theme, which may be as faint as they like
function validate(theme, { own = false } = {}) { // -> reason it is refused, or null
  if (!isObj(theme)) return "not a theme object";
  let reason = null;
  (function walk(v, key, depth) {
    if (reason) return;
    if (depth > 8) { reason = "nested too deeply"; return; }
    // a color and a font are pasted into the stylesheet as they are: they must not end their declaration
    if (key.startsWith("--") && !/^--[\w-]+$/.test(key)) { reason = "a bad variable name"; return; }
    if (key === "messageStyle") { reason = styleShapeProblem(v); return; }
    if (typeof v === "string") {
      if ((key.startsWith("--") || key === "chatFont") && /[{};]|\/\*/.test(v)) { reason = key + " is more than one value"; return; }
      const p = /svg$/i.test(key) || v.includes("<") && !/css$/i.test(key) ? markupProblem(v) : cssProblem(v);
      if (p) reason = key + " has " + p;
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key, depth + 1));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (depth || !META.has(k)) walk(x, k, depth + 1); }
  })(theme, "theme", 0);
  return reason || (own ? null : unreadable(theme));
}

// A few-color mode is expanded when first read (it needs colors.ready()): that takes about 15 ms, and the
// sources hold hundreds of themes. Its colors are checked now, so a bad theme is still skipped at load.
const FEW = ["surface", "text", "accent", "pro", "danger", "success", "warning"];
const unexpanded = new WeakMap(); // theme -> {light, dark} as written

function checkColors(mode) {
  for (const k of FEW) if (mode[k] !== undefined && !/^#[0-9a-f]{6}$/i.test(mode[k])) throw new Error(k + " is not a #rrggbb color");
}

function lazy(theme, adjust) {
  const given = {};
  for (const m of ["light", "dark"]) {
    const few = theme[m];
    if (!colors.isFew(few)) continue;
    checkColors(few);
    given[m] = few;
    let out;
    const expand = () => Object.assign(colors.expand(few, { adjust }), few.messageStyle && { messageStyle: few.messageStyle });
    Object.defineProperty(theme, m, { enumerable: true, get: () => out || (out = expand()) });
  }
  if (given.light || given.dark) unexpanded.set(theme, given);
}

// Checks a theme and readies it for use, in place. Throws the reason it is refused.
function prepare(theme, { adjust = true, own = false } = {}) {
  const reason = validate(theme, { own });
  if (reason) throw new Error(reason);
  // a hidden theme may be an overlay, whose colors need no surface or text
  if (theme.hidden) for (const m of [theme, theme.light, theme.dark]) if (isObj(m)) checkColors(m);
  for (const m of [theme, theme.light, theme.dark]) if (isObj(m) && !colors.isFew(m)) Object.assign(m, colors.hslVars(m));
  lazy(theme, adjust);
  return theme;
}

// The colors of a theme that needs no expanding to be listed: {light, dark}, else null.
function fewColors(theme) {
  const given = unexpanded.get(theme);
  if (!given || theme.extends) return null;
  const other = (m) => Object.getOwnPropertyDescriptor(theme, m)?.value;
  if (other("light") || other("dark")) return null; // the other mode is a full variable map
  return { light: given.light || given.dark, dark: given.dark || given.light };
}

function loadThemes(rootDir) { // rootDir/<source>/<name>/theme.json -> Map "source/name" -> theme
  const themes = new Map();
  const dirs = (d) => {
    try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && NAME_RE.test(e.name)).map((e) => e.name).sort(); }
    catch { return []; }
  };
  for (const source of dirs(rootDir)) for (const name of dirs(path.join(rootDir, source))) {
    const id = source + "/" + name;
    try {
      const theme = JSON.parse(fs.readFileSync(path.join(rootDir, source, name, "theme.json"), "utf8"));
      themes.set(id, prepare(theme));
    } catch (e) { log("skipping theme " + id + ": " + e.message); }
  }
  return themes;
}

const isVarMap = (o) => isObj(o) && Object.keys(o).some((k) => k.startsWith("--"));

// Dual variant: use each, one mirroring into the other. Flat var map (legacy): the same for both.
function variants(t) {
  if (!isObj(t)) return null;
  if (t.light || t.dark) return { light: t.light || t.dark, dark: t.dark || t.light };
  return isVarMap(t) ? { light: t, dark: t } : null;
}

// The child's own contribution: a missing mode adds nothing, so the base shows through.
function ownVariants(t) {
  if (t.light || t.dark) return { light: t.light || {}, dark: t.dark || {} };
  return isVarMap(t) ? { light: t, dark: t } : { light: {}, dark: {} };
}

// A plain name in "extends" looks in the theme's own source, then ours.
function baseId(ext, id, themes) {
  if (ext.includes("/")) return ext;
  const own = id.split("/")[0] + "/" + ext;
  return themes.has(own) && own !== id ? own : "claude/" + ext;
}

function effective(id, themes, seen) {
  const theme = themes.get(id);
  if (!isObj(theme) || typeof theme.extends !== "string" || !theme.extends) return theme;
  seen.add(id);
  const next = baseId(theme.extends, id, themes);
  let base = null;
  if (seen.has(next)) log(id + " extends " + next + ", already in its chain; ignoring the base");
  else if (seen.size > MAX_DEPTH) log(id + " extends " + next + ": chain deeper than " + MAX_DEPTH + "; ignoring the base");
  else if (!themes.has(next)) log(id + " extends unknown theme " + theme.extends + "; ignoring the base");
  else base = effective(next, themes, seen);
  const out = { ...theme };
  delete out.extends;
  if (!base) return out; // as if "extends" were not there
  for (const k of Object.keys(out)) if (k.startsWith("--")) delete out[k];
  for (const k of INHERIT) if (out[k] === undefined && base[k] !== undefined) out[k] = base[k];
  const bv = variants(base) || { light: {}, dark: {} }, cv = ownVariants(theme);
  out.light = { ...bv.light, ...cv.light };
  out.dark = { ...bv.dark, ...cv.dark };
  return out;
}

function withoutStyle(theme) {
  const { messageStyle, ...out } = theme;
  for (const m of ["light", "dark"]) if (out[m]) { const { messageStyle: _, ...mode } = out[m]; out[m] = mode; }
  return out;
}

// "extends" can put a base's message style over a child's colors: only the merged result shows whether it reads.
function resolve(id, themes) {
  if (!themes.has(id)) return null;
  const out = effective(id, themes, new Set());
  return out !== themes.get(id) && !id.startsWith("own/") && unreadable(out) ? withoutStyle(out) : out;
}

// The overlay's colors over the theme, per mode. Everything that is not a color stays the theme's.
function overlay(theme, over) {
  const base = over && variants(theme);
  if (!base) return theme;
  const given = unexpanded.get(over) || {}; // what was written, not the whole palette expanded from it
  const pick = (m) => Object.fromEntries(Object.entries(isObj(m) ? m : {}).filter(([k]) => k.startsWith("--") || FEW.includes(k)));
  const mode = (m) => colors.overlay(base[m], { ...pick(over), ...pick(given[m] || over[m]) }, m === "dark");
  const out = { ...theme, light: mode("light"), dark: mode("dark") };
  // wallpaper colors must not hide the messages of a theme that could be read without them
  return !unreadable(theme) && unreadable(out) ? withoutStyle(out) : out;
}

module.exports = { readConfig, writeConfig, loadThemes, resolve, overlay, validate, prepare, variants, fewColors, RESERVED };
