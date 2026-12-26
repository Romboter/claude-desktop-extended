# Themes Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Themes page and quick picker that restyle the whole Claude app with the 57 non-Noctalia themes from `claude-desktop-extra`, downloaded from our themes repo.

**Architecture:** A core extension `extensions/themes/` whose `main.js` ports the fork's engine (CSS via `webContents.insertCSS`, spinner and backdrop injectors) and whose `page.js` adds a Themes entry to Settings. Themes live in a new repo and arrive as one hash-pinned bundle.

**Tech Stack:** Node (Electron main process), plain JS page scripts, `node:assert` tests run with `node tests/<file>`, headless Chrome for DOM tests. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-themes-design.md`

**Fork (source to port from):** `C:\claude\repos\claude-desktop-extra` (MIT). Its engine is `patches/core/add_feature_custom_themes.nim`; the JavaScript is inside Nim string literals.

## One departure from the spec

The spec converts the fork's themes to the color helper's names when publishing. This plan **keeps the fork's variables as they are in phase 1** and moves the helper to phase 2, where the first few-color themes appear. The fork themes set about 130 tokens with separate background and text ramps; the helper takes 101 inputs with one gray ramp, so converting would lose detail. Task 1 still tests the helper's names. Approving this plan approves the change, and Task 10 updates the spec.

## Global Constraints

- App repo: `C:\claude\repos\claude-desktop-extended`, work on a new branch `themes` from `clean/main`.
- Themes repo (new, local): `C:\claude\repos\claude-desktop-extended-themes`. Creating it on GitHub or pushing needs the user's permission.
- LF line endings. Commit steps run only if the user has asked for commits; never push without asking.
- Never launch a built app without `--user-data-dir`. Use the dev copy in `C:\claude\scratch\cdx-dev`.
- Works on Windows and Linux. Never theme third-party pages in the browser pane.
- No themes bundled with the app. Offline text, exactly: `You need an internet connection to download themes`
- Theme ids are `<source>/<name>`, for example `claude/gta-vi`. Names match `/^[a-z0-9][a-z0-9_-]{0,63}$/i`. `""` means Claude default.
- `extends` depth limit 8; cycles ignored.
- With reduced motion, or animations off, nothing animates.
- A theme with a script, `@import` or a remote `url()` is refused.
- Keep the fork's MIT notice on ported files, and Anthropic's Apache-2.0 notice on backdrop scenes.

## Review Focus

- Download cut off or hash mismatch: previous themes stay usable, Retry is offered (Task 4).
- `cdx-themes.json` corrupt or hand-edited: app starts, Claude default, one log line (Task 3).
- Active theme id no longer in the bundle after an update: falls back to Claude default, page says which theme is gone (Task 6).
- Light/dark switched while a theme is active: the other palette shows without restart (Task 6).
- A window opened after a theme was applied (pop-out, Quick Entry, About) is themed too (Task 6).

## Files

| File | Responsibility |
|---|---|
| `extensions/themes/manifest.json` | `core: true` extension |
| `extensions/themes/store.js` | Config, theme loading, `extends`, validation (pure) |
| `extensions/themes/sources.js` | Index fetch, bundle download, hash check |
| `extensions/themes/css.js` | Theme to stylesheet (pure, ported) |
| `extensions/themes/engine.js` | Apply to every window |
| `extensions/themes/spinner.js`, `backdrop.js`, `scenes.js` | Fork's injectors, copied |
| `extensions/themes/main.js` | Wires the above; page channels; quick picker |
| `extensions/themes/page.js`, `page.css` | Themes page |
| `extensions/themes/picker.html`, `picker-preload.js` | Quick picker window |
| `extensions/settings-panel/page.js` | Accept extra nav entries |

---

### Task 1: Prove theming works on Windows (gate)

The fork's engine returns early unless `process.platform === "linux"`. Nothing else starts until this passes.

**Files:** Create `C:\claude\scratch\cdx-dev\app\resources\cdx\extensions\theme-probe\{manifest.json,main.js}` (throwaway, not committed).

- [ ] **Step 1:** Write a core extension whose `start(api)` applies, via `webContents.insertCSS` on `dom-ready` for every window, the fork's `__cdb_block` output and element overrides for the `gta-vi` theme from `js/gaming_themes.json`.
- [ ] **Step 2:** Add a second variant (env `PROBE=helper`) that instead sets `--cds-neutral-<N>` from the helper's `gray-<N>` values for one loud palette.
- [ ] **Step 3:** Launch the dev copy and screenshot both variants: Chat, Code tab with side panel open, Cowork, Settings dialog, Quick Entry, About, title bar; light and dark.
- [ ] **Step 4:** Log every window's URL; record which URLs the engine must include and which belong to third-party pages.
- [ ] **Step 5 (gate):** Show the user the screenshots. **Pass:** the fork variant colors Chat, Code and side panels like the fork's own screenshots. **Fail:** stop and revise this plan. Record the helper variant's result in the spec for phase 2.

### Task 2: Themes repo and bundle build

**Files:** Create in the themes repo: `themes/<name>/theme.json` (57), `scripts/import-fork.js`, `scripts/build.js`, `tests/build.test.js`, `README.md`, `LICENSE`, `NOTICE`.

**Interfaces:**
- Produces `theme.json`: `{name, title, version: "1.0.0", description?, author, repository, info?, tags: [], category?, hidden?, light, dark, spinner?, backdrop?, chatFont?, customCss?, extends?}` (fork variable names), and a `CHANGELOG.md` beside it, included in the bundle.
- Produces `dist/claude-<sha8>.zip` containing `themes/<name>/theme.json`, and `dist/index.json`:
  `{version:1, sources:[{id:"claude", title:"Claude Extended", version:"<sha8>", url, sha256, themes:[{name, title, light:["#rrggbb",x3], dark:[x3]}]}]}`
- Swatches are `--bg-100`, `--text-000`, `--accent-brand`, converted from `H S% L%`.

- [ ] **Step 1:** `scripts/import-fork.js <fork dir>` writes the 57: gaming (13), linux (15), scene (21) JSON files and the 8 built-ins read out of the `__cdb_builtins` literal in the `.nim` file. `category` gaming/linux/scenes becomes a tag; `blurb` becomes `description`.
- [ ] **Step 2: Failing test** `tests/build.test.js`:
```js
assert.strictEqual(index.sources[0].themes.length, 57);
assert.strictEqual(sha256(zip), index.sources[0].sha256);
assert.deepStrictEqual(build(dir).index, build(dir).index); // deterministic
for (const t of index.sources[0].themes) assert(t.light.length === 3 && t.dark.length === 3, t.name);
```
- [ ] **Step 3:** Run `node tests/build.test.js`; expect FAIL (no `build`).
- [ ] **Step 4:** Implement `build(dir) -> {zip: Buffer, index}`, reusing `zip()` from the extensions repo's `scripts/build.js` (copy it).
- [ ] **Step 5:** Run; expect PASS. Commit.

### Task 3: Theme store

**Files:** Create `extensions/themes/store.js`; Test `tests/themes-store.test.js`.

**Interfaces — Produces:**
- `readConfig(file) -> {active:"", previous:"", favorites:[], backdrop:"", animations:true, frostPanel:false, frostField:false}`
- `writeConfig(file, cfg)` (temp file then rename)
- `loadThemes(rootDir) -> Map<id, theme>` (`rootDir/<source>/<name>/theme.json`)
- `resolve(id, themes) -> theme | null`
- `validate(theme) -> string | null` (reason it is refused)

- [ ] **Step 1: Failing tests**
```js
fs.writeFileSync(f, "{nope"); assert.strictEqual(store.readConfig(f).active, "");
const m = new Map([["claude/a", {light:{"--bg-000":"0 0% 1%","--bg-100":"0 0% 2%"}, spinner:{paths:[]}}],
                   ["claude/b", {extends:"a", light:{"--bg-000":"0 0% 9%"}}]]);
