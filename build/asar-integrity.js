// asar header hashing and the Windows exe's embedded integrity record.
// Ported from claude-desktop-extra's asar_integrity.py.
//
// On Windows (unlike Linux) Electron enforces the EnableEmbeddedAsarIntegrityValidation
// fuse: claude.exe carries a resource with the SHA-256 of app.asar's header, and
// refuses to load an app.asar whose header hash differs. After repacking a patched
// app.asar, the record has to name the new hash. It is a fixed-length hex string in
// a JSON blob inside the PE resources, so it is rewritten in place: the PE layout is
// unchanged, only Anthropic's Authenticode signature stops matching. The same goes
// for every other archive below the exe's folder: with the fuse on, Electron aborts
// when it opens one that has no record or a stale one (shell/common/asar/archive.cc
// and archive_win.cc; it compares the record names lowercased).
//
//   node asar-integrity.js header-hash <app.asar>
//   node asar-integrity.js unpacked <app.asar>        files flagged "unpacked", one per line
//   node asar-integrity.js fuses <claude.exe>
//   node asar-integrity.js records <claude.exe>       archives the exe holds a record for
//   node asar-integrity.js fix-exe <claude.exe> <original asar> <patched asar> [<name>]
//   node asar-integrity.js verify <claude.exe> <app dir>    every record matches its archive
//
// <name> is the archive's path below resources\ as the exe spells it (default app.asar).
// fix-exe refuses unless the exe holds exactly one integrity record for resources\<name>
// and that record names the ORIGINAL asar's hash: a positive check that we read the format
// right before writing anything. verify is the end-state check: each record names the header
// hash of the archive it is for (found below <app dir> regardless of case, as Electron does).
const fs = require("fs"), path = require("path"), crypto = require("crypto");

// Electron's fuse wire: sentinel, version byte, count byte, one ASCII byte per fuse
// ('0' off, '1' on, 'r' removed). Order from @electron/fuses (FuseV1Options).
const FUSE_SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
const FUSE_NAMES = ["RunAsNode", "EnableCookieEncryption", "EnableNodeOptionsEnvironmentVariable", "EnableNodeCliInspectArguments",
  "EnableEmbeddedAsarIntegrityValidation", "OnlyLoadAppFromAsar", "LoadBrowserProcessSpecificV8Snapshot", "GrantFileProtocolExtraPrivileges", "WasmTrapHandlers"];

const fail = (message) => { throw new Error("[FAIL] " + message); };
// latin1 maps every byte to one character, so string offsets are file offsets
const readExe = (exe) => fs.readFileSync(exe).toString("latin1");

