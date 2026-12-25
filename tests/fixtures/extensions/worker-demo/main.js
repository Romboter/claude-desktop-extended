"use strict";
// Test only: fork the patched worker once so the shim path runs without opening a Code session.
const path = require("path");
exports.start = (api) => {
  const { utilityProcess } = require("electron");
  const w = utilityProcess.fork(path.join(__dirname, "..", "..", "..", "file-index-worker", "fileIndexWorker.js"));
  api.log("forked test worker");
  setTimeout(() => { try { w.kill(); } catch {} }, 4000);
};
