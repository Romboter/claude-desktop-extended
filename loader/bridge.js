"use strict";
// Pure parts of the page bridge and the settings store, so they are testable without electron.

// A handler's first argument. Extensions reach the calling window through sender (the WebContents).
function context(e) {
  const f = e.senderFrame;
  return { url: f && f.url, sender: e.sender, frame: f, frameId: e.frameId };
}

// cdx:invoke: the sender frame must be an allowed claude page, the channel one an extension registered.
function invoke(channels, allowed, e, ext, channel, args) {
  const ctx = context(e);
  if (!allowed(ctx.url)) throw new Error("cdx: sender not allowed");
  const fn = channels.get(ext + "/" + channel);
  if (!fn) throw new Error("cdx: no such channel " + ext + "/" + channel);
  return fn(ctx, ...args);
}

const LIMITS = { text: 500, textarea: 20000, shortcut: 60 };
function valid(spec, v) {
  switch (spec.type) {
    case "switch": return typeof v === "boolean";
    case "number": return typeof v === "number" && isFinite(v) && (spec.min == null || v >= spec.min) && (spec.max == null || v <= spec.max);
    case "text": case "textarea": case "shortcut": return typeof v === "string" && v.length <= (spec.maxLength || LIMITS[spec.type]);
    case "choice": return (spec.choices || []).some((c) => c === v || (c && c.value === v));
    default: return false;
  }
}

// Check a value against the manifest's settings; returns the extension's new saved options.
function checked(m, saved, name, key, value) {
  const spec = (m.settings || []).find((x) => x.key === key);
  if (!spec) throw new Error("no such setting " + name + "." + key);
  if (!valid(spec, value)) throw new Error("bad value for " + name + "." + key);
  return Object.assign({}, saved, { [key]: value });
}

module.exports = { context, invoke, valid, checked };
