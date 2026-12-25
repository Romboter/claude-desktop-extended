"use strict";
const { contextBridge } = require("electron");
if (location.hostname === "claude.ai") contextBridge.exposeInMainWorld("cdxHello", { preload: true });
