# Themes Phase 2b (own themes, overlay, message styling) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users add their own themes (folder, link, zip) with live reload and visible errors, lay wallpaper colors over the active theme, and give themes message styles.

**Architecture:** Own themes are two more sources in the same `Map "source/name" -> theme`: `own/*` read from `<userData>/themes.d/`, and `added/*` installed under the themes data folder. They go through the same `validate` and few-color expansion, so `css.js`, the engine and the picker need no new paths. The overlay is a color merge in `getTheme`; message styles are extra rules from `css.js`.

**Tech Stack:** Node built-ins and Electron only. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-themes-design.md`

**Before you start:** Phase 2a must be committed, including its real-app check. Read `page.js` and `main.js` as they are then; the names below are from commit `06555b6`. The submission guide is written separately and is not here.

## Global Constraints

- Own themes: JSON or JSONC files in `<userData>/themes.d/`, one theme per file or a `themes` map. Comments survive when the app writes to a file.
- A change in `themes.d/` shows within about a second.
- A theme file that fails to parse or is refused is named on the Themes page with the reason, and in the log. It never blocks startup.
- Remote `url()`, `@import` and scripts are refused, in own themes too. Every new string that reaches CSS is checked.
- Custom CSS from link or zip asks for approval, and again when it changes. `themes.d/` never asks.
- Your own themes are left as written: no contrast adjustment.
- Colors a person or tool writes (`overrides`, overlays) accept `#rrggbb` as well as `H S% L%`.
- Removing never destroys a file the user wrote, and keeps the favorite and CSS answer.
- Downloads: https only, 20 MB limit, a failure leaves the old copy. Zips go through `inspectTree`.
- A plain name in `extends` looks in the theme's own source, then ours.
- No new dependencies. LF line endings. Never launch a built app without `--user-data-dir`. Restore the `claude://` handler after any dev-app run.
- Commit on branch `themes` only when the user has asked for commits; never push without asking.
- If `store.js` validation changes, copy it into the themes repo's `scripts/validate.js`.

## Review Focus

- A `themes.d/` file saved half-way or broken while its theme is active: the last good version stays applied and the page names the file and line (Tasks 2, 6).
- A generator writing tmp-then-rename many times a second, or `themes.d/` deleted and made again: one reload per burst, watching continues (Task 3).
- A `messageStyle` value such as `red;}*{display:none` or `url(https://…)`: the theme is refused (Task 7).
- A downloaded theme whose message text matches its bubble: refused (Task 7).
- Removing one theme from a commented map file: every other byte of the file is unchanged (Task 1).

## Files

| File | Responsibility |
|---|---|
| `extensions/themes/jsonc.js` (new) | Parse JSONC; cut one entry out without touching the rest (pure) |
| `extensions/themes/own.js` (new) | Load `themes.d/`, remove from it, watch it |
| `extensions/themes/added.js` (new) | Install, update and remove link and zip themes |
| `extensions/themes/store.js`, `colors.js` | `prepare`, no-adjust expansion, hex overrides, overlay, `messageStyle` checks |
| `extensions/themes/css.js` | Message style rules |
| `extensions/themes/main.js`, `page.js`, `page.css` | Channels, state, UI |

---

### Task 1: JSONC

**Files:** Create `extensions/themes/jsonc.js`; Test `tests/themes-jsonc.test.js`.

**Interfaces — Produces:**
- `parse(text) -> value` (line and block comments, trailing commas, BOM; throws on anything else, with the line number: `line 3: ...`)
- `remove(text, keys: string[]) -> text` (cuts the property at that path with its comma; throws if absent)

- [ ] **Step 1: Failing tests**
```js
assert.deepStrictEqual(jsonc.parse('\uFEFF{ /* a */ "u": "http://x//y", // b\n "l": [1,2,], }'), { u: "http://x//y", l: [1, 2] });
assert.throws(() => jsonc.parse("{ a: 1 }"));
assert.throws(() => jsonc.parse('{\n// c\n"a": }'), /line 3/);
const src = '{\n  // keep me\n  "themes": {\n    "a": { "x": "}" }, // about a\n    /* about b */\n    "b": {}\n  }\n}\n';
const cut = jsonc.remove(src, ["themes", "b"]);
assert.deepStrictEqual(jsonc.parse(cut), { themes: { a: { x: "}" } } });
for (const line of ["// keep me", "// about a", "/* about b */", '"a": { "x": "}" }']) assert(cut.includes(line), line);
assert(src.startsWith(cut.slice(0, cut.indexOf('"a": { "x": "}" }')))); // untouched before the cut
assert.deepStrictEqual(Object.keys(jsonc.parse(jsonc.remove(src, ["themes", "a"])).themes), ["b"]);
assert(jsonc.remove(src, ["themes", "a"]).includes("// keep me"));
assert.throws(() => jsonc.remove(src, ["themes", "zz"]), /no such/);
```
Only the property and one comma go; comments and other lines stay as they were.
- [ ] **Step 2:** `node tests/themes-jsonc.test.js`: FAIL.
- [ ] **Step 3:** Implement with one tokenizer (strings, comments, punctuation) used by both functions. `parse` blanks comments and trailing commas (keeping newlines), then `JSON.parse`. The fork's `__cdb_stripJsonc` and `__cdb_scanKey` (`add_feature_custom_themes.nim`) are the reference; keep its MIT notice if ported.
- [ ] **Step 4:** PASS. Commit.