// The exact shape fix-exe rewrites. JSON escapes the separator: resources\app.asar is stored as resources\\app.asar.
function recordRe(name) {
  const file = name.replace(/\//g, "\\").replace(/\\/g, "\\\\").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\{"file":"resources\\\\\\\\${file}","alg":"SHA256","value":"([0-9a-fA-F]{64})"\\}`, "g");
}

// The raw header JSON, as Electron hashes it.
function readHeader(asar) {
  const fd = fs.openSync(asar, "r");
  try {
    const head = Buffer.alloc(16);
    if (fs.readSync(fd, head, 0, 16, 0) < 16) fail(asar + ": too short to be an asar archive");
    // Pickle(uint32 header_size) then Pickle(string header): [payload size][string length][bytes][padding]
    const headerSize = head.readUInt32LE(4), length = head.readUInt32LE(12);
    if (length > headerSize) fail(asar + ": corrupt header sizes");
    const data = Buffer.alloc(length);
    if (fs.readSync(fd, data, 0, length, 16) !== length) fail(asar + ": truncated header");
    return data;
  } finally { fs.closeSync(fd); }
}
const headerHash = (asar) => crypto.createHash("sha256").update(readHeader(asar)).digest("hex");

function unpacked(asar) {
  const out = [];
  (function walk(node, prefix) {
    for (const [name, entry] of Object.entries(node.files || {})) {
      const file = prefix ? `${prefix}/${name}` : name;
      if (entry.files) walk(entry, file);
      else if (entry.unpacked) out.push(file);
    }
  })(JSON.parse(readHeader(asar).toString("utf8")), "");
  return out.sort();
}

function fuses(data) {
  const i = data.indexOf(FUSE_SENTINEL);
  if (i < 0 || data.indexOf(FUSE_SENTINEL, i + 1) >= 0) fail("fuse sentinel not found exactly once");
  const at = i + FUSE_SENTINEL.length + 2;
  return [...data.slice(at, at + data.charCodeAt(at - 1))].map((c, n) => [FUSE_NAMES[n] || "fuse" + n, c]);
}

// Archive names (below resources\) the exe holds a record for. Any "file" entry counts,
// however it is laid out: one that is not in the expected shape means the format moved.
function records(data) {
  const names = [...data.matchAll(/"file":"resources\\\\([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, "\\"));
  for (const name of names) {
    if ((data.match(recordRe(name)) || []).length !== names.filter((n) => n === name).length) {
      fail(`integrity record for resources\\${name} is not in the expected {file, alg SHA256, value} shape - re-audit the exe's INTEGRITY resource`);
    }
  }
  return names;
}

function fixExe(exe, original, patched, name = "app.asar") {
  const data = readExe(exe), label = path.basename(exe);
  const found = [...data.matchAll(recordRe(name))];
  if (found.length !== 1 || records(data).filter((n) => n === name.replace(/\//g, "\\")).length !== 1) {
    fail(`${label}: ${found.length} integrity records for resources\\${name}, expected 1 - re-audit the exe's INTEGRITY resource`);
  }
  const oldValue = found[0][1].toLowerCase(), wantOld = headerHash(original);
  if (oldValue !== wantOld) fail(`${label}: integrity record names ${oldValue}, but the original ${name} header hashes to ${wantOld} - the hash scheme changed; do not ship`);
  const newValue = headerHash(patched), start = found[0].index + found[0][0].indexOf(found[0][1], found[0][0].indexOf('"value":"'));
  fs.writeFileSync(exe, Buffer.from(data.slice(0, start) + newValue + data.slice(start + 64), "latin1"));
  // Positive end-state check (re-read from disk).
  const again = [...readExe(exe).matchAll(recordRe(name))];
  if (again.length !== 1 || again[0][1] !== newValue) fail(`${label}: integrity record for ${name} not updated`);
  console.log(`  [OK] ${label}: ${name} integrity ${oldValue.slice(0, 12)}... -> ${newValue.slice(0, 12)}...`);
}

function verify(exe, appDir) {
  const data = readExe(exe), label = path.basename(exe);
  const byKey = new Map();
  for (const f of fs.readdirSync(appDir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const file = path.join(f.parentPath, f.name);
    byKey.set(path.relative(appDir, file).replace(/\//g, "\\").toLowerCase(), file);
  }
  const names = records(data);
  if (!names.length) fail(label + ": no integrity records");
  for (const name of names) {
    const value = recordRe(name).exec(data)[1].toLowerCase();
    const file = byKey.get(("resources\\" + name).toLowerCase());
    if (!file) fail(`${label}: a record names resources\\${name}, which is not in the app`);
    const got = headerHash(file);
    if (got !== value) fail(`${label}: the record for resources\\${name} names ${value.slice(0, 12)}..., but ${path.relative(appDir, file)} hashes to ${got.slice(0, 12)}... - Electron would abort loading it`);
    console.log(`  [OK] ${label}: resources\\${name} matches its record (${got.slice(0, 12)}...)`);
  }
}

const COMMANDS = {
  "header-hash": [1, (asar) => console.log(headerHash(asar))],
  unpacked: [1, (asar) => console.log(unpacked(asar).join("\n"))],
  fuses: [1, (exe) => fuses(readExe(exe)).forEach(([k, v]) => console.log(`${k}=${v}`))],
  records: [1, (exe) => console.log(records(readExe(exe)).join("\n"))],
  verify: [2, verify],
  "fix-exe": [3, fixExe],
};
const [command, ...args] = process.argv.slice(2);
const run = COMMANDS[command];
if (!run || args.length < run[0]) {
  console.error("usage: node asar-integrity.js header-hash|unpacked|fuses|records|verify|fix-exe <paths> (see the top of the file)");
  process.exit(2);
}
try { run[1](...args); } catch (e) { console.error(e.message); process.exit(1); }
