// node tests/themes-store.test.js. Config, theme loading, "extends" and what validate() refuses.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const store = require("../extensions/themes/store");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-th-")), f = path.join(tmp, "cfg", "cdx-themes.json");
const logs = [], log = console.log; console.log = (...a) => logs.push(a.join(" "));

// config
const DEF = { active: "", previous: "", favorites: [], backdrop: "", animations: true, frostPanel: false, frostField: false, overlay: "", cssApproved: {}, cssDeclined: {},
  on: { claude: true, tinted: false, noctalia: false }, repos: [] };
assert.deepStrictEqual(store.readConfig(f), DEF);
assert.strictEqual(logs.length, 0, "a missing file is silent");
store.writeConfig(f, { ...DEF, active: "claude/a", favorites: ["claude/b"] });
assert.strictEqual(store.readConfig(f).active, "claude/a");
assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ["cdx-themes.json"]);
fs.writeFileSync(f, "{nope"); assert.strictEqual(store.readConfig(f).active, "");
assert.strictEqual(logs.length, 1);
fs.writeFileSync(f, "null"); assert.deepStrictEqual(store.readConfig(f), DEF);
fs.writeFileSync(f, JSON.stringify({ active: 5, favorites: "x", animations: false }));
assert.deepStrictEqual(store.readConfig(f), { ...DEF, animations: false });

// extends
const m = new Map([["claude/a", { light: { "--bg-000": "0 0% 1%", "--bg-100": "0 0% 2%" }, spinner: { paths: [] } }],
                   ["claude/b", { extends: "a", light: { "--bg-000": "0 0% 9%" } }]]);
const b = store.resolve("claude/b", m);
assert.strictEqual(b.light["--bg-000"], "0 0% 9%");
assert.strictEqual(b.light["--bg-100"], "0 0% 2%");
assert.strictEqual(b.dark["--bg-100"], "0 0% 2%");
assert(b.spinner);
m.set("claude/c", { extends: "c", light: {} }); assert(store.resolve("claude/c", m)); // cycle ignored
assert.strictEqual(store.resolve("claude/zz", m), null);
m.set("mine/d", { extends: "a" }); assert.strictEqual(store.resolve("mine/d", m).light["--bg-100"], "0 0% 2%"); // falls back to ours
m.set("mine/a", { light: { "--bg-100": "own" } }); assert.strictEqual(store.resolve("mine/d", m).light["--bg-100"], "own"); // own source first
m.set("mine/e", { extends: "claude/a" }); assert.strictEqual(store.resolve("mine/e", m).light["--bg-100"], "0 0% 2%");
for (let i = 0; i <= 10; i++) m.set("deep/t" + i, { extends: "t" + (i + 1), light: { ["--v" + i]: "1" } });
assert.strictEqual(Object.keys(store.resolve("deep/t0", m).light).length, 9, "depth limit 8");

// validate
for (const bad of [
  { customCss: "@import 'x';" },
  { customCss: "a{background:url(https://x/y.png)}" },
  { customCss: "a{background:u\\72l(//x/y.png)}" },
  { customCss: "a{background:image-set('https://x/y.png' 1x)}" },
  { customCss: ["a{}", "@\\69mport 'x';"] },
  { light: { customCss: "@import 'x';" } },
  { chatFont: "x}a{background:url(https://x)" },
  { spinner: { paths: [{ d: "M0 0", fill: "url(https://x/#a)" }] } },
  { backdrop: { svg: "<svg><script/></svg>" } },
  { backdrop: { svg: '<svg onload="x()"/>' } },
  { backdrop: { svg: "<svg/onload=x()>" } },
  { backdrop: { darkSvg: "<svg><img src=x></svg>" } },
  { backdrop: { lightSvg: "<svg><foreignObject/></svg>" } },
  { backdrop: { svg: '<svg><image href="https://x/y.png"/></svg>' } },
  { backdrop: { svg: '<svg><a xlink:href="javascript:x()"/></svg>' } },
  { backdrop: { svg: '<svg><rect style="fill:u&#x72;l(//x)"/></svg>' } },
  { backdrop: { svg: '<svg><set attributeName="href" to="#a"/></svg>' } },
  null, [],
]) assert(store.validate(bad), JSON.stringify(bad));
assert.strictEqual(store.validate({ light: {}, customCss: "a{color:red}" }), null);
// a color or font is pasted into the stylesheet, so it cannot carry rules past the custom CSS question
for (const bad of [
  { light: { "--bg-000": "0 0% 0%} body{display:none" } }, { dark: { "--a:0}body{display:none}": "0" } },
  { "--bg-000": "red; --x: 1" }, { chatFont: "serif}*{display:none" }, { light: { chatFont: "x;y" } }, { dark: { "--bg-000": "0 /* " } },
]) assert(store.validate(bad), JSON.stringify(bad));
assert.strictEqual(store.validate({ chatFont: "'Fira Code', monospace", light: { "--bg-000": "0 0% 0% !important", "--x": "color-mix(in srgb, red 5%, blue)" } }), null);
assert.strictEqual(store.validate({
  info: "https://example.com", description: "uses @import",
  customCss: `a{mask:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>");filter:url(#f)}`,
  backdrop: { svg: '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use href="#g"/></svg>' },
}), null);