### Task 2: Themes folder

**Files:** Create `extensions/themes/own.js`; Modify `store.js`, `colors.js`, `main.js`; Test `tests/themes-own.test.js`, extend `tests/themes-main.test.js`, `tests/themes-colors.test.js`.

**Interfaces:**
- Consumes: `jsonc.parse`, `jsonc.remove`.
- Produces:
  - `store.prepare(theme, {adjust = true}) -> theme` (validate, then lazy few-color getters; throws the refusal reason). `loadThemes` uses it.
  - `colors.expand(mode, {adjust = true})`: `adjust: false` skips `readable()`. A `#rrggbb` value in `overrides` or in a `--` variable (except `--claude-*`, which stays hex) becomes `H S% L%`.
  - `own.load(dir, previous?: Loaded) -> Loaded = {themes: Map<"own/name", theme>, files: Map<"own/name", {file, key: null | string}>, errors: [{file, message}]}`
  - `own.remove(dir, loaded, id, trash: (path) => Promise) -> Promise`: a single-theme file goes to `trash`; for a map entry, a copy of the file (`<file>.before-remove`) goes to `trash`, then the entry is cut with `jsonc.remove` (tmp file, then rename). `main.js` passes `shell.trashItem`.
- `state().sources` gains `{id:"own", title:"Added by you", local:true}` (and `"added"`, Task 4). Local sources have no switch and are always on. `own` and `added` are reserved: `addRepo` suffixes them and `readConfig` drops repos using them.
- `state().errors: [{file, message}]`.

Rules: a file holds one theme (name = file stem) or `{"themes": {name: theme}}`. Names are slugged as in `convert.js`. `x.jsonc` wins over `x.json`. A file that fails to parse keeps what `previous` held for it and still appears in `errors`. A refused theme in a map appears in `errors` with its name. Flat `--var` themes and `extends` work as in the store.

- [ ] **Step 1: Failing tests**
```js
write("mine.jsonc", '{ // c\n "light": {"surface":"#ffffff","text":"#999999","accent":"#e8a87c"} }');
write("set.json", '{"themes":{"a":{"dark":{"--bg-100":"#0d0d0d"}},"bad":{"customCss":"@import 1;"}}}');
let l = own.load(dir);
assert.deepStrictEqual([...l.themes.keys()].sort(), ["own/a", "own/mine"]);
assert.strictEqual(l.themes.get("own/mine").light["--text-000"], "0 0% 60%"); // as written, not adjusted
assert.strictEqual(l.themes.get("own/a").dark["--bg-100"], "0 0% 5.1%");
assert(l.errors.some((e) => e.file === "set.json" && /bad.*@import/.test(e.message)));
write("mine.jsonc", "{ half");
assert(own.load(dir, l).themes.has("own/mine"));                             // last good
assert(own.load(dir, l).errors.some((e) => e.file === "mine.jsonc" && /line 1/.test(e.message)));
assert(!own.load(dir).themes.has("own/mine"));                               // nothing to fall back to
const gone = []; const trash = async (p) => { gone.push(path.basename(p)); fs.rmSync(p); };
await own.remove(dir, l, "own/mine", trash); await own.remove(dir, l, "own/a", trash);
assert.deepStrictEqual(gone, ["mine.jsonc", "set.json.before-remove"]);
assert(fs.existsSync(path.join(dir, "set.json")));
```
In `themes-main`: a `themes.d` theme is listed under source `own`; its `customCss` applies with no `ask`; with no `themes.d` folder, start creates it.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. In `main.js`, `themes` becomes `new Map([...store.loadThemes(root), ...loaded.themes])`, rebuilt in one function that `reload()` also uses; `BUILTIN`'s CSS exemption extends to `own`. **Step 4:** All `tests/themes-*` PASS. Commit.

### Task 3: Live reload

**Files:** Modify `own.js`, `main.js`; extend `tests/themes-own.test.js`.

**Interfaces — Produces:** `own.watch(dir, onChange: () => void, {delay = 300}) -> {close()}`.