const b = store.resolve("claude/b", m);
assert.strictEqual(b.light["--bg-000"], "0 0% 9%");
assert.strictEqual(b.light["--bg-100"], "0 0% 2%");
assert(b.spinner);
m.set("claude/c", {extends:"c", light:{}}); assert(store.resolve("claude/c", m)); // cycle ignored
assert.strictEqual(store.resolve("claude/zz", m), null);
assert(store.validate({customCss:"@import 'x';"}));
assert(store.validate({customCss:"a{background:url(https://x/y.png)}"}));
assert(store.validate({backdrop:{svg:"<svg><script/></svg>"}}));
assert(store.validate({backdrop:{svg:'<svg onload="x()"/>'}}));
assert.strictEqual(store.validate({light:{}, customCss:"a{color:red}"}), null);
```
- [ ] **Step 2:** Run `node tests/themes-store.test.js`; expect FAIL.
- [ ] **Step 3:** Implement. Port `__cdb_effective`, `__cdb_variants`, `__cdb_ownVariants`; inherited keys are `chatFont, spinner, backdrop, customCss`.
- [ ] **Step 4:** Run; expect PASS. Commit.

### Task 4: Download

**Files:** Create `extensions/themes/sources.js`; Modify `loader/install.js` (also export `inspectTree` and `unzipCommand`); Test `tests/themes-sources.test.js`.

**Interfaces — Produces:**
- `fetchIndex(url, fetchFn) -> Promise<index>`
- `download(source, rootDir, fetchFn) -> Promise<{version}>`: verifies `sha256`, unpacks to a temp dir, validates each theme (refused ones are skipped and logged), then renames over `rootDir/<source.id>`; writes `rootDir/<source.id>/source.json`.
- `installed(rootDir, id) -> version | null`

Index URL: `process.env.CDX_THEMES_URL` or `https://raw.githubusercontent.com/Romboter/claude-desktop-extended-themes/main/index.json`.

