#!/usr/bin/env bash
# The Linux package: only this project's files. It patches a copy of the official claude-desktop on the user's
# machine (packaging/linux/deb/rebuild.sh). build-deb.sh <patcher binary> <amd64|arm64> <number> <out dir>
set -euo pipefail
umask 022
REPO="$(readlink -f "$(dirname "$0")/..")"
PATCHER="$(readlink -f "$1")"; ARCH="$2"; N="$3"; OUT="$(readlink -f -m "$4")"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
chmod 755 "$W"
D="$W/usr/share/claude-desktop-extended"
mkdir -p "$D" "$W/DEBIAN" "$OUT"
cp -a "$REPO/loader" "$REPO/extensions" "$D/"
cp -a "$REPO/packaging/linux/extensions/." "$D/extensions/" # core extensions of the Linux build only
install -m755 "$PATCHER" "$D/cdx-patcher"
install -m755 "$REPO/packaging/linux/deb/rebuild.sh" "$D/rebuild.sh"
install -m755 "$REPO/packaging/linux/deb/postinst" "$REPO/packaging/linux/deb/postrm" "$W/DEBIAN/"

# updates: our releases as a flat apt repository (build/apt-repo.sh), trusted for this source only
install -Dm644 "$REPO/packaging/linux/cdx-apt-key.asc" "$W/usr/share/keyrings/claude-desktop-extended.asc"
mkdir -p "$W/etc/apt/sources.list.d"
echo "deb [arch=$ARCH signed-by=/usr/share/keyrings/claude-desktop-extended.asc] https://github.com/Romboter/claude-desktop-extended/releases/latest/download/ ./" \
  > "$W/etc/apt/sources.list.d/claude-desktop-extended.list"

# epoch 1: higher than every full-app package published before, whose versions were Claude's
cat > "$W/DEBIAN/control" <<CONTROL
Package: claude-desktop-extended
Version: 1:$N
Architecture: $ARCH
Depends: claude-desktop
Maintainer: claude-desktop-extended
Description: Extensions for Claude Desktop, added to a copy of the official app
CONTROL
echo 'interest-noawait /usr/lib/claude-desktop' > "$W/DEBIAN/triggers"
out="$OUT/claude-desktop-extended_${N}_${ARCH}.deb"
dpkg-deb --root-owner-group -b "$W" "$out" >/dev/null
echo "built $out"
