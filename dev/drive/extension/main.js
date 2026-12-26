// DEV COPY ONLY: runs $CDX_DRIVE_DIR/cmd.js in the main process. Never in a repo or a release.
const fs = require("fs"), path = require("path");
exports.start = () => {
  if (!process.env.CDX_DRIVE_DIR) return;
  const dir = path.resolve(process.env.CDX_DRIVE_DIR) + "/";
  const electron = require("electron");
  let busy = false;
  setInterval(async () => {
    if (busy || !fs.existsSync(dir + "cmd.js")) return;
    busy = true;
    let out;
    try {
      const code = fs.readFileSync(dir + "cmd.js", "utf8"); fs.unlinkSync(dir + "cmd.js");
      out = { ok: await new (Object.getPrototypeOf(async () => {}).constructor)("electron", "fs", "dir", code)(electron, fs, dir) };
    } catch (e) { out = { error: String(e.stack || e) }; }
    fs.writeFileSync(dir + "out.tmp", JSON.stringify(out === undefined ? null : out, null, 1)); fs.renameSync(dir + "out.tmp", dir + "out.json");
    busy = false;
  }, 300);
};
