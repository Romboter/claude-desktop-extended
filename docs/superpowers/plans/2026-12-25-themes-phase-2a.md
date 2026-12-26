# Themes Phase 2a (colors and sources) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add tinted-theming, Noctalia and user-added repos as theme sources, with a Sources page, update checks and CSS approval.

**Architecture:** A theme may give a few colors per mode; `colors.js` expands them through `make-colors.js` into the same `--bg-*` variables phase 1 paints, so `css.js` is unchanged. `convert.js` turns base16/base24 and Noctalia files into few-color themes. `sources.js` gains one installer per source kind, all ending in the same `root/<source>/<name>/theme.json` layout the store already loads.

**Tech Stack:** Node built-ins and Electron only. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-themes-design.md`

**Split:** Phase 2b (own themes in `themes.d/`, link and zip, live reload, wallpaper overlay, message styling, code colors, converting the fork themes to few colors, submission guide) gets its own plan after this one ships.

## Global Constraints

- No themes bundled. Offline text exactly: `You need an internet connection to download themes`.
- `make-colors.js` is copied unchanged, marked as Anthropic's in `extensions/themes/NOTICE`.
- No new dependencies. LF line endings. Never launch a built app without `--user-data-dir`.
- Noctalia palettes are never republished: downloaded from `noctalia-dev/community-palettes` at the commit our catalog pins.
- tinted-theming is MIT: keep its notice.
- Downloads: https only, 20 MB limit, hash or commit pinned, a failure leaves the old copy.
- Theme ids are `source/name`. A source that is off shows nothing; turning off the active theme's source keeps it applied.
- Sources default: Claude Extended on; tinted-theming and Noctalia off.
- Commit on branch `themes`; never push without asking. Restore the `claude://` handler after any dev-app run.

## Review Focus

- A scheme file with a missing or malformed color: that theme is skipped and logged, the rest of the source installs.
- A repo link that is not a repo, is private, or has neither format: refused with a message saying which.
- GitHub rate limit (HTTP 403/429) during an update check: silent, installed themes keep working.
- Two repos whose names produce the same source id: the second gets a suffix, neither overwrites the other.
- Removing or turning off the source that holds the active theme or a favorite: the theme stays applied, favorites are kept for later.

---

### Task 1: Few-color themes

**Files:**
- Create: `extensions/themes/make-colors.mjs` (copy of the helper; `.mjs` because it is an ES module), `extensions/themes/colors.js`, `tests/themes-colors.test.js`
- Modify: `extensions/themes/store.js` (`variants`), `extensions/themes/main.js` (load the helper before the first theme load), `extensions/themes/NOTICE`

**Interfaces:**
- Produces: `colors.ready() -> Promise<void>` (does `import("./make-colors.mjs")`); `colors.isFew(mode) -> boolean` (has `surface` and `text`); `colors.expand(mode, dark) -> {"--bg-000": "H S% L%", ...}` with every variable phase 1 themes carry (bg, text, accent, accent-pro, brand, border, danger, warning, success, oncolor, pictogram, claude-*).
- Mode format: `{surface, text, accent, danger?, success?, warning?, pro?, overrides?: {"--var": value}}`, colors as `#rrggbb`.

- [ ] Test `expand({surface:"#1e1a24", text:"#f5ede6", accent:"#e8a87c"}, true)`: returns every key found in `themes/nord` dark (list them in the test); `--bg-100` is the given surface; `--text-000` within 5% lightness of the given text; `overrides["--accent-brand"]` wins; a bad hex throws.
- [ ] Test that body text on `--bg-000`, `--bg-100`, `--bg-200` is at least 4.5:1 even when the given pair is 3:1.
- [ ] Run `node tests/themes-colors.test.js`: FAIL.
- [ ] Write `expand`: call `makeColors({label:"t", only, [only]: {gray:{anchors:{"surface-0":surface,"text-primary":text}}, roles:{accent, danger, success, warning, pro}}})`, then fill each variable from a `[variable, lightStop, darkStop]` table over `theme.inputs[mode]` (`gray-N`, `role-x-N`). Text variables that fail 4.5:1 step toward black or white.
- [ ] `variants()` expands a few-color mode, so `css.js` and swatches need no change. A theme that fails to expand is skipped like any bad theme.
- [ ] All tests pass. In the dev app, apply a few-color theme in light and dark and screenshot Chat, Code and Settings. Fix the table where it looks wrong.
- [ ] Commit.

### Task 2: Converters

**Files:**
- Create: `extensions/themes/convert.js`, `tests/themes-convert.test.js`, `tests/fixtures/themes/nord.base16.yaml`, `tests/fixtures/themes/alpenglow.noctalia.json`

**Interfaces:**
- Produces: `parseBase16(text) -> {name, author, variant, palette}` (flat `key: "value"` lines under `palette:`; no YAML library); `fromBase16(files: [{file, text}]) -> themes[]`; `fromNoctalia(name, json) -> theme`. A theme is `{name, title, author, version, light, dark}` in Task 1's mode format.

