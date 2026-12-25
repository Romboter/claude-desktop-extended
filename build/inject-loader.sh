#!/usr/bin/env bash
# Put the loader and core extensions beside app.asar, and one require of them into the extracted archive:
#   inject-loader.sh <extracted app.asar dir> <resources dir>
# Only that line is inside the archive, so a loader change needs no new integrity record.
set -euo pipefail
REPO="$(readlink -f "$(dirname "$0")/..")"
B="$1/.vite/build"; C="$2/cdx"
# one line after the "use strict"; prologue of index.pre.js (claude-desktop-extra's windows_profiles does the same)
node - "$B/index.pre.js" <<'JS'
const fs = require("fs"), assert = require("assert");
const p = process.argv[2], s = fs.readFileSync(p, "utf8"), head = '"use strict";';
assert(s.startsWith(head), "index.pre.js no longer starts with the use strict prologue");
assert(!s.includes("cdx/loader/boot.js"), "the loader is already in");
fs.writeFileSync(p, head + 'require("../../../cdx/loader/boot.js");' + s.slice(head.length));
JS
rm -rf "$C"; mkdir -p "$C"; cp -a "$REPO/loader" "$C/loader"; cp -a "$REPO/extensions" "$C/extensions"
for f in "$C/loader/boot.js" "$C"/extensions/*/*.js; do
  node --check "$f" 2>/dev/null || [ "$(basename "$f")" = page.js ] || { echo "ERROR: syntax error in $f" >&2; exit 1; }
done
rm -rf "$1/compile-cache"
