# Writing an extension

You will make a small badge in the corner of the app, step by step.

1. [Show a badge](#1-show-a-badge)
2. [Add a setting](#2-add-a-setting)
3. [Talk to the main process](#3-talk-to-the-main-process)
4. [Package it](#4-package-it)
5. [Patch the app's code](#5-patch-the-apps-code)

All manifest fields: [extension-format.md](extension-format.md).

## Before you start

Get a build from the Releases page, or make a dev build with `build/dev-loop.sh`.

Start it on a test profile, so your real one is safe. In PowerShell, from the build's folder:

```powershell
.\claude.exe --user-data-dir=C:\cdx-test
```

| What | Where |
|---|---|
| your extensions | `C:\cdx-test\cdx-extensions\` |
| the log | `C:\cdx-test\cdx.log` |

**To reload changes:** quit from the tray icon, then run the command again.

Page-and-CSS extensions with `"live": true` can just be switched off and on.

## 1. Show a badge

Create `C:\cdx-test\cdx-extensions\my-badge\` with three files. The folder name must match `name`.

`manifest.json`

```json
{
  "name": "my-badge",
  "version": "0.1.0",
  "description": "Shows a small badge in the corner.",
  "page": "page.js",
  "css": "page.css",
  "live": true
}
```

`page.js`

```js
(() => {
  document.getElementById("my-badge")?.remove();
  if (__CDX_OPTS.enabled === false) return "off";
  const badge = document.createElement("div");
  badge.id = "my-badge";
  badge.textContent = "hello";
  document.documentElement.appendChild(badge);
  return "on";
})()
```

`page.css`

```css
#my-badge { position: fixed; right: 12px; bottom: 12px; z-index: 9999; padding: 4px 8px; border-radius: 6px; background: #d97757; color: #fff; }
```

Open **Settings → Extensions** and switch **my-badge** on. That approves it (a page script runs code). The badge appears.

### How the page script works

- It runs on every page load, so it removes the old badge first.
- `__CDX_OPTS` comes from the loader.
- When `enabled` is `false`, remove what you added.
- A script that throws shows as `failed`. To log a value, use `probe` in the manifest.
- Anthropic's pages change often:
  - find elements by `data-testid` or ARIA, not class names
  - do nothing if one is missing

## 2. Add a setting

Declare it in the manifest:

```json
{
  "name": "my-badge",
  "version": "0.2.0",
  "description": "Shows a small badge in the corner.",
  "page": "page.js",
  "css": "page.css",
  "live": true,
  "settings": [
    { "key": "text", "type": "text", "label": "Badge text", "default": "hello" }
  ]
}
```

In `page.js`, replace the `textContent` line:

```js
  badge.textContent = __CDX_OPTS.text;
```

Switch it off and on. There is now a **Badge text** box, and the badge follows what you type.

## 3. Talk to the main process

Pages cannot do some things, like read files. A `main` script can, and it answers the page.

In the manifest, add `main` and remove `live` (it now needs a restart):

```json
{
  "name": "my-badge",
  "version": "0.3.0",
  "description": "Shows a small badge in the corner.",
  "page": "page.js",
  "css": "page.css",
  "main": "main.js",
  "settings": [
    { "key": "text", "type": "text", "label": "Badge text", "default": "hello" }
  ]
}
```

`main.js`

```js
exports.start = (api) => {
  api.handle("ping", (ctx, who) => {
    api.log("ping from", ctx.url);
    return "pong " + who;
  });
};
```

`page.js`, complete:

```js
(() => {
  document.getElementById("my-badge")?.remove();
  if (__CDX_OPTS.enabled === false) return "off";
  const badge = document.createElement("div");
  badge.id = "my-badge";
  badge.textContent = __CDX_OPTS.text;
  document.documentElement.appendChild(badge);
  window.cdx?.invoke("my-badge", "ping", "page").then((reply) => { badge.title = reply; });
  return "on";
})()
```

Then:

1. Open the extension's page and choose **Approve** (`main` has full app rights).
2. Restart.
3. Hover over the badge. It says `pong page`.

### What `api` gives you

| Name | Use |
|---|---|
| `name`, `options` | your extension's name and options |
| `log(...)` | write to `cdx.log` |
| `health(state, reason)` | say it works, partly works or is broken |
| `dataDir()` | a folder for your files, kept on removal unless the user asks to delete it |
| `handle(channel, fn)` | answer a page |
| `windowOptions(fn)` | change new window options |

`main` starts after the app has read its settings. To change something read at startup, use a patch.

## 4. Package it

Zip the files. `manifest.json` goes at the top, or inside a single folder. A GitHub repo URL also works.

| Limit | |
|---|---|
| zipped size | 20 MB |
| files | 2000 |
| links | none |

Worth adding:

- `CHANGELOG.md` with a `## <version>` section, shown before installing.
- `"upstream": ["19.56.*"]`, the app versions you tested. Others will not load it.

Users install from **Settings → Extensions**. It arrives switched off.

## 5. Patch the app's code

A patch rewrites the app's code as it loads. Use it only when `page` and `main` cannot reach.

This one writes a log line when the app's main script loads:

```json
{
  "name": "my-patch",
  "version": "0.1.0",
  "description": "Logs when the app's main script loads.",
  "patches": [
    {
      "target": "index.js",
      "find": "^\"use strict\";",
      "replace": "\"use strict\";/*cdx-my-patch*/globalThis.__cdx.log('my-patch: index.js loaded');",
      "count": 1
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `target` | a file or glob under `.vite/build` |
| `find` | a regular expression |
| `count` | how many matches you expect |

Wrong count: the extension is marked `failed` and none of its patches apply. Patches need approval and a restart.

### Check before running

Unpack the app once, then check after each edit:

```sh
npx @electron/asar extract <build folder>/resources/app.asar unpacked
node scripts/count-matches.js <your extension>/manifest.json unpacked
```

### Patching minified code

Names change between releases, so:

- Anchor on strings, property names and message ids.
- Capture changing names with `([\w$]+)` and put them back with `$1`.
  - Example: `getClaudeCodeSessionManager:\(\)=>([\w$]+)`
- Match as little as you can.
- Add a marker like `/*cdx-my-patch*/` so you can find your change.

To rewrite a file served to a page, use `assets`. See `extensions/about-version`.

## When something does not work

- **Check `cdx.log`.** It shows states, script results and errors.
- **Add `"probe": "<expression>"`** to the manifest to log a value.
- **Tired of approvals?** Turn on "Trust my extensions folder".
- **App failing to start?** After two tries it turns off the newest extension.
- **Need an example?** `tests/fixtures/extensions/` has one per hook.