The reload request from outside (the spec leaves its form to us): a tool writes or touches any file in `themes.d/`, for example `themes.d/reload`. No socket, flag or second app launch.

- [ ] **Step 1: Failing tests:** ten writes 20 ms apart call `onChange` once; a tmp-then-rename write calls it; a file named `reload` calls it; after `fs.rmSync(dir)` and `mkdirSync(dir)`, a new write still calls it; `close()` stops calls.
- [ ] **Step 2:** FAIL. **Step 3:** `fs.watch(dir, {persistent:false})` with a debounce. Also watch the parent for `themes.d` itself and re-arm. Errors are logged, never thrown. **Step 4:** PASS.
- [ ] **Step 5:** In `main.js`, on change: `own.load(dir, last)`, rebuild `themes`, `engine.apply()`. Test in `themes-main`: rewriting the active theme's file changes the inserted CSS within 1 s. Commit.

### Task 4: Add by link and zip

**Files:** Create `extensions/themes/added.js`; Modify `sources.js` (export `bytes`, `unpack`, `refusal`), `main.js`; Test `tests/themes-added.test.js`, extend `tests/themes-main.test.js`.

**Interfaces:**
- Produces:
  - `added.fromLink(url, root, fetchFn) -> Promise<ids[]>`
  - `added.fromZip(buf, root, origin: string) -> ids[]`
  - `added.changed(root, id, fetchFn) -> Promise<boolean>` (link themes, by sha256 of the download)
  - `added.remove(root, id)`
  - Layout: `root/added/<name>/theme.json` plus `origin.json` = `{url: string, sha256: string}` (`url` is `""` for a zip).
- Channels: `add(url)` (a `https://github.com/owner/name` link adds a repo, a link ending `.json`, `.jsonc` or `.zip` adds themes; it replaces `addRepo` on the page), `addZip()` (main shows `dialog.showOpenDialog`, filter `zip`), `openFolder()` (`shell.openPath`), `removeTheme(id)`; `update(id)` also accepts `added/*` ids. Each returns `state()`.
- `state().themes[]` gains `removable: boolean`, `update: boolean`.

A `.zip` holds `theme.json` at the top, or `themes/<name>/theme.json`. Any other link: `paste a GitHub repo (https://github.com/owner/name) or a theme file (.json, .jsonc or .zip)`. The same link added again replaces its themes; another theme with a taken name gets `-2`.

Removing keeps `favorites` and `cssApproved`. Removing the active theme (either kind) sets `active` to `""`.

- [ ] **Step 1: Failing tests** (fake `fetchFn`, zips from `tests/fixtures/zip.js`): `add` routes a repo link and each of the three file forms; `http:` and `.txt` are refused; a zip with `x.js` or a `..` path installs nothing; a changed body sets `changed` true and writes nothing until `update`; a failed update keeps the old copy; `customCss` from either file route gives `state().ask` on apply; `removeTheme` keeps `favorites` and `cssApproved`; `removeTheme("own/x")` calls `own.remove`; removing the active theme leaves `active: ""` and no `missing`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement: download with `sources.bytes`, unpack with `sources.unpack`, check with `sources.refusal`, install each name by writing to a temp folder and renaming. Update checks run inside `refresh()` and fail silently. **Step 4:** PASS. Commit.

### Task 5: Wallpaper overlay

**Files:** Modify `colors.js`, `store.js`, `main.js`; extend `tests/themes-colors.test.js`, `tests/themes-store.test.js`, `tests/themes-main.test.js`.

An overlay is a hidden theme of your own that names only the colors it changes, flat or per mode, in hex:

```json
{ "hidden": true, "accent": "#e8a87c" }
```

Keys: `surface`, `text`, `accent`, `pro`, `danger`, `success`, `warning`, plus any `--var`.

**Interfaces — Produces:**
- `colors.overlay(vars, partial) -> vars`: build a few-color mode from `vars` (`--bg-100`, `--text-000`, `--accent-brand` and the other roles) with `partial` on top, expand it with `adjust: false`, and copy onto `vars` only the variables that belong to the keys `partial` names (`surface`/`text`: backgrounds, text, borders, pictograms; `accent`: accent and brand; each other role: its own). `--` keys in `partial` are copied as given.
- `store.overlay(theme, over) -> theme` (per mode; everything except colors comes from `theme`)
- Config and `options()` gain `overlay: ""`; `state().overlays: [{id, title}]` = hidden `own` themes only.

