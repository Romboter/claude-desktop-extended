"use strict";
exports.start = (api) => {
  api.windowOptions((o) => { api.log("BrowserWindow options keys:", Object.keys(o || {}).slice(0, 6)); return o; });
  api.handle("ping", (sender, who) => { api.log("ping from", sender.url); return "pong " + who; });
};
