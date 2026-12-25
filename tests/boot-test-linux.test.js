"use strict";
const assert = require("assert");
const { problems } = require("../scripts/boot-test-linux");

const log = (state) => ["t electron hooks installed", "t source hook installed", `t ready; extensions: {"a":{"state":"${state}"}}`, "t settings-panel page ran: {} claude.ai"].join("\n");
assert.deepStrictEqual(problems(log("ok"), ["a"]), []);
assert.strictEqual(problems(log("failed"), ["a"]).length, 1);
assert.strictEqual(problems(log("ok"), ["a", "b"]).length, 1);
assert.strictEqual(problems("", ["a"]).length, 4);
console.log("boot-test-linux.test ok");