// a backdrop's <style> applies to the whole page; css.js holds it by prefixing selectors, so what that cannot hold is refused
const svg = (inner) => ({ backdrop: { svg: "<svg>" + inner + "</svg>" } });
const held = [];
for (const css of [
  "@namespace x; body{display:none}", "@charset x; body{display:none}", "@layer a; body{display:none}", "@font-face{font-family:x}",
  "@property --x{syntax:x}", "@media screen{a{}}", "@KEYFRAMES a{}", "@keyframes é{to{opacity:0}}", "@keyframes \"fade\"{to{opacity:0}}",
  "~ *{display:none}", "+ div{display:none}", "a, ~ *{display:none}", "a{ ~ *{display:none}}", "a{ & ~ *{display:none}}",
  "a::after{content:\"/*\"} b{} c::after{content:\"*/\"}", "a\\{ body{}", "/* x */ a{}",
  "a{}&#125; body{display:none}", "&#64;namespace x; body{display:none}",
]) held.push(svg("<style>" + css + "</style>"));
for (const markup of [
  "<STYLE>body{display:none}</STYLE>", "<style media=all>a{}</style>", "<style>body{display:none}</style >", "<style>body{display:none}",
  "<style>a{}<g></g>body{}</style>", "<!--<style>--><style>body{display:none}</style>", "<g data-x=\"<style>\"/><?x ?>",
]) held.push(svg(markup));
assert.deepStrictEqual(held.filter((t) => !store.validate(t)).map((t) => t.backdrop.svg), []);
assert.strictEqual(store.validate(svg("<style>.a > b ~ c, [data-paused] *{x:1}@keyframes k-1 {0%,50%{x:1}to{x:2}}@media (prefers-reduced-motion: reduce){*{animation:none}}</style>")), null);
require("../extensions/themes/scenes");
for (const { id } of globalThis.__cdbBackdropScenes.list()) assert.strictEqual(store.validate({ backdrop: globalThis.__cdbBackdropScenes.get(id) }), null, "shipped scene " + id);

// loading: bad themes are skipped and named
const root = path.join(tmp, "themes");
const put = (rel, text) => { fs.mkdirSync(path.join(root, rel), { recursive: true }); fs.writeFileSync(path.join(root, rel, "theme.json"), text); };
put("claude/ok", '{"light":{}}'); put("claude/broken", "{"); put("claude/evil", '{"customCss":"@import 1;"}'); put("claude/.tmp", "{}");
fs.writeFileSync(path.join(root, "claude", "source.json"), "{}");
logs.length = 0;
assert.deepStrictEqual([...store.loadThemes(root).keys()], ["claude/ok"]);
assert(logs.some((l) => l.includes("claude/broken")) && logs.some((l) => l.includes("claude/evil")));
assert.strictEqual(store.loadThemes(path.join(tmp, "none")).size, 0);

