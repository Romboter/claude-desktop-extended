#!/bin/sh
# Make /usr/lib/claude-desktop-extended: a patched copy of the official app. Run by install and by the dpkg trigger.
set -eu
SRC=/usr/lib/claude-desktop DST=/usr/lib/claude-desktop-extended ME=/usr/share/claude-desktop-extended
[ -f "$SRC/resources/app.asar" ] || exit 0
rm -rf "$DST.new"
cp -a "$SRC" "$DST.new"   # a real copy: a hard link would let the patch write into the official app
mkdir -p "$DST.new/resources/cdx"
cp -a "$ME/loader" "$ME/extensions" "$DST.new/resources/cdx/"
# a Claude update we cannot patch keeps the previous copy and must not leave apt half configured
if ! "$ME/cdx-patcher" patch "$DST.new"; then
  rm -rf "$DST.new"
  echo "claude-desktop-extended: could not patch Claude $(dpkg-query -W -f='${Version}' claude-desktop); keeping the previous copy" >&2
  exit 0
fi
rm -rf "$DST"
mv "$DST.new" "$DST"
sed -e 's/^Name=Claude$/Name=Claude Extended/' -e 's/^Exec=claude-desktop /Exec=claude-desktop-extended /' \
  /usr/share/applications/com.anthropic.Claude.desktop > /usr/share/applications/claude-desktop-extended.desktop
