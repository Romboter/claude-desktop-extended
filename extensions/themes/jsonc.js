"use strict";
// JSON with comments and trailing commas: read it, or cut one property out and leave every other byte alone.
// One tokenizer and one parser serve both, so what can be read can be edited.
const TOKEN = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|[{}[\]:,]|[^\s{}[\]:,"/]+/y;

function read(text) { // -> the root node: {value, start, end, props?: Map<key, {node, start, before, after}>}
  const fail = (at) => { throw new Error("line " + text.slice(0, at).split("\n").length + ": not valid JSON"); };
  const tokens = [];
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < text.length; ) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) fail(at);
    if (!/^(\s|\/[/*])/.test(m[0])) tokens.push({ s: m[0], at });
  }
  let i = 0;
  const peek = () => (i < tokens.length ? tokens[i] : fail(text.trimEnd().length));
  const next = () => { const t = peek(); i++; return t; };
  const scalar = (t) => { try { return JSON.parse(t.s); } catch { return fail(t.at); } };

  function node(depth) {
    const open = next();
    if (depth > 100) fail(open.at);
    if (open.s !== "{" && open.s !== "[") return { value: scalar(open), start: open.at, end: open.at + open.s.length };
    const object = open.s === "{", close = object ? "}" : "]", value = object ? {} : [], props = new Map();
    let before = -1; // where the comma in front of this entry is
    while (peek().s !== close) {
      let key;
      const start = peek().at;
      if (object) {
        const k = next();
        if (k.s[0] !== '"') fail(k.at);
        key = scalar(k);
        if (peek().s !== ":") fail(peek().at);
        i++;
      }
      const child = node(depth + 1);
      const after = peek().s === "," ? next().at : -1;
      if (object) {
        Object.defineProperty(value, key, { value: child.value, enumerable: true, writable: true, configurable: true });
        props.set(key, { node: child, start, before, after });
      } else value.push(child.value);
      if (after < 0 && peek().s !== close) fail(peek().at);
      before = after;
    }
    const end = next().at + 1;
    return { value, start: open.at, end, props: object ? props : undefined };
  }

  const root = node(0);
  if (i < tokens.length) fail(tokens[i].at);
  return root;
}

const parse = (text) => read(String(text)).value;

// Cuts the property at keys, with one comma. Lines this leaves blank go with it.
function remove(text, keys) {
  let node = read(text), prop = null;
  for (const key of keys) {
    prop = node.props && node.props.get(key);
    if (!prop) throw new Error("no such entry: " + keys.join("."));
    node = prop.node;
  }
  if (!prop) throw new Error("no such entry");
  const cuts = [[prop.start, prop.node.end]];
  if (prop.after >= 0) cuts.push([prop.after, prop.after + 1]);
  else if (prop.before >= 0) cuts.push([prop.before, prop.before + 1]);
  let out = text;
  for (let [from, to] of cuts.sort((a, b) => b[0] - a[0])) {
    // take the whole line when nothing else is on it, else just the blanks up to the next thing
    const lineStart = out.lastIndexOf("\n", from - 1) + 1, rest = /^[ \t]*(\r?\n)?/.exec(out.slice(to));
    if (/^[ \t]*$/.test(out.slice(lineStart, from)) && rest[1]) { from = lineStart; to += rest[0].length; }
    out = out.slice(0, from) + out.slice(to);
  }
  return out;
}

module.exports = { parse, remove };
