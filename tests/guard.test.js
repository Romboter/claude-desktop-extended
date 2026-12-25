const assert = require("assert"), { begin } = require("../loader/guard");
const core = new Set(["settings-panel"]);
const cfg = () => ({ enabled: ["settings-panel", "a", "b", "c"], enabledAt: { a: 1, b: 3, c: 2 } });
let c = cfg(), r = begin({}, c, core, 10);
assert.deepStrictEqual([r.attempts, r.disabled], [1, null]); // first start: nothing happens
r = begin({ attempts: 1 }, c, core, 10);
assert.deepStrictEqual([r.attempts, r.disabled], [2, null]); // one failed start: still nothing
r = begin({ attempts: 2 }, c, core, 10);
assert.strictEqual(r.disabled, "b"); assert.deepStrictEqual(c.enabled, ["settings-panel", "a", "c"]);
assert.strictEqual(r.attempts, 1); assert.strictEqual(c.guard.name, "b");
r = begin({ attempts: 3 }, c, core, 11); // still failing: next newest goes
assert.strictEqual(r.disabled, "c");
c = { enabled: ["settings-panel"] }; r = begin({ attempts: 5 }, c, core, 10); // only core left: nothing to switch off
assert.strictEqual(r.disabled, null);
c = { enabled: ["a", "b"] }; r = begin({ attempts: 2 }, c, core, 10); // no timestamps: the later entry
assert.strictEqual(r.disabled, "b");
console.log("guard.test ok");
