#!/usr/bin/env bash
# Download Anthropic's official Linux .deb and verify it: fetch-deb.sh <out dir> [version]   (CDX_ARCH=arm64 for ARM)
# Signed Release -> Packages hash -> .deb hash. The last line printed is the file. Needs curl, gpg, gpgv, node.
set -euo pipefail
REPO="$(readlink -f "$(dirname "$0")/..")"
OUT="$(readlink -f -m "$1")"; mkdir -p "$OUT"
BASE=https://downloads.claude.ai/claude-desktop/apt/stable
ARCH="${CDX_ARCH:-amd64}"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
die() { echo "ERROR: $*" >&2; exit 1; }

for f in Release Release.gpg "main/binary-$ARCH/Packages"; do curl -fsSL --retry 3 -o "$W/${f##*/}" "$BASE/dists/stable/$f"; done
gpg --homedir "$W" --batch --quiet --dearmor -o "$W/key.gpg" "$REPO/packaging/linux/anthropic-apt-key.asc"
gpgv --homedir "$W" --keyring "$W/key.gpg" "$W/Release.gpg" "$W/Release" 2>"$W/gpgv.log" || { cat "$W/gpgv.log" >&2; die "Release is not signed by Anthropic's key"; }
until="$(sed -n 's/^Valid-Until: //p' "$W/Release")"
[ -z "$until" ] || [ "$(date -d "$until" +%s)" -gt "$(date +%s)" ] || die "Release expired on $until"
want="$(awk -v p="main/binary-$ARCH/Packages" '/^SHA256:/{f=1;next} /^[^ ]/{f=0} f && $3==p{print $1}' "$W/Release")"
[ -n "$want" ] && echo "$want  $W/Packages" | sha256sum -c --quiet - || die "Packages does not match the signed Release"

read -r version file sha256 < <(node "$REPO/scripts/release-check.js" parse-packages "$W/Packages" ${2:+"$2"}) || true
[ -n "${sha256:-}" ] || die "no package to download"
deb="$OUT/${file##*/}"
if ! echo "$sha256  $deb" | sha256sum -c --quiet - >/dev/null 2>&1; then
  curl -fsSL --retry 3 -o "$deb.part" "$BASE/$file"
  echo "$sha256  $deb.part" | sha256sum -c --quiet - || die "download does not match Packages"
  mv "$deb.part" "$deb"
fi
echo "verified claude-desktop $version"
echo "$deb"
