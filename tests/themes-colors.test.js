// node tests/themes-colors.test.js. Themes that give a few colors per mode.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const colors = require("../extensions/themes/colors");
const store = require("../extensions/themes/store");
const css = require("../extensions/themes/css");

// every variable the phase 1 themes carry (themes/nord, dark)
const KEYS = [
  ...["000", "100", "200", "300", "400", "500"].flatMap((n) => ["--bg-" + n, "--text-" + n]),
  "--accent-brand", "--accent-000", "--accent-100", "--accent-200", "--accent-900",
  "--accent-pro-000", "--accent-pro-100", "--accent-pro-200", "--accent-pro-900",
  "--brand-000", "--brand-100", "--brand-200", "--brand-900",
  "--border-100", "--border-200", "--border-300", "--border-400",
  ...["danger", "warning", "success"].flatMap((r) => ["000", "100", "200", "900"].map((n) => "--" + r + "-" + n)),
  "--oncolor-100", "--oncolor-200", "--oncolor-300",
  "--pictogram-100", "--pictogram-200", "--pictogram-300", "--pictogram-400",
  "--claude-accent-clay", "--claude-foreground-color", "--claude-background-color", "--claude-secondary-color",
  "--claude-border", "--claude-border-300", "--claude-border-300-more",
  "--claude-text-100", "--claude-text-200", "--claude-text-400", "--claude-text-500", "--claude-description-text",
];
const rgb = (hsl) => css.hslHex(hsl).match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16) / 255);
const lum = (hsl) => rgb(hsl).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const lightness = (hsl) => parseFloat(hsl.split(" ")[2]);

const DARK = { surface: "#1e1a24", text: "#f5ede6", accent: "#e8a87c" };
const LIGHT = { surface: "#faf4ee", text: "#2a2030", accent: "#e8a87c" };

