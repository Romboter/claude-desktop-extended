// node tests/themes-convert.test.js. base16/base24 and Noctalia files to few-color themes.
const fs = require("fs"), path = require("path"), assert = require("assert");
const { parseBase16, fromBase16, fromNoctalia } = require("../extensions/themes/convert");
const fixture = (f) => fs.readFileSync(path.join(__dirname, "fixtures", "themes", f), "utf8");
const logs = [], log = console.log; console.log = (...a) => logs.push(a.join(" "));

const nord = fixture("nord.base16.yaml");
const parsed = parseBase16(nord);
assert.deepStrictEqual([parsed.name, parsed.author, parsed.variant], ["Nord", "arcticicestudio", "dark"]);
assert.strictEqual(parsed.palette.base0D, "#81A1C1");
assert.strictEqual(Object.keys(parsed.palette).length, 16);
// CRLF, trailing comments, single quotes, no quotes, no "#"
const odd = parseBase16("name: 'A' # x\r\npalette:\r\n  # c\r\n  base00: \"#090300\" # ----\r\n  base05: 'a5a2a2'\r\n  base0D: 01a0e4 #\tblue\r\n");
assert.deepStrictEqual([odd.name, odd.palette], ["A", { base00: "#090300", base05: "a5a2a2", base0D: "01a0e4" }]);

const mode = { surface: "#2e3440", text: "#e5e9f0", accent: "#81a1c1", pro: "#b48ead", danger: "#bf616a", success: "#a3be8c", warning: "#ebcb8b" };
assert.deepStrictEqual(fromBase16([{ file: "base16/nord.yaml", text: nord }]),
  [{ name: "nord", title: "Nord", author: "arcticicestudio", version: "", light: mode, dark: mode }]);

const scheme = (name, variant, bg) => `name: "${name}"\nvariant: "${variant}"\npalette:\n  base00: "${bg}"\n  base05: "#808080"\n  base0D: "#0000ff"\n`;
const themes = (...list) => fromBase16(list.map(([file, ...s]) => ({ file, text: scheme(...s) })));
const brief = (list) => list.map((t) => [t.name, t.title, t.light.surface, t.dark.surface]);

assert.deepStrictEqual(brief(themes(["x-light.yaml", "X Light", "light", "#ffffff"], ["x-dark.yaml", "X Dark", "dark", "#000000"])),
  [["x", "X", "#ffffff", "#000000"]]);
// tinted-theming also pairs "name" with "name-light", and puts the mode mid-name
assert.deepStrictEqual(brief(themes(["nord-light.yaml", "Nord Light", "light", "#ffffff"], ["nord.yaml", "Nord", "dark", "#000000"])),
  [["nord", "Nord", "#ffffff", "#000000"]]);
assert.deepStrictEqual(brief(themes(["g-dark-hard.yaml", "G dark, hard", "dark", "#000000"], ["g-light-hard.yaml", "G light, hard", "light", "#ffffff"])),
  [["g-hard", "G, hard", "#ffffff", "#000000"]]);
// two of the same mode do not pair
assert.deepStrictEqual(themes(["y.yaml", "Y", "dark", "#000000"], ["y-dark.yaml", "Y Dark", "dark", "#111111"]).map((t) => t.name), ["y", "y-dark"]);
// base16 and base24 do not pair across folders, and a shared name gets a suffix
assert.deepStrictEqual(themes(["base16/z.yaml", "Z", "dark", "#000000"], ["base24/z.yaml", "Z", "dark", "#111111"]).map((t) => t.name), ["z", "z-2"]);
// names are safe folder names
assert.deepStrictEqual(themes(["_My Theme.v2!.yml", "M", "dark", "#000000"]).map((t) => t.name), ["my-theme-v2"]);

// a missing or malformed color skips that scheme only
const bad = fromBase16([
  { file: "nofg.yaml", text: nord.replace(/  base05.*\n/, "") },
  { file: "badred.yaml", text: nord.replace("#BF616A", "red") },
  { file: "nord.yaml", text: nord },
]);
assert.deepStrictEqual(bad.map((t) => t.name), ["nord"]);
assert(logs.some((l) => l.includes("nofg.yaml")) && logs.some((l) => l.includes("badred.yaml")));

const json = JSON.parse(fixture("alpenglow.noctalia.json"));
assert.deepStrictEqual(fromNoctalia("Alpenglow", json), {
  name: "alpenglow", title: "Alpenglow", author: "", version: "",
  light: { surface: "#fafafa", text: "#111111", accent: "#1111aa", pro: "#bb33bb", danger: "#884444", success: "#006600", warning: "#666600" },
  dark: { surface: "#101010", text: "#eeeeee", accent: "#aa1111", pro: "#33bb33", danger: "#cc4444", success: "#005500", warning: "#555500" },
});
assert.strictEqual(fromNoctalia("Rosé Pine (Moon)", { version: 2, dark: json.dark }).name, "ros-pine-moon");
assert.deepStrictEqual(fromNoctalia("d", { version: 2, dark: json.dark }).light.surface, "#101010");
assert.throws(() => fromNoctalia("x", { ...json, version: 3 }), /version/);
assert.throws(() => fromNoctalia("x", { version: 2 }), /no colors/);
assert.throws(() => fromNoctalia("x", { version: 2, dark: { ...json.dark, on_surface: "url(x)" } }), /text/);

console.log = log;
console.log("themes-convert: ok");