- [ ] **Step 1: Failing tests** (zips built as in `tests/install.test.js`, fake `fetchFn`):
```js
await sources.download(src, root, ok); assert(fs.existsSync(path.join(root,"claude","a","theme.json")));
await assert.rejects(sources.download({...src, sha256:"0".repeat(64)}, root, ok), /hash/);
assert(fs.existsSync(path.join(root,"claude","a","theme.json"))); // old copy survives
await assert.rejects(sources.download(src, root, offline));
assert.strictEqual(sources.installed(root,"claude"), src.version);
```
A theme with `@import` in the bundle is absent after download; its neighbours are present.
- [ ] **Step 2:** Run; expect FAIL. **Step 3:** Implement. **Step 4:** Run with `node tests/install.test.js` too; expect PASS. Commit.

### Task 5: Stylesheet

**Files:** Create `extensions/themes/css.js`; Test `tests/themes-css.test.js`, fixtures `tests/fixtures/themes/{gta-vi,catppuccin-mocha}.json`.

**Interfaces — Produces:** `build(theme, opts) -> {css, chrome:{light,dark}, spinner, backdrop}` with `opts = {dark, animations, backdrop, frostPanel, frostField}`.

- [ ] **Step 1: Golden output first.** Extract the fork's `__cdb_toCss`/`__cdb_buildCss` chain from the `.nim` literals into a scratch script, run it on the two fixtures, save `tests/fixtures/themes/*.css`.
- [ ] **Step 2: Failing test:** `assert.strictEqual(css.build(fixture, {dark:false, animations:true}).css, golden)`; plus `animations:false` output matches `/animation:none/`, and `chrome.dark` matches `/^#[0-9a-f]{6}$/`.
- [ ] **Step 3:** Run; expect FAIL. **Step 4:** Port `__cdb_block` through `__cdb_buildCss` and `__cdb_chatComposerCss` into `css.js`, dropping config reads, overlay and Linux-only paths. **Step 5:** Run; expect PASS. Commit.

### Task 6: Engine

**Files:** Create `extensions/themes/engine.js`, `main.js`, `manifest.json`; Test `tests/themes-engine.test.js`.

**Interfaces:**
- Consumes Tasks 3–5.
- Produces `createEngine({electron, build, getTheme, getOptions, log}) -> {apply(): Promise<void>, attach(), ours(url): boolean}`; `ours` uses the URL list recorded in Task 1.
- Produces channels (via `api.handle`): `state() -> {active, previous, missing, options, favorites, sources:[{id,title,installed,error}], themes:[{id,title,description,tags,light,dark,version,author,repository,info,changelog,backdrop}]}` (`hidden` themes are left out of `themes`), `apply(id)`, `back()`, `favorite(id,on)`, `options(patch)`, `sync() -> state`.

`manifest.json`: `{"name":"themes","title":"Themes","version":"0.1.0","description":"Recolor and restyle the whole app.","author":"Romboter","repository":"https://github.com/Romboter/claude-desktop-extended/tree/main/extensions/themes","main":"main.js","page":"page.js","css":"page.css","core":true}`

