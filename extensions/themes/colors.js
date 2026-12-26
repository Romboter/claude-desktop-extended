"use strict";
// A theme mode that gives a few colors (surface, text, accent, ...) becomes the variables the full themes carry.
// make-colors.mjs (Anthropic's, see NOTICE) lays out the ramps; the table picks a stop for each variable.
let makeColors = null;
const ready = () => import("./make-colors.mjs").then((m) => { makeColors = m.makeColors; });
const isFew = (m) => !!m && typeof m === "object" && m.surface !== undefined && m.text !== undefined;

// variable: [light stop, dark stop]. "gN" is gray-N, "xN" is role x (accent, pro, danger, success, warning) at N.
// In light mode gray-20 is the surface; in dark mode gray-900 is.
const TABLE = {
  "bg-000": ["g0", "g850"], "bg-100": ["g20", "g900"],
  "text-000": ["g900", "g50"], "text-100": ["g900", "g50"], "text-200": ["g750", "g150"], "text-300": ["g750", "g150"],
  "text-400": ["g650", "g300"], "text-500": ["g650", "g300"],
  "accent-brand": ["accent450", "accent250"], "accent-000": ["accent600", "accent300"], "accent-100": ["accent450", "accent250"],
  "accent-200": ["accent450", "accent250"], "accent-900": ["accent50", "accent800"],
  "accent-pro-000": ["pro600", "pro250"], "accent-pro-100": ["pro450", "pro300"], "accent-pro-200": ["pro450", "pro300"],
  "accent-pro-900": ["pro100", "pro800"],
  "brand-000": ["accent450", "accent250"], "brand-100": ["accent450", "accent250"], "brand-200": ["accent450", "accent250"],
  "border-100": ["g700", "g250"], "border-200": ["g700", "g250"], "border-300": ["g700", "g250"], "border-400": ["g700", "g250"],
  "danger-000": ["danger600", "danger250"], "danger-100": ["danger450", "danger300"], "danger-200": ["danger600", "danger400"],
  "danger-900": ["danger100", "danger800"],
  "success-000": ["success600", "success250"], "success-100": ["success450", "success250"], "success-200": ["success700", "success400"],
  "success-900": ["success100", "success800"],
  "warning-000": ["warning600", "warning200"], "warning-100": ["warning300", "warning250"], "warning-200": ["warning700", "warning300"],
  "warning-900": ["warning100", "warning800"],
  "oncolor-100": ["g0", "g900"], "oncolor-200": ["g0", "g900"], "oncolor-300": ["g0", "g900"],
};
// Dark mode has no gray beyond the surface, so the deeper backgrounds are the surface toward black.
// Light mode steps down the ramp. [light stop, how much of the surface stays in dark]
const DEEPER = { "bg-200": ["g40", 0.92], "bg-300": ["g60", 0.85], "bg-400": ["g80", 0.73], "bg-500": ["g150", 0.6] };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(rgb(a).map((x, i) => x * t + rgb(b)[i] * (1 - t)));
const lum = (hex) => rgb(hex).map((c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Text under 4.5:1 on a page background steps toward black or white, whichever can get further.
function readable(color, grounds) {
  const worst = (c) => Math.min(...grounds.map((g) => ratio(c, g)));
  const end = worst("#000000") > worst("#ffffff") ? "#000000" : "#ffffff";
  let out = color;
  for (let t = 0.95; worst(out) < 4.5 && t >= 0; t -= 0.05) out = mix(color, end, t);
  return out;
}

function hsl(hex) {
  const [r, g, b] = rgb(hex).map((x) => x / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `${+(h * 60).toFixed(1)} ${+(d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0).toFixed(1)}% ${+(l * 100).toFixed(1)}%`;
}

// "#rrggbb" in a color variable is written the way the app reads it. --claude-* stays hex.
const hslVars = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) =>
  [k, k.startsWith("--") && !k.startsWith("--claude-") && /^#[0-9a-f]{6}$/i.test(v) ? hsl(v) : v]));

// The colors say which way the ramp runs, not the slot they sit in: a scheme with one palette serves both modes.
function expand(mode, { adjust = true } = {}) { // adjust: false leaves faint text as written. Throws on a color it can't use
  const dark = lum(mode.text) > lum(mode.surface), side = dark ? "dark" : "light", roles = {};
  for (const k of ["accent", "danger", "success", "warning", "pro"]) if (mode[k] !== undefined) roles[k] = mode[k];
  const { theme } = makeColors({ label: "t", only: side, [side]: { gray: { anchors: { "surface-0": mode.surface, "text-primary": mode.text } }, roles } });
  const inputs = theme.inputs[side];
  const at = (stop) => {
    const [, role, n] = /^([a-z]+)(\d+)$/.exec(stop);
    return inputs[role === "g" ? "gray-" + n : "role-" + role + "-" + n];
  };
  const hex = {};
  for (const [k, stops] of Object.entries(TABLE)) hex[k] = at(stops[dark ? 1 : 0]);
  for (const [k, [stop, keep]] of Object.entries(DEEPER)) hex[k] = dark ? mix(hex["bg-100"], "#000000", keep) : at(stop);
  const grounds = [hex["bg-000"], hex["bg-100"], hex["bg-200"]];
  for (const k of Object.keys(hex)) if (adjust && k.startsWith("text-")) hex[k] = readable(hex[k], grounds);
  hex["brand-900"] = "#000000";
  Object.assign(hex, { "pictogram-100": hex["text-000"], "pictogram-200": hex["text-200"], "pictogram-300": hex["text-400"], "pictogram-400": hex["bg-300"] });

  const out = {};
  for (const [k, v] of Object.entries(hex)) out["--" + k] = hsl(v);
  const brand = hex["accent-brand"];
  for (const [k, v] of Object.entries({
    "accent-clay": brand, "foreground-color": hex["text-000"], "background-color": hex["bg-100"], "secondary-color": hex["text-400"],
    border: brand + "18", "border-300": brand + "30", "border-300-more": brand + "55",
    "text-100": hex["text-000"], "text-200": hex["text-200"], "text-400": hex["text-400"], "text-500": hex["text-400"],
    "description-text": hex["text-200"],
  })) out["--claude-" + k] = v;
  return Object.assign(out, hslVars(mode.overrides || {}));
}

// ---------- overlay ----------
// A few colors laid over a finished theme (wallpaper colors). Each color moves only the variables that belong to it.
const NEUTRAL = /^--(bg|text|border|pictogram|oncolor)-|^--claude-(foreground|background|secondary|text|description)/;
const OWNS = {
  surface: NEUTRAL, text: NEUTRAL, accent: /^--accent-(?!pro)|^--brand-|^--claude-(accent|border)/, pro: /^--accent-pro-/,
  danger: /^--danger-/, success: /^--success-/, warning: /^--warning-/,
};
const FROM = { surface: "--bg-100", text: "--text-000", accent: "--accent-brand", pro: "--accent-pro-100",
  danger: "--danger-100", success: "--success-100", warning: "--warning-100" };

function hexOf(value) { // "H S% L%" -> "#rrggbb"; anything else -> undefined
  const m = /^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/.exec(String(value));
  if (!m) return undefined;
  const h = +m[1], s = m[2] / 100, l = m[3] / 100, a = s * Math.min(l, 1 - l);
  return toHex([0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }));
}

// partial: any of surface, text, accent, pro, danger, success, warning as #rrggbb, and --vars. dark is the mode
// vars are for, used only when they give no surface or text to build on.
function overlay(vars, partial, dark) {
  const out = { ...vars }, named = Object.keys(OWNS).filter((k) => partial[k] !== undefined);
  if (named.length) {
    const mode = {};
    for (const [k, v] of Object.entries(FROM)) {
      const color = partial[k] ?? hexOf(vars[v]);
      if (color) mode[k] = color;
    }
    mode.surface ??= dark ? "#262624" : "#faf9f5";
    mode.text ??= dark ? "#faf9f5" : "#141413";
    const full = expand(mode, { adjust: false });
    for (const [k, v] of Object.entries(full)) if (named.some((n) => OWNS[n].test(k))) out[k] = v;
  }
  const own = Object.entries(partial).filter(([k]) => k.startsWith("--"));
  return Object.assign(out, hslVars(Object.fromEntries(own)));
}

module.exports = { ready, isFew, expand, hslVars, overlay };
