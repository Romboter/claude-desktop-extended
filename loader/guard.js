"use strict";
// Crash guard. Each start bumps a counter that is cleared once a page finishes loading. When two starts in a row
// never got that far, the most recently enabled non-core extension is switched off, so a bad splice cannot keep
// the app from starting.
function begin(state, cfg, coreNames, now) {
  const attempts = (state && state.attempts) || 0;
  let disabled = null;
  if (attempts >= 2) {
    const cands = (cfg.enabled || []).filter((n) => !coreNames.has(n));
    if (cands.length) {
      const at = cfg.enabledAt || {};
      disabled = cands.reduce((a, b) => ((at[b] || 0) >= (at[a] || 0) ? b : a)); // ties go to the later entry
      cfg.enabled = cfg.enabled.filter((n) => n !== disabled);
      cfg.guard = { name: disabled, at: now, failedStarts: attempts };
    }
  }
  return { attempts: (disabled ? 0 : attempts) + 1, disabled };
}
module.exports = { begin };
