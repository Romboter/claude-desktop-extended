"use strict";
// The only bridge between the quick picker and the main process.
// Ported from claude-desktop-extra (js/theme_picker_preload.js), MIT License.
const { contextBridge, ipcRenderer } = require("electron");
const call = (name, arg) => ipcRenderer.invoke("cdx-themes-picker:" + name, arg);
contextBridge.exposeInMainWorld("cdxThemes", {
  state: () => call("state"),
  sync: () => call("sync"),
  apply: (id) => call("apply", String(id)),
  approveCss: (id, yes, css) => call("approveCss", { id: String(id), yes: yes === true, css: String(css) }),
  close: () => call("close"),
});
