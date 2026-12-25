"use strict";
// Run once, by hand: makes the release signing key. The private half goes to the repo's
// CDX_SIGNING_KEY secret and a backup file in your home folder (move it to your password manager,
// then delete the file). The public half goes to loader/update-key.pem, which is committed.
const cp = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const pub = path.join(__dirname, "..", "loader", "update-key.pem");
const backup = path.join(os.homedir(), "cdx-signing-key.pem");
if (fs.existsSync(pub)) throw new Error(pub + " already exists; installed copies trust that key");
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
fs.writeFileSync(backup, privateKey, { flag: "wx", mode: 0o600 });
cp.execFileSync("gh", ["secret", "set", "CDX_SIGNING_KEY"], { input: privateKey, stdio: ["pipe", "inherit", "inherit"], cwd: path.dirname(pub) });
fs.writeFileSync(pub, publicKey);
console.log("Secret set. Public key written to " + pub + "\nBackup of the private key: " + backup);
