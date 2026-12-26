# usage: CDX_DRIVE_DIR=... bash run.sh script.js [half-seconds]   (lib.js is prepended)
: "${CDX_DRIVE_DIR:?set it to the folder the app was launched with}"
rm -f "$CDX_DRIVE_DIR/out.json"
cat "$(dirname "$0")/lib.js" "$1" > "$CDX_DRIVE_DIR/cmd.tmp" || exit 1
mv "$CDX_DRIVE_DIR/cmd.tmp" "$CDX_DRIVE_DIR/cmd.js"
for i in $(seq 1 ${2:-120}); do [ -f "$CDX_DRIVE_DIR/out.json" ] && { cat "$CDX_DRIVE_DIR/out.json"; echo; exit 0; }; sleep 0.5; done; echo TIMEOUT; exit 1
