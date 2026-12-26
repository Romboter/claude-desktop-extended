# Drive (development only)
A small extension that runs JavaScript you drop in a folder inside Electron's main process and writes the result back. For scripted checks of a dev build: clicks, page JavaScript, screenshots. Releases do not include anything under `dev/`.

**Risk:** anyone who can write that folder controls the app and the signed-in account. Use a dev copy only.

## Use
1. Copy `extension/` to `<dev app>/resources/cdx/extensions/cdx-drive`.
2. Make an empty folder and launch the dev app (with its own `--user-data-dir`) with `CDX_DRIVE_DIR` set to it. Without the variable the extension does nothing.
3. `CDX_DRIVE_DIR=<that folder> bash dev/drive/run.sh script.js`

A script is the body of an async function with `electron`, `fs`, `dir` and the helpers in `lib.js` (`page`, `main`, `js`, `key`, `click`, `sleep`, `shot`, `quit`). `return` a value to see it, e.g. `return await js("document.title")`.

Screenshots can show chat titles and conversations; do not commit them. Delete the extension from the dev app when finished.
