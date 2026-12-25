#!/usr/bin/env bash
# Dev build, run in WSL from the repo root: wsl bash build/dev-loop.sh
# Takes the pristine app that claude-desktop-extra's dev loop already unpacked (~/.cache/cde-dev/base),
# injects the loader into index.pre.js, repacks, swaps it into dist/dev (or CDX_DEV_DIR)
# and fixes the exe's asar integrity record.
# Add --fixtures to bundle the hook test extensions.
# Run:  claude.exe --user-data-dir=<a test folder>   (never run it without that: the default profile is the real app's)
set -euo pipefail
REPO="$(readlink -f "$(dirname "$0")/..")"
DEV="${CDX_DEV_DIR:-$REPO/dist/dev}"
C="$HOME/.cache/cdx-dev"; mkdir -p "$C" "$DEV"
die() { echo "ERROR: $*" >&2; exit 1; }
for d in "$HOME"/.cache/cde-tools/node-v*-linux-x64/bin; do PATH="$d:$PATH"; done
for x in node asar; do command -v "$x" >/dev/null || die "$x missing"; done

BASE="${CDX_BASE:-$(ls -d "$HOME"/.cache/cde-dev/base/x64-* | sort -V | tail -1)}"
[ -d "$BASE/contents" ] || die "no pristine base; run claude-desktop-extra's cde-dev-loop.sh once"
BV="$(basename "$BASE")"
if [ "$(cat "$DEV/.base" 2>/dev/null)" != "$BV" ]; then
  rm -rf "$DEV/app"; cp -a "$BASE/nupkg/lib/net45" "$DEV/app"
  rm -f "$DEV/app/squirrel.exe" "$DEV/app/claude_ExecutionStub.exe"
  cp "$BASE/nupkg/lib/net45/resources/app.asar" "$C/current.asar"
  echo "$BV" > "$DEV/.base"
fi

rm -rf "$C/work"; mkdir -p "$C/work"
cp -a "$BASE/contents" "$C/work/app.asar.contents"
R="$DEV/app/resources"; X="$DEV/app/claude.exe"
bash "$REPO/build/inject-loader.sh" "$C/work/app.asar.contents" "$R"
# --fixtures adds the test extensions (tests/fixtures/extensions) so every hook can be exercised live
[ "${1:-}" = "--fixtures" ] && cp -a "$REPO"/tests/fixtures/extensions/* "$R/cdx/extensions/"

( cd "$C/work" && asar pack app.asar.contents app.asar --unpack "{**/*.node,**/*.dll,**/*.exe}" )
rm -rf "$R/app.asar.unpacked"; cp "$C/work/app.asar" "$R/app.asar" || die "quit the running cdx instance first"
cp -a "$C/work/app.asar.unpacked" "$R/app.asar.unpacked"
node "$REPO/build/asar-integrity.js" fix-exe "$X" "$C/current.asar" "$C/work/app.asar"
cp "$C/work/app.asar" "$C/current.asar"
node "$REPO/build/asar-integrity.js" verify "$X" "$DEV/app/"
echo "built on $BV in $DEV/app; run its claude.exe with --user-data-dir=<a test folder>"