(async () => {
  await colors.ready();
  assert(colors.isFew(DARK));
  assert(!colors.isFew({ "--bg-000": "0 0% 1%" }) && !colors.isFew({ surface: "#000000" }) && !colors.isFew(undefined));

  for (const [mode, dark] of [[DARK, true], [LIGHT, false]]) {
    const v = colors.expand(mode, dark);
    assert.deepStrictEqual(KEYS.filter((k) => !v[k]), [], "missing variables");
    for (const [k, x] of Object.entries(v)) assert(k.startsWith("--claude-") ? /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(x) : /^[\d.]+ [\d.]+% [\d.]+%$/.test(x), k + " = " + x);
    assert.strictEqual(css.hslHex(v["--bg-100"]), mode.surface);
    assert(Math.abs(lightness(v["--text-000"]) - (dark ? 93 : 15.7)) <= 5, "text-000 " + v["--text-000"]);
  }

  assert.strictEqual(colors.expand({ ...DARK, overrides: { "--accent-brand": "1 2% 3%" } }, true)["--accent-brand"], "1 2% 3%");
  assert.throws(() => colors.expand({ ...DARK, surface: "red" }, true));
  assert.throws(() => colors.expand({ ...DARK, accent: "#12" }, true));

  // a theme with one palette serves both modes: the colors decide which way the ramp runs
  assert.deepStrictEqual(colors.expand(DARK, false), colors.expand(DARK, true));

  // body text stays readable when the theme's own pair is only about 3:1
  for (const [mode, dark] of [[{ surface: "#202020", text: "#6e6e6e", accent: "#888888" }, true], [{ surface: "#f0f0f0", text: "#888888", accent: "#888888" }, false]]) {
    const v = colors.expand(mode, dark);
    for (const t of ["000", "100", "200", "300", "400", "500"]) for (const b of ["000", "100", "200"])
      assert(ratio(v["--text-" + t], v["--bg-" + b]) >= 4.5, "text-" + t + " on bg-" + b + " " + ratio(v["--text-" + t], v["--bg-" + b]));
  }

  // the store expands them: alone, mirrored, extended, and a bad one is skipped
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-col-"));
  const put = (name, theme) => { fs.mkdirSync(path.join(root, "s", name), { recursive: true }); fs.writeFileSync(path.join(root, "s", name, "theme.json"), JSON.stringify(theme)); };
  put("few", { light: LIGHT, dark: DARK });
  put("one", { dark: DARK });
  put("child", { extends: "few", dark: { "--bg-000": "1 2% 3%" } });
  put("bad", { dark: { ...DARK, text: "nope" } });
  const log = console.log; console.log = () => {};
  const themes = store.loadThemes(root);
  console.log = log;
  assert.deepStrictEqual([...themes.keys()], ["s/child", "s/few", "s/one"]);
  const few = store.variants(store.resolve("s/few", themes));
  assert.strictEqual(css.hslHex(few.light["--bg-100"]), LIGHT.surface);
  assert.strictEqual(css.hslHex(few.dark["--bg-100"]), DARK.surface);
  const one = store.variants(store.resolve("s/one", themes));
  assert.strictEqual(css.hslHex(one.light["--bg-100"]), DARK.surface, "the only mode serves both");
  const child = store.variants(store.resolve("s/child", themes));
  assert.strictEqual(child.dark["--bg-000"], "1 2% 3%");
  assert.strictEqual(css.hslHex(child.dark["--bg-100"]), DARK.surface);
  assert(css.build(store.resolve("s/few", themes), {}));
  // adjust: false leaves the text as written; hex in a color variable is converted
  const faint = { surface: "#ffffff", text: "#999999", accent: "#e8a87c" };
  assert.strictEqual(colors.expand(faint, { adjust: false })["--text-000"], "0 0% 60%");
  assert.notStrictEqual(colors.expand(faint)["--text-000"], "0 0% 60%");
  const hexed = colors.expand({ ...faint, overrides: { "--bg-100": "#0D0D0D", "--claude-border": "#112233", "--x": "1 2% 3%" } });
  assert.deepStrictEqual([hexed["--bg-100"], hexed["--claude-border"], hexed["--x"]], ["0 0% 5.1%", "#112233", "1 2% 3%"]);

  // overlay: only the variables of the colors it names move, built over the theme's own
  const base = colors.expand(DARK);
  const changed = (partial) => { const out = colors.overlay(base, partial, true); return Object.keys(out).filter((k) => out[k] !== base[k]).sort(); };
  const red = changed({ accent: "#ff0000" });
  assert(red.includes("--accent-brand") && red.includes("--brand-000") && red.includes("--claude-accent-clay"));
  assert(red.every((k) => /^--(accent-(?!pro)|brand-|claude-(accent|border))/.test(k)), red.join(" "));
  const bg = changed({ surface: "#101010" });
  assert(bg.includes("--bg-100") && bg.includes("--claude-background-color"));
  assert(bg.every((k) => !/accent|brand|danger|success|warning/.test(k)), bg.join(" "));
  assert.strictEqual(css.hslHex(colors.overlay(base, { surface: "#101010" }, true)["--bg-100"]), "#101010");
  for (const role of ["pro", "danger", "success", "warning"]) {
    const keys = changed({ [role]: "#3355ff" });
    assert(keys.length && keys.every((k) => k.startsWith(role === "pro" ? "--accent-pro-" : "--" + role + "-")), role + ": " + keys.join(" "));
  }
  assert.deepStrictEqual(changed({ "--bg-000": "#0d0d0d" }), ["--bg-000"]);
  assert.strictEqual(colors.overlay(base, { "--bg-000": "#0d0d0d" }, true)["--bg-000"], "0 0% 5.1%");
  assert.deepStrictEqual(changed({}), []);
  assert(colors.overlay({ "--x": "1" }, { accent: "#ff0000" }, false)["--accent-brand"], "a theme without surface or text still takes an accent");

  console.log("themes colors ok");
})().catch((e) => { console.error(e); process.exit(1); });
