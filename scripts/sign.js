"use strict";
// Writes <zip>.sig for a release: node scripts/sign.js payload-<N> <zip>, key in CDX_SIGNING_KEY.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { signed } = require("../loader/update");

const [name, zip] = process.argv.slice(2);
if (!zip || !process.env.CDX_SIGNING_KEY) { console.error("usage: CDX_SIGNING_KEY=<pem> sign.js payload-<N> <zip>"); process.exit(2); }
const message = signed(name, crypto.createHash("sha256").update(fs.readFileSync(zip)).digest("hex"));
const signature = crypto.sign(null, message, process.env.CDX_SIGNING_KEY);
// a key that does not match the one built into the app would publish a release nobody can install
if (!crypto.verify(null, message, fs.readFileSync(path.join(__dirname, "..", "loader", "update-key.pem")), signature))
  throw new Error("CDX_SIGNING_KEY does not match loader/update-key.pem");
fs.writeFileSync(zip + ".sig", signature.toString("base64") + "\n");