Mapping:

| Ours | base16 / base24 | Noctalia (`version: 2`) |
|---|---|---|
| surface | base00 | surface |
| text | base05 | on_surface |
| accent | base0D | primary |
| pro | base0E | tertiary |
| danger | base08 | error |
| success | base0B | terminal.normal.green |
| warning | base0A | terminal.normal.yellow |

- [ ] Test: `x-light.yaml` and `x-dark.yaml` pair into one theme `x`; a scheme with no partner uses its palette for both modes; a missing `base05` skips that scheme; Noctalia sample maps as above; names become `[a-z0-9_-]`.
- [ ] Run: FAIL. Write `convert.js`. Run: PASS. Commit.

### Task 3: Source kinds, switches and updates

**Files:**
- Modify: `extensions/themes/sources.js`, `extensions/themes/store.js` (config), `extensions/themes/main.js`, `tests/themes-sources.test.js`, `tests/themes-main.test.js`
- Themes repo: `scripts/build.js`, `tests/build.test.js`, `scripts/pins.js` (new), `.github/workflows/pins.yml` (new)

**Interfaces:**
- Consumes: `convert.fromBase16`, `convert.fromNoctalia`.
- Index entries: `{id:"claude"|"tinted", title, version, url, sha256}` (zip) and `{id:"noctalia", title, kind:"noctalia", repo:"noctalia-dev/community-palettes", commit}`.
- Config adds `on: {claude:true, tinted:false, noctalia:false}`, `repos: [{id, title, url}]`.
- Channels: `source(id, on)`, `addRepo(url)`, `removeRepo(id)`, `update(id)`; each returns `state()`.
- `state().sources`: `{id, title, on, installed, update: boolean, removable: boolean, url, error}`.

A GitHub source at a commit is fetched as `https://codeload.github.com/<owner>/<repo>/zip/<commit>`; latest commit from `https://api.github.com/repos/<owner>/<repo>/commits/HEAD`. A repo is read, in order, as: our `index.json`; `base16/`, `base24/` (yaml); Noctalia folders `<Name>/<Name>.json`. Anything else: `this repo has no theme index, base16 schemes or Noctalia palettes`. Only GitHub links.

- [ ] Tests: off source lists nothing and is not downloaded; turning on downloads; turning off keeps the active theme; `addRepo` for each of the three formats and the refusal; non-GitHub url refused; duplicate ids get `-2`; changed version or commit sets `update` and downloads nothing until `update(id)` (our catalog keeps phase 1's automatic update); 403 on the check is silent.
- [ ] Run: FAIL. Implement. Run: PASS.
- [ ] Themes repo: `build.js` also takes a tinted-theming checkout, writes `tinted-<sha8>.zip` (schemes whose text on surface is under 4.5:1 left out) and the pinned `noctalia` entry. `pins.js` updates the pinned commits; the workflow runs it weekly and opens a pull request. Test with a fixture checkout.
- [ ] Commit both repos.

### Task 4: Sources page, duplicate names, filters

**Files:**
- Modify: `extensions/themes/page.js`, `page.css`, `picker.html`, `tests/themes-dom.test.mjs`

**Interfaces:**
- Consumes: Task 3's channels and `state().sources`.

- [ ] Tests: a Sources button opens its own view with one switch per source, a link field with Add, Remove only on removable ones, the offline text beside switches when offline, an Update button when `update`; the list has a source filter and groups by source; two themes titled the same show their source name and sort together, ours first; the picker shows the source name on clashes.
- [ ] Run: FAIL. Implement with the Extensions page's existing classes. Run: PASS. Commit.

### Task 5: CSS approval for added repos

**Files:**
- Modify: `extensions/themes/main.js`, `page.js`, `picker.html`, `tests/themes-main.test.js`, `tests/themes-dom.test.mjs`

**Interfaces:**
- Config adds `cssApproved: {"source/name": sha256OfCss}`, `cssDeclined` (same shape).
- `apply(id)` on an added-repo theme with unapproved `customCss` returns `state().ask = {id, title, css}` and applies nothing; `approveCss(id, yes)` records the hash and applies (without the CSS on `no`).

- [ ] Tests: asks once; asks again when the CSS changes; `no` applies without CSS; our sources never ask; the active theme's custom CSS is off while a question shows; preview of an unapproved theme previews without its CSS.
- [ ] Run: FAIL. Implement. Run: PASS. Commit.

### Task 6: Real-app check and docs

- [ ] In the dev app: turn on tinted-theming and Noctalia, apply one of each in light and dark, add one real base16 repo by link, check Sources and the picker.
- [ ] Update the spec's Colors section (mapping targets our variables), `README.md`, `docs/how-it-works.md`. Commit.
