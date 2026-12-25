"use strict";
// Run: node tests/source.test.js   (no framework; throws on failure)
const assert = require("assert");
const { apply, wrapHandler } = require("../loader/source");
const logs = [];
const log = (m) => logs.push(m);

// apply: matching count patches, and a skipped one when the count changed
assert.strictEqual(apply("a=1;b=1;", [{ ext: "x", find: "a=1", replace: "a=2", count: 1 }], log, "f"), "a=2;b=1;");
assert.strictEqual(apply("a=1;a=1;", [{ ext: "x", find: "a=1", replace: "a=2", count: 1 }], log, "f"), "a=1;a=1;");
assert(logs.some((l) => l.includes("count changed")));

(async () => {
  const handler = async (req) => new Response("var x=1;", { headers: { "content-type": "text/javascript", "content-length": "8" } });
  const rules = [{ ext: "e", match: "^/assets/.*\\.js$", find: "x=1", replace: "x=2", count: 1 }];
  const w = wrapHandler(handler, () => rules, log);
  assert.strictEqual(await (await w({ url: "app://localhost/assets/a.js" })).text(), "var x=2;");
  assert.strictEqual(await (await w({ url: "app://localhost/other.js" })).text(), "var x=1;");
  console.log("source.test ok");
})();
