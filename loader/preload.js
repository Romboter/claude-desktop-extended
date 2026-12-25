"use strict";
// Registered on every session. Exposes window.cdx.invoke on claude pages only; main re-checks the sender.
const { contextBridge, ipcRenderer } = require("electron");
const h = location.hostname;
if ((location.protocol === "https:" && (h === "claude.ai" || h.endsWith(".claude.ai") || h === "claude.com" || h.endsWith(".claude.com"))) || (location.protocol === "app:" && h === "localhost")) {
  contextBridge.exposeInMainWorld("cdx", { invoke: (ext, channel, ...args) => ipcRenderer.invoke("cdx:invoke", String(ext), String(channel), ...args),
    setOption: (name, key, value) => ipcRenderer.invoke("cdx:setOption", String(name), String(key), value),
    health: (name, state, reason) => ipcRenderer.invoke("cdx:health", String(name), String(state), reason === undefined ? "" : String(reason)) });
}
