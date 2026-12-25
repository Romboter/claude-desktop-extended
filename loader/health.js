"use strict";
// What is broken right now. One report per (extension, source); source is "main", or "<webContents id>:script"
// (the page script threw) or "<webContents id>:page" (it called cdx.health). "ok" clears a report.
const STATES = ["ok", "degraded", "broken"];
function create() {
  const reports = new Map(); // name -> Map(source -> {state, reason})
  return {
    set(name, source, state, reason) {
      if (!STATES.includes(state)) throw new Error("cdx: health state must be " + STATES.join(", "));
      const m = reports.get(name) || new Map();
      if (state === "ok") m.delete(source); else m.set(source, { state, reason: String(reason || "").slice(0, 200) });
      reports.set(name, m);
    },
    worst(name) { // -> {state, reason, crashed} or null
      let w = null, crashed = false;
      for (const [source, r] of reports.get(name) || []) {
        if (source.endsWith(":script")) crashed = true;
        if (!w || STATES.indexOf(r.state) > STATES.indexOf(w.state)) w = r;
      }
      return w && { state: w.state, reason: w.reason, crashed };
    },
    drop(prefix) { // a page reloaded or closed: forget what it reported
      for (const m of reports.values()) for (const source of m.keys()) if (source.startsWith(prefix)) m.delete(source);
    },
  };
}
module.exports = { create };
