# How it works

The patcher adds one `require` of our loader to the app, on the user's PC. Everything else is done by the loader and its extensions.

## Folders

| Folder | What is in it |
|---|---|
| `loader/` | the core, runs inside the app |
| `extensions/` | built-in extensions, always on |
| `patcher/` | installs, patches and updates the app (Rust) |
| `build/` | dev build, and the Linux `.deb` |
| `scripts/` | release checks and boot tests |
| `tests/` | unit and DOM tests, plus one test extension per hook |
| `dev/` | development tools, not in releases; `dev/drive/` runs scripts inside a dev build |

### Inside `loader/`

| File | Job |
|---|---|
| `boot.js` | hooks, injection, IPC bridge, extension API |
| `source.js` | checked regex patches |
| `profile.js` | data folder and sign-in routing |
| `install.js` | zip and GitHub installs |
| `guard.js` | crash guard |
| `preload.js` | gives pages `window.cdx.invoke` |
| `update.js` | updates |

### Built-in extensions

- `settings-panel`: the Extensions page in Settings
- `about-version`: shows the version in About
- `update-button`: shows the update button at once
- `themes`: the Themes page and the Ctrl+Shift+T picker

### Themes

`themes/engine.js` puts the active theme on the app's own pages with `insertCSS`, never on third-party pages.
Pop-outs are `about:blank` windows whose `opener` is null, so they are noted when an app page creates them
(`did-create-window`). A backdrop scene is inline SVG whose `<style>` would apply to the whole page, so
`css.js` holds its selectors and keyframe names to the backdrop. A scene drawn only for light or only for dark is off
in the other mode. 
Themes are data. `sources.js` downloads them: the index's own bundles are hash-checked zips, Noctalia and the
repos you add are read at a commit, and a failed download keeps the old copy. `CDX_THEMES_URL` points at another
index. A theme that gives only a few colors (surface, text, accent, ...) is expanded on your PC: `make-colors.mjs`
lays out the color ramps and the table in `colors.js` picks a stop for each variable the app reads. CSS from an added
repo, link or zip applies only after you allow that exact text.

Your own themes are two more sources. `own.js` reads `themes.d/` in the app's data folder and watches it: any
write there, a file named `reload` included, loads it again and repaints. A file that does not parse keeps what it
last held and is named on the page. `added.js` installs link and zip themes, all of a download or none of it. An
overlay is merged into the active theme's colors before painting, and `messageStyle` becomes extra rules in
`css.js`. The choice is kept in `cdx-themes.json` in the
data folder. A preview is the same painting with a palette held in memory (and `mode.js` holding the pages' `data-mode` to match); its bar (`bar.html`) is a view of its own
over the window, which the engine never themes. `extensions/themes/NOTICE` has the licences of the ported files.

## Hooks

What an extension can reach. All run in the real app unless noted.

| Hook | Manifest key | Reaches |
|---|---|---|
| window | `main` + `api.windowOptions(fn)` | new window options |
| source | `patches` | main-process and worker files |
| worker | automatic for subfolder patches | utility processes |
| asset | `assets` | files served to pages (unit-tested only) |
| preload | `preload` | every session |
| IPC | `api.handle` + `window.cdx.invoke` | page to main process |
| saved state | `window.cdx.setOption` | `cdx.json` |
| page | `page`, `css`, `options` | claude.ai, claude.com, app://localhost |

Field details: [extension-format.md](extension-format.md).

## Patching the app

- The patcher adds one line to `index.pre.js` and puts the loader in `resources/cdx`.
- On Windows it also rewrites the exe's integrity record.
- Every patch says how many matches it expects.
- A wrong count turns off **only that extension**.
- Results are cached in `cdx-cache.json`.

## Where extensions come from

1. **Built in**, in `resources/cdx/extensions`.
2. **Your folder:** `<userData>\cdx-extensions\<name>\`.
3. **Install:** a GitHub URL, a `.zip` URL or a local `.zip`.
4. **Catalog:** downloads are checked against a sha256.

Anything that runs code needs your approval. See [Trust](extension-format.md#trust).

## Updates on Windows

1. The app looks for a newer payload in this repo's releases.
2. It runs `cdx-patcher prepare`, which checks the signature and builds the new app beside the running one. A new Claude version from Anthropic counts too.
3. It shows **Relaunch to update**.
4. On restart the patcher swaps the two.

- A build that fails to start is rolled back on the next launch.
- Pre-releases are never offered.
- A copy the patcher did not install does not update.
- To try it without publishing: serve releases locally and set `CDX_UPDATE_TEST_URL`.

Linux uses apt: [linux.md](linux.md#updates).

## Working on the loader

> Always run a dev build with `--user-data-dir=<a test folder>`, or it uses your real profile.

The log is `cdx.log` in that folder.

```bash
node tests/source.test.js
node tests/bridge.test.js
node tests/install.test.js
node tests/settings-dom.test.mjs   # needs Chrome
```

## Notes for later

- **Spawn hook:** not built. A source patch on `buildSessionEnv` covers the one need so far.
- **`utilityProcess.fork`** is patched by assignment. A Proxy clashed with the app's own wrapper and overflowed the stack.
- **The loader patches `fs.readFileSync`** because the app compiles its code in a way `Module._compile` never sees.
