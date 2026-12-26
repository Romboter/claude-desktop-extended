"use strict";
// css.js builds the same stylesheet as the fork (golden files made from the fork's own functions).
const assert = require("node:assert"), fs = require("fs"), path = require("path");
const css = require("../extensions/themes/css");
const dir = path.join(__dirname, "fixtures", "themes");
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
const load = (n) => JSON.parse(read(n + ".json"));
const on = { dark: false, animations: true };

for (const n of ["gta-vi", "catppuccin-mocha"]) {
  const out = css.build(load(n), on);
  assert.strictEqual(out.css, read(n + ".css"), n);
  assert.strictEqual(css.build(load(n), { ...on, dark: true }).css, read(n + ".dark.css"), n + " dark");
  assert.match(out.chrome.light, /^#[0-9a-f]{6}$/);
  assert.match(out.chrome.dark, /^#[0-9a-f]{6}$/);
  assert.match(out.chrome.darkText, /^#[0-9a-f]{6}$/);
}

const gta = load("gta-vi");
assert(!/animation:none!important\}\[/.test(css.build(gta, on).css));
const still = css.build(gta, { ...on, animations: false });
assert.match(still.css, /\[data-engine-backdrop\] \*\{animation:none!important\}/);
assert.strictEqual(still.spinner.animation, undefined);
assert.strictEqual(still.spinner.paths2, undefined);
assert.strictEqual(gta.spinner.animation, "flip", "the theme itself is untouched");

assert.strictEqual(css.build(gta, on).backdrop.id, "gta-vi");
assert.strictEqual(css.build(gta, { ...on, backdrop: "off" }).backdrop, null);
assert.strictEqual(css.build(gta, { ...on, dark: true, backdrop: "aurora" }).backdrop.id, "aurora");
assert.strictEqual(css.build(gta, { ...on, backdrop: "no-such-scene" }).backdrop.id, "gta-vi");

const frost = (o) => css.build(gta, { ...on, ...o }).css;
assert(!frost({}).includes("ChatComposerChin]{background:transparent!important;box-shadow:none!important}.dframe-root [data-chat-input-container] [data-cds=ChatComposer]{"));
assert.match(frost({ frostPanel: true }), /border-radius:var\(--cds-radius-composer/);
assert.doesNotMatch(frost({ frostField: true }), /border-radius:var\(--cds-radius-composer/);
assert.match(frost({ frostField: true }), /saturate\(1\.2\)!important;-webkit-backdrop-filter:blur\(var\(--engine-glass-blur,20px\)\)/);
assert(frost({ frostField: true }).includes("[data-cds-part=composer-card]):has([data-cds=ChatComposerEditor]){background:color-mix"));
// the composer of current app builds (Chat and Code), not only the older Chat one
assert(frost({ frostPanel: true }).includes(":is([data-chat-input-container],[data-code-composer-column]) [data-cds=ChatComposer]{border-radius"));

// ---------- message styles ----------
{
  const USER = "[data-cds=UserMessage] .cds-message-bubble", CLAUDE = "[data-cds=AssistantMessage] [data-cds=Prose]";
  const plain = load("catppuccin-mocha");
  const styled = (messageStyle, dark) => ({ ...plain, messageStyle, ...(dark && { dark: { ...plain.dark, messageStyle: dark } }) });
  const sheet = (t) => css.build(t, on).css;
  const one = sheet(styled({ user: { background: "#222222", radius: "4px" } }));
  for (const m of ["light", "dark"]) assert(one.includes("[data-mode=" + m + "] " + USER + "{background:#222222!important;border-radius:4px!important}"), m);
  assert(!one.includes(CLAUDE));
  const two = sheet(styled({ user: { background: "#222222", radius: "4px" } }, { user: { background: "#333333" } }));
  assert(two.includes("[data-mode=light] " + USER + "{background:#222222!important;"));
  assert(two.includes("[data-mode=dark] " + USER + "{background:#333333!important;border-radius:4px!important}"));
  const all = sheet(styled({ claude: { color: "#eeeeee", background: "#111111", border: "1px solid #ff0000", shadow: "0 0 4px rgba(0,0,0,0.5)", fontStyle: "italic", fontWeight: "600" } }));
  const rule = all.split("[data-mode=light] " + CLAUDE + "{")[1].split("}")[0];
  for (const d of ["color:#eeeeee", "border:1px solid #ff0000", "box-shadow:0 0 4px rgba(0,0,0,0.5)", "font-style:italic", "font-weight:600", "padding:"]) assert(rule.includes(d), d);
  assert(all.includes(CLAUDE + " :is(p,li,"), "text in the message takes the color too");
  assert(/:is\([^)]*,a\)\{color:#eeeeee/.test(all), "links too: the accent can vanish on a bubble color");
  // before the theme's own CSS, so that can still change it
  const own = sheet({ ...styled({ user: { radius: "4px" } }), customCss: ".mine{}" });
  assert(own.indexOf(USER) < own.indexOf(".mine{}"));
}

assert.strictEqual(css.hslHex("0 0% 100%"), "#ffffff");
assert.strictEqual(css.scenes().find((s) => s.id === "aurora").id, "aurora");
// A scene's <style> is global in the page: ".flex" or "path{...}" in one restyles the app's own elements.
for (const { id } of css.scenes()) for (const dark of [false, true]) {
  const bd = css.build({ ...gta, backdrop: { scene: id } }, { ...on, dark }).backdrop;
  if (!bd) continue; // drawn for the other mode only
  for (const svg of [bd.svg, bd.lightSvg, bd.darkSvg]) {
    // keyframe names are global too ("pulse" is also the app's), and a renamed one must still be referenced
    const frames = [...String(svg || "").matchAll(/@keyframes\s+([\w-]+)/g)].map((x) => x[1]);
    for (const n of frames) assert(n.startsWith("cdbk-"), id + " keyframes " + n);
    for (const x of String(svg || "").matchAll(/animation(?:-name)?\s*:([^;}"]*)/g)) {
      for (const w of x[1].match(/(?<![\w.-])[a-zA-Z_][\w-]*(?![\w(-])/g) || []) assert(!frames.includes("cdbk-" + w), id + " still animates " + w);
    }
    for (const style of String(svg || "").match(/<style[^>]*>[\s\S]*?<\/style>/g) || []) {
      const rules = style.replace(/<\/?style[^>]*>|\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "");
      for (const sel of (rules.match(/[^{}]+(?=\{)/g) || []).map((x) => x.trim()).filter((x) => x && x[0] !== "@")) {
        for (const part of sel.split(",")) assert(part.trim().startsWith("[data-engine-backdrop] "), id + ": " + sel);
      }
    }
  }
}

// a scene with one drawing is off in the other mode; one with both, or a theme's own SVG, shows in both
const shows = (backdrop, dark) => !!css.build({ ...gta, backdrop }, { ...on, dark }).backdrop;
assert.deepStrictEqual([false, true].map((d) => shows({ scene: "aurora" }, d)), [false, true]);
assert.deepStrictEqual([false, true].map((d) => shows({ scene: "koi-mosaic" }, d)), [true, false]);
assert.deepStrictEqual([false, true].map((d) => shows({ scene: "gta-vi" }, d)), [true, true]);
assert.deepStrictEqual([false, true].map((d) => shows({ svg: "<svg/>" }, d)), [true, true]);
// what counts is the drawing on screen: nord puts a dark one in its light slot, latte pairs two that fit
assert(!shows({ scene: "snow-pines", lightScene: "snow-pines", darkScene: "snow-pines" }, false));
assert(shows({ scene: "paper-garden", lightScene: "paper-garden", darkScene: "paper-garden-kraft" }, true));
assert.strictEqual(css.build(gta, { ...on, backdrop: "aurora" }).backdrop, null); // a pinned scene too

// twin scenes are one backdrop: whichever is named, by a theme or pinned, the one drawn for the mode shows
const scenesById = globalThis.__cdbBackdropScenes;
const PAIRS = [["honu-lagoon", "night-reef"], ["halftone-dawn", "halftone-dusk"], ["plotter-tide", "plotter-tide-night"], ["dither-dunes", "dither-dunes-night"], ["paper-garden", "paper-garden-kraft"]];
for (const [light, dark] of PAIRS) for (const named of [light, dark]) for (const mode of [false, true]) {
  const want = mode ? dark : light, at = named + (mode ? " in dark" : " in light");
  for (const built of [css.build({ ...gta, backdrop: named }, { ...on, dark: mode }), css.build({ ...gta, backdrop: { scene: named } }, { ...on, dark: mode }), css.build(gta, { ...on, dark: mode, backdrop: named })]) {
    assert(built.backdrop, at);
    assert.strictEqual(built.backdrop.id, want, at);
    assert.deepStrictEqual(built.backdrop.glass, scenesById.get(want).glass, at);
    assert.strictEqual(built.backdrop.svg.length > 0 && !built.backdrop.lightSvg && !built.backdrop.darkSvg, true, at);
  }
}
// a theme's own glass stays
assert.strictEqual(css.build({ ...gta, backdrop: { scene: "paper-garden", glass: { blur: 3 } } }, { ...on, dark: true }).backdrop.glass.blur, 3);

const list = css.scenes();
assert.strictEqual(list.length, 45);
assert.deepStrictEqual(["light", "dark", "both"].map((m) => list.filter((s) => s.mode === m).length), [1, 9, 35]);
assert.deepStrictEqual(list.filter((s) => s.twin).map((s) => [s.id, s.twin, s.title]), [
  ["honu-lagoon", "night-reef", "Honu Lagoon / Night Reef"], ["halftone-dawn", "halftone-dusk", "Halftone Dawn"],
  ["plotter-tide", "plotter-tide-night", "Plotter Tide"], ["dither-dunes", "dither-dunes-night", "Dither Dunes"], ["paper-garden", "paper-garden-kraft", "Paper Garden"]]);

// what would apply but draws nothing in this mode is named
const hidden = (theme, opts) => css.hiddenBackdrop(theme, { ...on, ...opts });
assert.deepStrictEqual(hidden(gta, { dark: false, backdrop: "aurora" }), { title: "Aurora", mode: "dark" });
assert.deepStrictEqual(hidden({ ...gta, backdrop: "koi-mosaic" }, { dark: true }), { title: "Koi Mosaic", mode: "light" });
for (const x of [hidden(gta, { dark: true, backdrop: "aurora" }), hidden(gta, { dark: false }), hidden(gta, { dark: false, backdrop: "off" }),
  hidden({ ...gta, backdrop: "paper-garden" }, { dark: true }), hidden(null, { dark: false, backdrop: "aurora" })]) assert.strictEqual(x, null);

console.log("themes css ok");