// overlay: colors over a theme, per mode; all else is the theme's. It needs the color helper.
require("../extensions/themes/colors").ready().then(() => {
  const theme = store.prepare({ chatFont: "serif", spinner: { paths: [] }, customCss: ".a{}",
    light: { "--bg-100": "0 0% 90%", "--text-000": "0 0% 10%", "--accent-brand": "10 50% 50%" },
    dark: { "--bg-100": "0 0% 10%", "--text-000": "0 0% 90%", "--accent-brand": "10 50% 50%" } });
  const over = (o) => store.overlay(theme, store.prepare(o, { adjust: false }));
  let out = over({ hidden: true, accent: "#ff0000", customCss: ".evil{}" });
  assert.notStrictEqual(out.dark["--accent-brand"], "10 50% 50%");
  assert.deepStrictEqual([out.dark["--bg-100"], out.dark["--text-000"], out.chatFont, out.spinner, out.customCss],
    ["0 0% 10%", "0 0% 90%", "serif", theme.spinner, ".a{}"]);
  out = over({ hidden: true, light: { accent: "#ff0000" } });
  assert.notStrictEqual(out.light["--accent-brand"], "10 50% 50%");
  assert.deepStrictEqual(out.dark, theme.dark);
  // a mode that gives surface and text still moves only what it names, not a whole expanded palette
  out = over({ hidden: true, light: { surface: "#101010", text: "#eeeeee" }, "--x": "#ffffff" });
  assert.deepStrictEqual([out.light["--accent-brand"], out.light["--x"], out.dark["--x"]], ["10 50% 50%", "0 0% 100%", "0 0% 100%"]);
  assert.strictEqual(store.overlay(theme, null), theme);
  assert.strictEqual(store.overlay(null, theme), null);
  assert.throws(() => store.prepare({ hidden: true, accent: "red" }), /accent is not a #rrggbb color/);
  assert.throws(() => store.prepare({ hidden: true, dark: { surface: "#12" } }), /surface is not/);

  // message styles: one value each, and readable unless the theme is your own
  const dual = (messageStyle) => ({ light: { "--bg-100": "0 0% 100%", "--text-000": "0 0% 0%" }, dark: { "--bg-100": "0 0% 0%", "--text-000": "0 0% 100%" }, messageStyle });
  const why = (t) => store.validate(t);
  assert.strictEqual(why(dual({ user: { radius: "4px", shadow: "0 0 4px rgba(0,0,0,0.5)" }, claude: { fontStyle: "italic" } })), null);
  for (const bad of [{ user: { background: "red;}*{display:none" } }, { user: { background: "url(https://x/y)" } }, { user: { shadow: "0 0 4px rgba(0,0,0" } },
    { user: { display: "none" } }, { user: { radius: 4 } }, { system: {} }, { user: "x" }, "x"]) {
    assert(why(dual(bad)), JSON.stringify(bad));
    assert.throws(() => store.prepare(dual(bad), { adjust: false, own: true }), undefined, "own too: " + JSON.stringify(bad));
    assert(why({ light: { messageStyle: bad } }), "in a mode: " + JSON.stringify(bad));
  }
  for (const faint of [{ user: { color: "#222222", background: "#222222" } }, { claude: { color: "transparent" } }, { user: { background: "#000000" } }]) {
    assert.match(why(dual(faint)), /messageStyle/, JSON.stringify(faint));
    assert(store.prepare(dual(faint), { adjust: false, own: true }));
  }
  assert.strictEqual(why(dual({ user: { color: "#000000", background: "#eeeeee" } })), null);
  assert.match(why({ dark: { surface: "#101010", text: "#eeeeee", messageStyle: { user: { background: "#dddddd" } } } }), /messageStyle/);
  assert.strictEqual(why({ dark: { surface: "#101010", text: "#eeeeee", messageStyle: { user: { background: "#202020" } } } }), null);
  assert(why({ dark: { surface: "#101010", text: "#eeeeee", overrides: { "--text-000": "#111111" } }, messageStyle: { user: { background: "#202020" } } }));
  assert(why({ extends: "a", messageStyle: { user: { background: "#202020" } } }), "nothing to compare with");

  // a few-color mode keeps its style when expanded; a base's style is inherited, and dropped where it can no longer be read
  const few = store.prepare({ dark: { surface: "#101010", text: "#eeeeee", messageStyle: { user: { radius: "2px" } } } });
  assert.deepStrictEqual(few.dark.messageStyle, { user: { radius: "2px" } });
  const chain = new Map([["claude/a", store.prepare(dual({ user: { background: "#eeeeee", color: "#000000" } }))],
    ["claude/base", store.prepare({ dark: { "--bg-100": "0 0% 0%", "--text-000": "0 0% 100%" }, messageStyle: { user: { background: "#000000" } } })],
    ["claude/kid", store.prepare({ extends: "a", light: {} })],
    ["claude/faint", store.prepare({ extends: "base", dark: { "--text-000": "0 0% 1%" } })],
    ["own/faint", store.prepare({ extends: "claude/base", dark: { "--text-000": "0 0% 1%" } }, { own: true })]]);
  assert.deepStrictEqual(store.resolve("claude/kid", chain).messageStyle, { user: { background: "#eeeeee", color: "#000000" } });
  assert.strictEqual(store.resolve("claude/faint", chain).messageStyle, undefined);
  assert(store.resolve("own/faint", chain).messageStyle);
  // wallpaper colors that would hide a theme's messages drop its style
  const base = store.resolve("claude/base", chain);
  assert(store.overlay(base, { accent: "#ff0000" }).messageStyle);
  assert.strictEqual(store.overlay(base, { text: "#010101", surface: "#000000" }).messageStyle, undefined);
  log("themes-store overlay ok");
}).catch((e) => { process.exitCode = 1; process.stderr.write(e.stack + "\n"); });

console.log = log;
fs.rmSync(tmp, { recursive: true, force: true });
console.log("themes-store.test ok");
