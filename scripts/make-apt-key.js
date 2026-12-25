"use strict";
// Run once, by hand: makes the OpenPGP key the Linux apt repository is signed with (the .deb's updates).
// The private half goes to the repo's CDX_APT_SIGNING_KEY secret and a backup file in your home folder
// (move it to your password manager, then delete the file). The public half goes to
// packaging/linux/cdx-apt-key.asc, which this commits on the current branch.
const cp = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Git for Windows ships gpg
const GPG = process.platform === "win32" ? path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "usr", "bin", "gpg.exe") : "gpg";

function generate() { // -> {publicKey, privateKey}, armored; nothing stays on disk
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cdx-gpg-"));
  // "." : Git's gpg does not take a Windows path as --homedir
  const run = (args) => cp.execFileSync(GPG, ["--homedir", ".", "--batch", "--pinentry-mode", "loopback", "--passphrase", "", ...args],
    { cwd: home, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).replace(/\r\n/g, "\n");
  try {
    run(["--quick-generate-key", "claude-desktop-extended releases", "ed25519", "sign", "never"]);
    return { publicKey: run(["--armor", "--export"]), privateKey: run(["--armor", "--export-secret-keys"]) };
  } finally {
    try { cp.execFileSync(GPG.replace(/gpg(\.exe)?$/, "gpgconf$1"), ["--homedir", ".", "--kill", "all"], { cwd: home, stdio: "ignore" }); } catch {}
    try { fs.rmSync(home, { recursive: true, force: true }); } catch {}
  }
}

function main() {
  const root = path.join(__dirname, ".."), rel = "packaging/linux/cdx-apt-key.asc", pub = path.join(root, rel);
  const backup = path.join(os.homedir(), "cdx-apt-signing-key.asc");
  if (fs.existsSync(pub)) throw new Error(pub + " already exists; installed copies trust that key");
  const { publicKey, privateKey } = generate();
  fs.writeFileSync(backup, privateKey, { flag: "wx", mode: 0o600 });
  cp.execFileSync("gh", ["secret", "set", "CDX_APT_SIGNING_KEY"], { input: privateKey, stdio: ["pipe", "inherit", "inherit"], cwd: root });
  fs.writeFileSync(pub, publicKey);
  cp.execFileSync("git", ["add", "--", rel], { cwd: root, stdio: "inherit" });
  cp.execFileSync("git", ["commit", "-m", "Add the apt repository's public key", "--", rel], { cwd: root, stdio: "inherit" });
  console.log("Secret set, public key committed (not pushed).\nBackup of the private key: " + backup);
}

module.exports = { generate };
if (require.main === module) main();