- [ ] **Step 1: Failing tests:** `{accent:"#ff0000"}` over `nord` changes `--accent-brand` and `--brand-000`, keeps `--bg-100`, `--text-000`, `spinner`, `chatFont`; `{surface:"#101010"}` changes `--bg-100` and keeps `--accent-brand`; a `light` block applies only in light; the overlay's `customCss` is not applied; an overlay file with only `accent` loads with no error; with `active: ""` nothing is inserted; a missing overlay id applies the theme alone; rewriting the overlay's file repaints (and changes `chrome`); it is in `overlays` and not in `themes`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; `getTheme` returns `overlay(resolve(id), resolve(cfg.overlay))`, preview included. **Step 4:** PASS. Commit.

### Task 6: Page controls

**Files:** Modify `page.js`, `page.css`, `picker.html`; extend `tests/themes-dom.test.mjs`.

**Interfaces — Consumes:** Tasks 2, 4 and 5's channels and state.

- [ ] **Step 1: Failing tests:**
  - The list shows a banner per `state().errors` entry: file name and message, with "Open themes folder". The picker shows one line: `N theme files have problems`.
  - The show filter has "Added by you" (sources `own` and `added`, one group). Empty, it offers the add field, "Add a zip" and "Open themes folder".
  - Sources view: no switch for local sources; one field, "Add a repo or theme link", with Add; "Add a zip"; "Open themes folder". No second link field.
  - Removable rows and details have Remove with one confirmation; for the active theme it says `The app will go back to Claude default.`
  - `update` shows an Update button.
  - Options has "Colors from wallpaper" with Off plus `state().overlays`; with none, the text `To use your wallpaper's colors, have your tool write a theme with "hidden": true into the themes folder.`
  - The picker lists own and added themes.
- [ ] **Step 2:** FAIL. **Step 3:** Implement with the existing `cdx-*` classes; theme text and file names only as `textContent`. **Step 4:** PASS. Commit.

### Task 7: Message styling

**Files:** Modify `css.js`, `store.js`; themes repo `scripts/validate.js`; extend `tests/themes-css.test.js`, `tests/themes-store.test.js`.

**Interfaces — Produces:** theme field `messageStyle: {user?: Style, claude?: Style}`, `Style = {background?, color?, radius?, border?, shadow?, fontStyle?, fontWeight?}`, CSS values as strings. It may also sit in `light` or `dark`, which wins per key. `store.INHERIT` gains `messageStyle`.

Themes from any source but `own` must stay readable: `background` and `color` are `#rrggbb` only, and the text (the style's `color`, else the mode's `--text-000`) is at least 4.5:1 on the bubble (the style's `background`, else `--bg-100`) in both modes.

- [ ] **Step 1: Prove the selectors.** In the dev app, in a conversation in Chat and in Code, count matches of `[data-user-message-bubble]` and `.font-claude-response` in the claude.ai view. If either is 0, find the current one and use it below. These come from claude.ai, not the app's files, so only the running page can say.
- [ ] **Step 2: Failing tests:** `{user:{background:"#222222",radius:"4px"}}` yields a rule on the user selector with `background:#222222!important;border-radius:4px!important`; a mode value overrides the shared one only under that mode's selector; a theme without `messageStyle` gives byte-identical golden CSS; `validate` refuses `"red;}*{display:none"`, `"url(https://x/y)"`, an unknown key and a non-string value; a downloaded theme with `color` equal to `background`, or `color:"transparent"`, is refused; the same theme in `own` loads.
- [ ] **Step 3:** FAIL. **Step 4:** Implement: emit after the element overrides and before `customCss`, scoped `[data-mode=light]` / `[data-mode=dark]` as the variable blocks are; in `validate`, apply the one-value check to everything under `messageStyle`. **Step 5:** PASS; screenshot one styled theme in light and dark. Commit both repos.

### Task 8: Real-app check and docs

- [ ] In the dev app: drop a JSONC theme in `themes.d/`, edit it live, then break it and read the banner; add one link and one zip theme with `customCss` and answer the prompt; drive an accent overlay by rewriting its file in a loop; remove one theme of each kind and find the file in the Recycle Bin; check the picker.
- [ ] Run every test: `for t in tests/*.test.js tests/*.test.mjs; do node "$t"; done`.
- [ ] Update the spec: reload request form, the `messageStyle` field, overlay format; drop the "Code colors" row and the `codeTheme` field; drop converting the fork themes to few colors; `overrides` use our `--` variable names; the mod color format moves to phase 3. Update `README.md`, `docs/how-it-works.md`, `extensions/themes/NOTICE`, the themes repo's `CONTRIBUTING.md` (hex in `overrides`, `messageStyle`). Commit.

## Decided

- Cut: code colors (a theme would change a setting that syncs to the account) and converting our 57 themes (no visible benefit, risk to looks and older installs).
- `overrides` use `--` variable names, not the color helper's names.
- The mod color format moves to phase 3, with art themes.
