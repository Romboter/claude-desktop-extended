const assert = require("assert"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { spawnSync } = require("child_process");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-asar-"));
fs.mkdirSync(path.join(dir, "resources"));
const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, "..", "build", "asar-integrity.js"), ...args], { encoding: "utf8" });
function asar(file, tree) {
  const json = Buffer.from(JSON.stringify(tree)), head = Buffer.alloc(16);
  [4, json.length + 8, json.length + 4, json.length].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  fs.writeFileSync(file, Buffer.concat([head, json]));
  return crypto.createHash("sha256").update(json).digest("hex");
}

const original = path.join(dir, "original.asar"), patched = path.join(dir, "resources", "app.asar"), exe = path.join(dir, "claude.exe");
const before = asar(original, { files: { "a.node": { unpacked: true }, b: { files: { "c.dll": { unpacked: true } } } } });
const after = asar(patched, { files: {} });
const record = (hash) => `{"file":"resources\\\\app.asar","alg":"SHA256","value":"${hash}"}`;
const bytes = (hash) => Buffer.concat([Buffer.from([0, 255, 128]), Buffer.from(`[${record(hash)}]dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX\x01\x0210`), Buffer.from([200])]);
fs.writeFileSync(exe, bytes(before));

assert.strictEqual(run("unpacked", original).stdout, "a.node\nb/c.dll\n");
assert.strictEqual(run("fuses", exe).stdout, "RunAsNode=1\nEnableCookieEncryption=0\n");
assert.strictEqual(run("records", exe).stdout, "app.asar\n");
assert.strictEqual(run("verify", exe, dir).status, 1, "a stale record fails");
assert.strictEqual(run("fix-exe", exe, patched, original).status, 1, "the wrong original is refused");
assert(fs.readFileSync(exe).equals(bytes(before)), "and nothing is written");
assert.strictEqual(run("fix-exe", exe, original, patched).status, 0);
assert(fs.readFileSync(exe).equals(bytes(after)), "only the hash changes");
assert.strictEqual(run("verify", exe, dir).status, 0);
fs.writeFileSync(exe, Buffer.from('{"file":"resources\\\\app.asar","alg":"SHA512","value":"00"}'));
assert.strictEqual(run("records", exe).status, 1, "a moved format fails");
fs.rmSync(dir, { recursive: true, force: true });
console.log("asar-integrity.test ok");
