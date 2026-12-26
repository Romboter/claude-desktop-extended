"use strict";
// The preview bar's bridge; main.js checks that the sender is the bar.
const { contextBridge, ipcRenderer } = require("electron");
const call = (name, arg) => ipcRenderer.invoke("cdx-themes-bar:" + name, arg);
contextBridge.exposeInMainWorld("cdxBar", { state: () => call("state"), mode: (m) => call("mode", m), apply: () => call("apply"), cancel: () => call("cancel") });
