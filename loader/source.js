"use strict";
// Source patching shared by the main process (boot.js) and worker shims. No electron dependency.
// A table is { "<path under .vite/build>": [{ ext, find, replace, count }] }; find is a regex source string.

const compiled = new Map();
function re(find) {
  let r = compiled.get(find);
  if (!r) compiled.set(find, (r = new RegExp(find, "g")));
  r.lastIndex = 0;
  return r;
}
const count = (find, text) => (text.match(re(find)) || []).length;

// Apply every patch of a file's list to text; a patch whose count changed is skipped and reported.
function apply(text, list, log, label) {
  for (const q of list) {
    if (count(q.find, text) !== q.count) { log(q.ext + " skipped in " + label + ": match count changed"); continue; }
    text = text.replace(re(q.find), q.replace);
    log(q.ext + " spliced " + label);
  }
  return text;
}

// Patch fs.readFileSync for files under buildDir. Upstream compiles its own build dir through vm.Script,
// so a Module._compile hook never sees index.js; everything reads the source through fs.
function install(fs, path, buildDir, getTable, log) {
  const orig = fs.readFileSync;
  fs.readFileSync = function (p, o) {
    const r = orig.apply(this, arguments);
    if (typeof p !== "string") return r;
    const rel = path.relative(buildDir, p).split(path.sep).join("/");
    if (rel.startsWith("..") || path.isAbsolute(rel)) return r;
    try {
      const list = (getTable() || {})[rel];
      if (!list) return r;
      const out = apply(Buffer.isBuffer(r) ? r.toString("utf8") : r, list, log, rel);
      const enc = typeof o === "string" ? o : o && o.encoding;
      return enc ? out : Buffer.from(out, "utf8");
    } catch (e) { log("source hook failed on " + rel + " " + e); return r; }
  };
  return orig;
}

// Wrap a protocol handler (app:// or claude-ui://): rules are [{ext, scheme, match, find, replace, count}],
// scheme defaults to "app", match is a regex source tested against the URL pathname. Only text bodies are rewritten.
function wrapHandler(handler, getRules, log, scheme = "app") {
  return async (request) => {
    const res = await handler(request);
    let pathname;
    try { pathname = new URL(request.url).pathname; } catch { return res; }
    const list = (getRules() || []).filter((q) => (q.scheme || "app") === scheme && new RegExp(q.match).test(pathname));
    if (!list.length || !res || !res.ok) return res;
    const type = res.headers.get("content-type") || "";
    if (!/text|javascript|json|html|css/i.test(type) && !/\.(js|css|html|json)$/.test(pathname)) return res;
    const text = apply(await res.text(), list, log, pathname);
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    return new Response(text, { status: res.status, statusText: res.statusText, headers });
  };
}

module.exports = { apply, install, wrapHandler, count };
