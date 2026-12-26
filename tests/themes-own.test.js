// node tests/themes-own.test.js. The themes folder: load, keep the last good copy, remove, watch.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const colors = require("../extensions/themes/colors");
const own = require("../extensions/themes/own");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-own-"));
const write = (f, text) => fs.writeFileSync(path.join(dir, f), text);

(async () => {
  await colors.ready();
  write("mine.jsonc", '{ // c\n "light": {"surface":"#ffffff","text":"#999999","accent":"#e8a87c"} }');
  write("set.json", '{"themes":{"a":{"dark":{"--bg-100":"#0d0d0d","--claude-border":"#112233"}},"bad":{"customCss":"@import 1;"}}}');
  write("note.txt", "not a theme");
  let l = own.load(dir);
  assert.deepStrictEqual([...l.themes.keys()].sort(), ["own/a", "own/mine"]);
  assert.strictEqual(l.themes.get("own/mine").light["--text-000"], "0 0% 60%"); // as written, not adjusted
  assert.strictEqual(l.themes.get("own/a").dark["--bg-100"], "0 0% 5.1%");
  assert.strictEqual(l.themes.get("own/a").dark["--claude-border"], "#112233");
  assert(l.errors.some((e) => e.file === "set.json" && /bad.*@import/.test(e.message)));
  assert.strictEqual(l.errors.length, 1);

  write("mine.jsonc", "{ half");
  assert(own.load(dir, l).themes.has("own/mine"));                             // last good
  assert(own.load(dir, l).errors.some((e) => e.file === "mine.jsonc" && /line 1/.test(e.message)));
  assert(own.load(dir, own.load(dir, l)).themes.has("own/mine"));              // and stays
  assert(!own.load(dir).themes.has("own/mine"));                               // nothing to fall back to

  // .jsonc wins over .json; names are slugged; a taken or unusable name is reported
  write("mine.jsonc", '{"--bg-100":"1 1% 1%"}');
  write("mine.json", '{"--bg-100":"2 2% 2%"}');
  write("more.json", '{"themes":{"My Theme!":{"--bg-100":"3 3% 3%"},"a":{},"???":{}}}');
  l = own.load(dir);
  assert.strictEqual(l.themes.get("own/mine")["--bg-100"], "1 1% 1%");
  assert(l.themes.has("own/my-theme"));
  assert(l.errors.some((e) => e.file === "set.json" && /a.*more\.json|a is already/.test(e.message)));
  assert(l.errors.some((e) => e.file === "more.json" && /\?\?\?/.test(e.message)));
  assert(!l.errors.some((e) => e.file === "mine.json"));
  assert.deepStrictEqual(own.load(path.join(dir, "absent")), { themes: new Map(), files: new Map(), errors: [] });

  fs.rmSync(path.join(dir, "mine.json")); fs.rmSync(path.join(dir, "more.json"));
  write("set.json", '{\n  // keep\n  "themes": {"a":{}, "b":{}}\n}');
  l = own.load(dir);
  const gone = []; const trash = async (p) => { gone.push(path.basename(p)); fs.rmSync(p); };
  await own.remove(dir, l, "own/mine", trash); await own.remove(dir, l, "own/a", trash);
  assert.deepStrictEqual(gone, ["mine.jsonc", "set.json.before-remove"]);
  assert.deepStrictEqual([...own.load(dir).themes.keys()], ["own/b"]);
  assert(fs.readFileSync(path.join(dir, "set.json"), "utf8").includes("// keep"));
  await assert.rejects(own.remove(dir, l, "own/zz", trash), /unknown theme/);
  // nothing is cut when the copy cannot be saved
  l = own.load(dir);
  const before = fs.readFileSync(path.join(dir, "set.json"), "utf8");
  await assert.rejects(own.remove(dir, l, "own/b", async () => { throw new Error("no bin"); }), /no bin/);
  assert.strictEqual(fs.readFileSync(path.join(dir, "set.json"), "utf8"), before);
  assert(!fs.existsSync(path.join(dir, "set.json.before-remove")));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log("themes own ok");
})().catch((e) => { console.error(e); process.exit(1); });
