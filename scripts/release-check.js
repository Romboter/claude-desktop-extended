"use strict";
// Watches Anthropic's Windows release feed and checks what in core breaks on a new app, Windows or Linux.
//   node scripts/release-check.js latest                                  -> {"version","x64":{"sha1","size","url"},"arm64":{..}}
//   node scripts/release-check.js check <app dir> <asar contents dir>     -> markdown report, exit 1 on failure
//       (app dir: the Windows package's lib/net45, or the .deb's usr/lib/claude-desktop)
//   node scripts/release-check.js parse-packages <apt Packages> [version] -> "<version> <path> <sha256>"
const fs = require("fs"), path = require("path"), cp = require("child_process");
const source = require("../loader/source");
const ARCHES = ["x64", "arm64"];
const base = (arch) => "https://downloads.claude.ai/releases/win32/" + arch;

function parseReleases(text, arch = "x64") {
  const found = [...text.matchAll(/([0-9A-Fa-f]{40}) AnthropicClaude-([\d.]+)-full\.nupkg (\d+)/g)]
    .map(([, sha1, version, size]) => ({ version, sha1: sha1.toLowerCase(), size: Number(size), url: `${base(arch)}/AnthropicClaude-${version}-full.nupkg` }));
  if (!found.length) throw new Error("no full package listed in RELEASES");
  return found.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }));
}

// the newest version every architecture has: a release carries them all, so it waits for the slowest
function newestInAll(lists) {
  const [first, ...rest] = ARCHES.map((arch) => lists[arch]);
  const hit = [...first].reverse().find((a) => rest.every((l) => l.some((b) => b.version === a.version)));
  if (!hit) throw new Error("no version listed for every architecture");
  return Object.fromEntries([["version", hit.version], ...ARCHES.map((arch) => {
    const { sha1, size, url } = lists[arch].find((r) => r.version === hit.version);
    return [arch, { sha1, size, url }];
  })]);
}

// the newest claude-desktop in an apt Packages index, or the one asked for
function parsePackages(text, want) {
  const found = text.split(/\r?\n\r?\n/)
    .map((block) => Object.fromEntries([...block.matchAll(/^([\w-]+): (.*?)\r?$/gm)].map((m) => [m[1], m[2]])))
    .filter((p) => p.Package === "claude-desktop" && /^[\d.]+$/.test(p.Version) && /^pool\/[\w./-]+\.deb$/.test(p.Filename) && /^[0-9a-f]{64}$/.test(p.SHA256))
    .filter((p) => !want || p.Version === want)
    .map((p) => ({ version: p.Version, file: p.Filename, sha256: p.SHA256 }));
  if (!found.length) throw new Error("no claude-desktop " + (want || "package") + " in Packages");
  return found.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true })).pop();
}

// -> [{ name, ok, detail }]
function check(contents, extensions = path.join(__dirname, "..", "extensions")) {
  const out = [], build = path.join(contents, ".vite", "build"), renderer = path.join(contents, ".vite", "renderer");
  const add = (name, ok, detail = "") => out.push({ name, ok, detail });
  let pre = "";
  try { pre = fs.readFileSync(path.join(build, "index.pre.js"), "utf8"); } catch {}
  add("loader injection (index.pre.js)", pre.startsWith('"use strict";'), pre ? "" : "file missing");
  const files = fs.existsSync(renderer) ? fs.readdirSync(renderer, { recursive: true }).map((f) => String(f).split(path.sep).join("/")) : [];
  for (const dir of [].concat(extensions).flatMap((root) => fs.readdirSync(root).map((n) => path.join(root, n)))) {
    const name = path.basename(dir), m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    (m.patches || []).forEach((p, i) => {
      // as the loader's globFiles: "*" only in the file name
      const [dir, base] = [path.join(build, path.dirname(p.target)), path.basename(p.target)];
      const rx = new RegExp("^" + base.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
      const found = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => rx.test(f))
        .reduce((n, f) => n + source.count(p.find, fs.readFileSync(path.join(dir, f), "utf8")), 0);
      const want = p.count == null ? 1 : p.count;
      add(`${name} patch ${i}`, found === want, `matches ${found}, wants ${want}`);
    });
    (m.assets || []).forEach((a, i) => {
      const label = `${name} asset rule ${i}`;
      if (a.scheme !== "claude-ui") return add(label, false, "only claude-ui rules can be checked");
      const counts = files.filter((f) => new RegExp(a.match).test("/" + f))
        .map((f) => source.count(a.find, fs.readFileSync(path.join(renderer, f), "utf8")));
      const want = a.count == null ? 1 : a.count;
      add(label, counts.includes(want), counts.length ? `matches ${counts.join(",")}, wants ${want}` : "no file matches " + a.match);
    });
  }
  return out;
}

// the build rewrites the exe's asar hash record, so its format has to still be readable
function integrity(net45) {
  const script = path.join(__dirname, "..", "build", "asar-integrity.js");
  const name = "asar integrity record";
  try {
    cp.execFileSync(process.execPath, [script, "verify", path.join(net45, "claude.exe"), net45], { stdio: "pipe" });
    return { name, ok: true, detail: "" };
  } catch (e) { return { name, ok: false, detail: String(e.stderr || e.message).trim().split("\n").pop() }; }
}

const report = (rows) => [
  "### Core check",
  ...rows.map((r) => `- ${r.ok ? "✅" : "❌"} ${r.name}${r.detail ? ": " + r.detail : ""}`),
  "",
  "A pass means the splice points still exist, not that the app works. Not covered: page scripts that depend on claude.ai's DOM (including the Settings panel). Check those by hand in a dev build.",
].join("\n");

async function main([cmd, net45, contents]) {
  if (cmd === "latest") {
    const lists = {};
    for (const arch of ARCHES) {
      const res = await fetch(base(arch) + "/RELEASES");
      if (!res.ok) throw new Error(arch + " RELEASES: HTTP " + res.status);
      lists[arch] = parseReleases(await res.text(), arch);
    }
    return console.log(JSON.stringify(newestInAll(lists)));
  }
  if (cmd === "parse-packages" && net45) {
    const p = parsePackages(fs.readFileSync(net45, "utf8"), contents);
    return console.log(`${p.version} ${p.file} ${p.sha256}`);
  }
  if (cmd !== "check" || !contents) throw new Error("usage: release-check.js latest | check <app dir> <asar contents dir> | parse-packages <file> [version]");
  // Electron does not enforce asar integrity on Linux, so that binary carries no record
  const linux = fs.existsSync(path.join(net45, "claude-desktop"));
  const root = path.join(__dirname, "..");
  const rows = linux ? check(contents, [path.join(root, "extensions"), path.join(root, "packaging", "linux", "extensions")])
    : [integrity(net45), ...check(contents)];
  console.log(report(rows));
  if (rows.some((r) => !r.ok)) process.exitCode = 1;
}

module.exports = { parseReleases, newestInAll, parsePackages, check };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(2); });
