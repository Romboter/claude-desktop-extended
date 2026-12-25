"use strict";
// Real apt against a repository built by build/apt-repo.sh, served behind a redirect as GitHub releases are.
// Linux only, no root, throwaway key: node scripts/apt-repo-test.js
const cp = require("child_process"), fs = require("fs"), http = require("http"), os = require("os"), path = require("path"), assert = require("assert");
const { generate } = require("./make-apt-key");

const run = (cmd, args, opts) => new Promise((resolve) => cp.execFile(cmd, args, { encoding: "utf8", ...opts },
  (e, stdout, stderr) => resolve({ ok: !e, out: stdout + stderr })));
const must = async (cmd, args, opts) => { const r = await run(cmd, args, opts); assert(r.ok, cmd + " " + args.join(" ") + "\n" + r.out); return r.out; };
const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(s)); });

(async () => {
  const w = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-apt-")), dir = (n) => { const d = path.join(w, n); fs.mkdirSync(d, { recursive: true }); return d; };
  const repo = dir("repo"), pkg = dir("pkg"), out = dir("out");
  fs.writeFileSync(path.join(dir("pkg/DEBIAN"), "control"), "Package: claude-desktop-extended\nVersion: 1.2.3-4\nArchitecture: amd64\nMaintainer: t <t@localhost>\nDescription: t\n");
  fs.chmodSync(path.join(pkg, "DEBIAN"), 0o755);
  const deb = "claude-desktop-extended_1.2.3-4_amd64.deb";
  await must("dpkg-deb", ["--root-owner-group", "-b", pkg, path.join(repo, deb)]);
  const key = generate(), pub = path.join(w, "key.asc");
  fs.writeFileSync(pub, key.publicKey);
  await must("bash", [path.join(__dirname, "..", "build", "apt-repo.sh"), repo], { env: { ...process.env, CDX_APT_SIGNING_KEY: key.privateKey, CDX_APT_PUBLIC_KEY: pub } });

  const files = await listen((q, r) => { const f = path.join(repo, path.basename(q.url)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } fs.createReadStream(f).pipe(r); });
  let redirects = 0; // releases/latest/download/./X -> the release's asset host
  const front = await listen((q, r) => { redirects++; r.writeHead(302, { Location: `http://127.0.0.1:${files.address().port}/asset/${path.basename(q.url)}` }); r.end(); });
  const apt = (keyFile, state) => {
    const s = dir(state);
    fs.writeFileSync(path.join(s, "status"), "");
    fs.writeFileSync(path.join(s, "test.list"), `deb [arch=amd64 signed-by=${keyFile}] http://127.0.0.1:${front.address().port}/latest/download/ ./\n`);
    dir(state + "/lists/partial"); dir(state + "/archives/partial");
    return ["-o", "Dir::State=" + s, "-o", "Dir::State::status=" + s + "/status", "-o", "Dir::Cache=" + s, "-o", "Dir::Etc::sourcelist=" + s + "/test.list",
      "-o", "Dir::Etc::sourceparts=-", "-o", "Acquire::http::Proxy=DIRECT", "-o", "APT::Architecture=amd64", "-o", "APT::Update::Error-Mode=any"];
  };
  try {
    const good = apt(pub, "good");
    await must("apt-get", [...good, "update"]);
    await must("apt-get", [...good, "download", "claude-desktop-extended"], { cwd: out });
    assert(fs.readFileSync(path.join(out, deb)).equals(fs.readFileSync(path.join(repo, deb))), "downloaded .deb differs");
    assert(redirects >= 3, "expected InRelease, Packages and the .deb to redirect, saw " + redirects);
    const other = path.join(w, "other.asc");
    fs.writeFileSync(other, generate().publicKey);
    assert(!(await run("apt-get", [...apt(other, "bad"), "update"])).ok, "apt accepted a repository signed with another key");
    console.log("apt-repo-test ok");
  } finally { files.close(); front.close(); fs.rmSync(w, { recursive: true, force: true }); }
})().catch((e) => { console.error(e.message); process.exit(1); });
