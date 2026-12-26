// node tests/themes-added.test.js. Themes added by link or zip, under <root>/added/.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const added = require("../extensions/themes/added");
const { zip } = require("./fixtures/zip");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-add-")), root = path.join(tmp, "themes");
const names = () => { try { return fs.readdirSync(path.join(root, "added")).sort(); } catch { return []; } };
const read = (name, file = "theme.json") => JSON.parse(fs.readFileSync(path.join(root, "added", name, file), "utf8"));
const theme = (title, extra) => JSON.stringify({ title, dark: { "--bg-000": "0 0% 1%" }, ...extra });
const web = new Map();
const fetchFn = async (u) => (web.has(u) ? new Response(web.get(u)) : new Response("", { status: 404 }));
const z = (files) => zip(files.map(([n, c]) => [n, Buffer.from(c)]));

(async () => {
  // a .json or .jsonc file is one theme, or a "themes" map
  web.set("https://x/My Theme.jsonc".replace(/ /g, "%20"), "// mine\n" + theme("One").replace("}}", "},}"));
  assert.deepStrictEqual(await added.fromLink("https://x/My%20Theme.jsonc", root, fetchFn), ["added/my-theme"]);
  assert.strictEqual(read("my-theme").title, "One");
  assert.deepStrictEqual(read("my-theme", "origin.json").url, "https://x/My%20Theme.jsonc");
  web.set("https://x/pack.json?raw=1", `{"themes":{"A":${theme("A")},"B":${theme("B")}}}`);
  assert.deepStrictEqual(await added.fromLink("https://x/pack.json?raw=1", root, fetchFn), ["added/a", "added/b"]);

  // a link to a file's page on GitHub fetches the file itself
  web.set("https://raw.githubusercontent.com/a/b/main/t/My%20Blob.json", theme("Blob"));
  assert.deepStrictEqual(await added.fromLink("https://github.com/a/b/blob/main/t/My%20Blob.json?plain=1", root, fetchFn), ["added/my-blob"]);
  assert.strictEqual(read("my-blob", "origin.json").url, "https://raw.githubusercontent.com/a/b/main/t/My%20Blob.json");
  added.remove(root, "added/my-blob");

  // a zip: theme.json at the top, or themes/<name>/theme.json
  web.set("https://x/top.zip", z([["theme.json", theme("Top")], ["CHANGELOG.md", "# 1"]]));
  assert.deepStrictEqual(await added.fromLink("https://x/top.zip", root, fetchFn), ["added/top"]);
  assert(fs.existsSync(path.join(root, "added", "top", "CHANGELOG.md")));
  const many = z([["themes/a/theme.json", theme("Other A")], ["themes/c/theme.json", theme("C")], ["README.md", ""]]);
  assert.deepStrictEqual(added.fromZip(many, root, ""), ["added/a-2", "added/c"]); // a taken name gets -2
  assert.strictEqual(read("a").title, "A");
  assert.deepStrictEqual(read("c", "origin.json").url, "");

  // the same link again replaces its themes, and drops the ones it no longer has
  web.set("https://x/pack.json?raw=1", `{"themes":{"A":${theme("A2")},"D":${theme("D")}}}`);
  assert.deepStrictEqual(await added.fromLink("https://x/pack.json?raw=1", root, fetchFn), ["added/a", "added/d"]);
  assert.deepStrictEqual(names(), ["a", "a-2", "c", "d", "my-theme", "top"]);
  assert.strictEqual(read("a").title, "A2");

  // refused whole: nothing is installed
  const before = names();
  const refused = async (files, why) => assert.throws(() => added.fromZip(z(files), root, ""), why);
  await refused([["theme.json", theme("X")], ["x.js", "1"]], /x\.js/);
  await refused([["themes/e/theme.json", theme("E")], ["themes/f/theme.json", '{"customCss":"@import 1;"}']], /@import/);
  await refused([["themes/e/theme.json", theme("E")], ["../evil.json", "{}"]], /unpack|\.\./);
  await refused([["themes/e/theme.json", theme("E", { dark: { surface: "#000000", text: "nope" } })]], /text/);
  await refused([["x.json", "{}"]], /no theme/);
  await refused([["theme.json", '{"name":"not a theme"}']], /no theme/);
  assert(!fs.existsSync(path.join(tmp, "evil.json")) && !fs.existsSync(path.join(root, "evil.json")));
  assert.deepStrictEqual(names(), before);

  for (const bad of ["http://x/a.json", "https://x/a.txt", "https://x/a", "file:///a.json", "a.json", ""])
    await assert.rejects(added.fromLink(bad, root, fetchFn), /theme file/);

  // a changed body is seen, and nothing is written; a failed one keeps the old copy
  assert.strictEqual(await added.changed(root, "added/top", fetchFn), false);
  web.set("https://x/top.zip", z([["theme.json", theme("Top 2")]]));
  assert.strictEqual(await added.changed(root, "added/top", fetchFn), true);
  assert.strictEqual(read("top").title, "Top");
  assert.strictEqual(await added.changed(root, "added/c", fetchFn), false); // from a zip file
  web.set("https://x/top.zip", "junk");
  await assert.rejects(added.fromLink("https://x/top.zip", root, fetchFn), /unpack/);
  web.delete("https://x/top.zip");
  await assert.rejects(added.fromLink("https://x/top.zip", root, fetchFn), /404/);
  assert.strictEqual(read("top").title, "Top");

  added.remove(root, "added/top");
  assert(!names().includes("top"));
  for (const bad of ["added/top", "added/..", "claude/a", "added/a/b", 5]) assert.throws(() => added.remove(root, bad), /unknown theme/);
  assert.deepStrictEqual(fs.readdirSync(root), ["added"], "no temp dirs left");

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("themes-added.test ok");
})().catch((e) => { process.stderr.write(String(e && e.stack || e) + "\n"); process.exit(1); });
