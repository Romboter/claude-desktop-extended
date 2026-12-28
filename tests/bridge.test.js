// node tests/bridge.test.js: the page bridge dispatch, setting validation and the renderer rule scheme.
const assert = require("assert");
const bridge = require("../loader/bridge");
const { wrapHandler } = require("../loader/source");

// 1. handlers get the sender, and only allowed frames reach them
const wc = { id: 7 };
const e = { sender: wc, frameId: 3, senderFrame: { url: "https://claude.ai/chat" } };
const channels = new Map([["x/who", (ctx, a) => [ctx.url, ctx.sender === wc, ctx.frameId, a]]]);
const allowed = (u) => /^https:\/\/claude\.ai\//.test(u || "");
assert.deepStrictEqual(bridge.invoke(channels, allowed, e, "x", "who", [9]), ["https://claude.ai/chat", true, 3, 9]);
assert.throws(() => bridge.invoke(channels, allowed, { ...e, senderFrame: { url: "https://evil.example/" } }, "x", "who", []), /sender not allowed/);
assert.throws(() => bridge.invoke(channels, allowed, { sender: wc }, "x", "who", []), /sender not allowed/);
assert.throws(() => bridge.invoke(channels, allowed, e, "x", "nope", []), /no such channel/);

// a setting may raise its own length limit
assert(require("../loader/bridge").valid({ type: "textarea", maxLength: 30000 }, "x".repeat(25000)));
// 2. settings validation, including textarea; checked() never mutates and refuses undeclared keys
const m = { settings: [{ key: "t", type: "text" }, { key: "n", type: "textarea" }, { key: "k", type: "shortcut" }, { key: "s", type: "switch" }, { key: "a", type: "action", channel: "go" }, { key: "c", type: "choice", choices: ["a", { value: "b" }] }] };
assert(bridge.valid(m.settings[1], "line1\nline2"));
assert(!bridge.valid(m.settings[1], "x".repeat(20001)));
assert(!bridge.valid(m.settings[0], "x".repeat(501)));
const saved = { s: true };
assert.deepStrictEqual(bridge.checked(m, saved, "x", "n", "a\nb"), { s: true, n: "a\nb" });
assert.deepStrictEqual(saved, { s: true });
assert.throws(() => bridge.checked(m, saved, "x", "zzz", 1), /no such setting/);
assert.throws(() => bridge.checked(m, saved, "x", "s", "yes"), /bad value/);
assert.throws(() => bridge.checked(m, saved, "x", "c", "z"), /bad value/);
assert.doesNotThrow(() => bridge.checked(m, saved, "x", "c", "b"));
assert.throws(() => bridge.checked(m, saved, "x", "a", true), /bad value/); // an action stores nothing

// 3. rules are per scheme: a claude-ui rule rewrites claude-ui responses only
(async () => {
  const h = async () => new Response("var v=1;", { headers: { "content-type": "text/javascript" } });
  const rules = [{ ext: "e", scheme: "claude-ui", match: "^/main_window/.*\\.js$", find: "v=1", replace: "v=2", count: 1 }];
  const ui = wrapHandler(h, () => rules, () => {}, "claude-ui"), app = wrapHandler(h, () => rules, () => {});
  assert.strictEqual(await (await ui({ url: "claude-ui://bundle/main_window/a.js" })).text(), "var v=2;");
  assert.strictEqual(await (await app({ url: "app://localhost/main_window/a.js" })).text(), "var v=1;");
  console.log("bridge.test ok");
})();