- [ ] **Step 1: Failing tests** with a fake `electron` (webContents that record `insertCSS`/`removeInsertedCSS`):
```js
await engine.apply(); assert.strictEqual(claude.inserted.length, 1); assert.strictEqual(thirdParty.inserted.length, 0);
await engine.apply(); assert.strictEqual(claude.removed.length, 1); // no stacking
later.emit("dom-ready"); assert.strictEqual(later.inserted.length, 1); // window opened afterwards
nativeTheme.shouldUseDarkColors = true; nativeTheme.emit("updated"); await tick(); assert(claude.inserted.at(-1) !== claude.inserted[0]);
theme = null; await engine.apply(); assert.strictEqual(claude.live.size, 0); // Claude default leaves no trace
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Paint the Windows and Linux title bar overlay from `chrome` (port `__cdb_paintWindow`), restoring the stock overlay on default. A missing active id applies nothing and sets `state().missing`.
- [ ] **Step 4:** Run; expect PASS. Also `node tests/trust.test.js`.
- [ ] **Step 5:** Delete the probe, copy `extensions/themes/` into the dev copy, launch, set `active` in `cdx-themes.json`, confirm the window is themed. Commit.

### Task 7: Spinner, backdrop, scenes, frost

**Files:** Create `extensions/themes/{spinner.js,backdrop.js,scenes.js}` from the fork's `js/spinner_injector.js`, `js/backdrop_injector.js`, `js/backdrop_scenes.js`; Modify `engine.js`; extend `tests/themes-engine.test.js`.

- [ ] **Step 1: Failing test:** applying a theme with a spinner calls `executeJavaScript` with a string containing `__cdbSpinnerApply`; applying default calls it with `null`; `backdrop:"off"` passes no scene.
- [ ] **Step 2:** Run; FAIL. **Step 3:** Copy the three files unchanged with their headers, call them as the fork's `__cdb_applyTheme` payload does. With `animations:false` or reduced motion, pass the still variant. **Step 4:** Run; PASS.
- [ ] **Step 5:** In the dev copy: a spinner theme, a backdrop theme, both frost switches, Windows "animation effects" off. Commit.

### Task 8: Themes page

**Files:** Modify `extensions/settings-panel/page.js` (`makeItems`, `show`); Create `extensions/themes/{page.js,page.css}`; Test `tests/themes-dom.test.mjs`, extend `tests/settings-dom.test.mjs`.

**Interfaces:**
- Produces in settings-panel: items are `NAV_ITEMS.concat(window.__cdxNavPages || [])`; an entry is `{kind, label, icon, render(panel, target)}`; `show()` calls `item.render || renderExtensions`.
- Themes `page.js` pushes `{kind:"themes", label:"Themes", icon, render}`.

- [ ] **Step 1: Failing tests** (harness as `settings-dom.test.mjs`, fake `window.cdx.invoke` returning a fixed `state`): nav shows "Themes" after "Extensions"; first row is the active theme, then "Claude default", then favorites; clicking a radio or swatch calls `apply(id)`; clicking a name opens details and does not call `apply`; search and tag filters narrow rows; `state.sources[0].error` shows the offline text and a Retry button calling `sync`; rows are one `role="radiogroup"` and each swatch pair has an `aria-label`.
- [ ] **Step 2:** Run `node tests/themes-dom.test.mjs`; FAIL.
- [ ] **Step 3:** Implement, using the `cdx-*` classes of `settings-panel/page.css`. Contents per spec "The Themes page": show filter (All, Favorites), tag filter, hover star, "Back to previous theme" toast, details page with light and dark mock chat, Options (backdrop, frosted panel, frosted field, animations). Calling `sync()` on first render performs the first download. Source filter, "Added by you", wallpaper colors and the Sources page are phase 2.
- [ ] **Step 4:** Run both DOM tests; PASS.
- [ ] **Step 5:** In the dev copy with `CDX_THEMES_URL` pointing at the local `dist/index.json` (the dev `boot.js` hook serves `https://dev.local/`): click through, then disconnect and check the offline text. Commit.

### Task 9: Quick picker

**Files:** Create `extensions/themes/{picker.html,picker-preload.js}` from the fork's `js/theme_picker_page.html` and `js/theme_picker_preload.js`; Modify `main.js`; Test extend `tests/themes-engine.test.js`.

- [ ] **Step 1: Failing test:** `before-input-event` with `{type:"keyDown", control:true, shift:true, key:"T"}` opens one window; a second press focuses it.
- [ ] **Step 2:** Run; FAIL. **Step 3:** Port `patches/community/add_feature_theme_picker.nim`'s handler; point the preload at the same functions as the page channels; drop overlay controls; first open runs `sync()` and shows the offline text with Retry. No theme CSS is applied to the picker window.
- [ ] **Step 4:** Run; PASS. In the dev copy, Ctrl+Shift+T from Chat and Code; check it does not clash with the `custom-shortcuts` extension. Commit.

### Task 10: Docs and the done checks

**Files:** Modify `CLAUDE.md` (add `themes` to the core list and say why), `docs/how-it-works.md`, `README.md`, `NOTICE` or `LICENSE` notes, the spec.

- [ ] **Step 1:** Update the spec: helper and conversion move to phase 2; a failed download leaves the source as it was; a missing `extends` base is named, not fetched; wallpaper colors are phase 2.
- [ ] **Step 2:** Run every test: `for t in tests/*.test.js tests/*.test.mjs; do node "$t"; done`. Expected: all pass.
- [ ] **Step 3:** In the dev copy, apply all 57 by script through the `apply` channel, screenshot each in light and dark, and look through them. Claude default leaves no trace; reduced motion stops all animation.
- [ ] **Step 4:** Report results and failures to the user. Commit.
