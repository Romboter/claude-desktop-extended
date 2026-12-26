// node tests/themes-jsonc.test.js. JSONC reading, and cutting one entry out without touching the rest.
const assert = require("assert");
const jsonc = require("../extensions/themes/jsonc");

assert.deepStrictEqual(jsonc.parse('\uFEFF{ /* a */ "u": "http://x//y", // b\n "l": [1,2,], }'), { u: "http://x//y", l: [1, 2] });
assert.deepStrictEqual(jsonc.parse('{"a":[true,null,-1.5e2,"\\"}"],"__proto__":{"x":1}}'), JSON.parse('{"a":[true,null,-1.5e2,"\\"}"],"__proto__":{"x":1}}'));
for (const bad of ["{ a: 1 }", "", "{", '{"a":1} x', "[,]", '{"a":1,,}', '{"a" 1}', '{"a":"open}', "{ /* open"]) assert.throws(() => jsonc.parse(bad), /line \d/, bad);
assert.throws(() => jsonc.parse('{\n// c\n"a": }'), /line 3/);

const src = '{\n  // keep me\n  "themes": {\n    "a": { "x": "}" }, // about a\n    /* about b */\n    "b": {}\n  }\n}\n';
const cut = jsonc.remove(src, ["themes", "b"]);
assert.deepStrictEqual(jsonc.parse(cut), { themes: { a: { x: "}" } } });
for (const line of ["// keep me", "// about a", "/* about b */", '"a": { "x": "}" }']) assert(cut.includes(line), line);
assert(src.startsWith(cut.slice(0, cut.indexOf('"a": { "x": "}" }')))); // untouched before the cut
assert.deepStrictEqual(Object.keys(jsonc.parse(jsonc.remove(src, ["themes", "a"])).themes), ["b"]);
assert(jsonc.remove(src, ["themes", "a"]).includes("// keep me"));
assert.throws(() => jsonc.remove(src, ["themes", "zz"]), /no such/);
assert.throws(() => jsonc.remove(src, ["nope", "a"]), /no such/);

// every byte but the entry's own lines stays
const three = '\uFEFF{\r\n  "a": 1,\r\n  "b": {\r\n    "c": 2\r\n  },\r\n  "d": 3\r\n}\r\n';
assert.strictEqual(jsonc.remove(three, ["b"]), '\uFEFF{\r\n  "a": 1,\r\n  "d": 3\r\n}\r\n');
assert.strictEqual(jsonc.remove('{"a":1,"b":2,"c":3}', ["b"]), '{"a":1,"c":3}');
assert.strictEqual(jsonc.remove('{"a":1,"b":2}', ["b"]), '{"a":1}');
console.log("themes jsonc ok");
