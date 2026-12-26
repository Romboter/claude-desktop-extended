# Themes design

## Intent

Recolor and restyle the whole Claude app from a Themes page that works like the Extensions page, with everything the themes in `claude-desktop-extra` can do.

## Goals

- A theme changes every app window: chat, sidebar, Code and Cowork, pop-outs, dialogs, Quick Entry and About. Never third-party pages in the browser pane.
- One click applies a theme, with no restart. Claude's own light/dark setting chooses which palette shows.
- All 141 themes from the fork are available, including the gaming and Linux distro ones, and tinted-theming's schemes add more.
- Works on Windows and Linux.

## Not in this version

- A visual theme editor.
- Window shape options. `window-controls` and `window-transparency` already cover them.

## What must come across

| Feature | Behaviour |
|---|---|
| Palettes | A `light` and a `dark` set of a few colors, with any single color overridable (see Colors). |
| `extends` | A theme builds on another, per mode. Chains are allowed, cycles ignored. A missing base is named, not fetched. |
| Spinner | The theme replaces the loading glyph (pulse, spin, bounce or two-frame flip). Switching away restores Claude's. |
| Backdrop | An animated scene behind the conversation. Any scene can be pinned over any theme, or turned off. A scene drawn for only light or only dark is off in the other mode, pinned or not; a scene with a twin drawn for the other mode switches to it, so the pair is one choice. The list is grouped by the modes each scene draws, and Options says when the one that would apply draws nothing. |
| Chat font and custom CSS | Applied and removed with the theme. |
| Message styling | Optional `messageStyle`, top level or per mode: `user` and `claude`, each with `background`, `color` (both `#rrggbb`), `radius`, `border`, `shadow`, `fontStyle`, `fontWeight`. A pair under 4.5:1 is refused. A set `color` covers the message's text and links. |
| Your own themes | JSON or JSONC files in `<userData>/themes.d/`, one theme per file or a `themes` map. Comments survive when the app writes to a file. |
| Overlay | A `hidden` theme in `themes.d/` naming only the colors it changes, flat or per mode, in hex: `surface`, `text`, `accent`, `pro`, `danger`, `success`, `warning` or any `--` variable. Chosen under Options; nothing else of it is used. This is how wallpaper tools drive colors. |
| `hidden` | Usable as a base or overlay, not listed. |
| Live reload | A change in `themes.d/` shows within about a second. A tool asks for a reload by writing any file there, such as `themes.d/reload`. |
| Frosted message input | Two switches: frost the outer panel, or only the input field. |
| Quick picker | Ctrl+Shift+T in any window: search, swatches, click to apply. It lists every theme from the sources that are on. It works even if the Settings page fails to appear. |

The fork is the reference for exact behaviour: `patches/core/add_feature_custom_themes.nim`, `patches/community/add_feature_theme_picker.nim`, `js/spinner_injector.js`, `js/backdrop_injector.js`, `js/backdrop_scenes.js` and `themes/README.md`.

## The Themes page

A "Themes" entry in Settings, beside Extensions, with the same layout and habits. Picking a look means comparing, so applying and reading about a theme are separate clicks.

- **List:** search, a show filter (All, Favorites, Added by you), a source filter, a tag filter, hover star. Themes are grouped by source.
- **Order:** the active theme pinned at the top, then "Claude default", then favorites, then the rest.
- **Rows:** radio button, name, description if there is one, light and dark swatches, source logo, "info" link. Clicking the radio button or swatches applies the theme. Clicking the name opens details. One theme is active at a time.
- **Claude default** removes all theming.
- **Applying** a theme needs no download once its source is on. Each download is checked against its hash.
- **After each apply**, offer "Back to previous theme".
- **Details page:** a small mock chat in both light and dark, so both can be judged without changing Claude's mode, plus description, version, author, star, changelog, info and source, and the theme's backdrop.
- **Preview:** clicking the light or dark mock, or a list row's preview button (which uses Claude's current mode and whose Cancel returns to the list), closes Settings and puts that palette on the whole app (spinner and scene included) without changing Claude's light/dark setting. A bar at the bottom, in fixed colors no theme can change, has Light | Dark, Apply and Cancel. Cancel or Esc restores the theme and reopens the details page. Nothing is saved until Apply, so a restart restores the old theme. Any other apply (picker or list) wins and ends the preview. For the length of the preview the pages' `data-mode` attribute is held at the previewed mode (`mode.js`), so Claude's own colors and custom CSS match.
- **Options button:** backdrop (theme's own, a chosen scene, off), colors from wallpaper (the overlay, phase 2), frosted input, animations (on, off).
- **Sources:** its own page. The listed sources each have an on/off switch (see Theme sources). Below them, add your own themes by link, zip or the themes folder; these can be removed, keeping saved data unless asked to delete it.

Color themes cannot run code and need no approval. Two things ask first: custom CSS from outside, and art themes.

## Approval for custom CSS

A theme added by link or zip that carries `customCss` asks for approval before it applies, because CSS can hide or disguise parts of the app, permission prompts included. It asks again when an update changes the CSS. Declining adds the theme without its CSS. Files you put in `themes.d/` yourself do not ask.

While any approval is showing, from this page or the quick picker, the active theme's custom CSS is switched off, so it cannot hide or disguise the question.

## Art themes

A second type of theme, run by its own Claude mod.

- Rows are labelled "Art" and say they run code.
- Picking one asks for approval, as extensions do, then installs and enables the mod at the reviewed commit.
- Choosing another theme or "Claude default" disables the mod.
- The mod draws what it can, with its full animation and reactions. Our engine paints the same colors and a still backdrop everywhere else, and stands down where the mod is drawing. The two must match where they meet.
- **To prove first:** that the app can install, enable and disable a mod from our page. If it cannot, decide again.

## Accessibility

- Animated backdrops and spinners stop when the system asks for reduced motion, or when animations are off.
- Bundled themes must pass a WCAG AA contrast check before publishing. For downloaded sources such as Noctalia, the engine adjusts derived text colors until they pass. Your own themes are left as written.
- The list is a keyboard-usable radio group, and each pair of swatches has a text label.

## Phases

| Phase | What it adds | Done when |
|---|---|---|
| 1 | Engine, Themes page, quick picker, our 57 themes: palettes, `extends`, `hidden`, spinners, backdrops, chat font, custom CSS, frosted input, animations | Every one of the 57 restyles every window in light and dark on Windows; Claude default leaves no trace; with reduced motion on, nothing animates |
| 2 | tinted-theming, Noctalia, repos you add, update checks, your own themes (`themes.d/`, link, zip), live reload, colors from wallpaper, CSS approval, duplicate names, message styling, submission guide | A source that is off shows nothing; an edit in `themes.d/` appears without a restart; a remote `url()` or script is refused; a base16 repo added by link lists its themes and shows "Update" after a new commit |
| 3 | CUTEPKQ palette packs, the mod color format, then art themes | An art theme keeps its animation in the Code tab, and switching away disables its mod |

## One painter

Our engine colors the whole app for color themes, the Code tab included. It does not hand their colors to Claude's own mod theming (`$.theme.set`). Art themes are the exception.

- **Why:** a test mod on 2026-12-25 left the side panel and Chat unthemed. The app also rejects a whole mod theme when some text is under 3:1 contrast.
- **Format:** reading the mod color format, so mod palettes convert without hand work, is phase 3.

## Colors

A theme gives a few colors (surfaces, text, accent, danger, success, warning) and the engine derives the full set of about 100. Any single color can be overridden.

- **Phase:** the helper and the few-color format are phase 2. The fork's themes keep their variables; converting them showed no visible benefit.
- **Mapping:** the helper's ramps are mapped to our variables (`--bg-100`, `--text-000`, ...) by the table in `extensions/themes/colors.js`, not to the app's `--cds-*` names.
- **Derivation:** bundle Claude's `make-colors.js`, unchanged, so our shades match mods exactly. Update it by copying the new file; it changes between Claude builds.
- **Used:** in the app, for your own themes and downloaded sources.
- **One vocabulary:** `overrides` uses the app's variable names (`--bg-100`, ...), the same as the fork's themes, and is laid over what the helper derives.
- **To prove first, in phase 1:** that the engine can apply the helper's color names in the app, Chat and the side panel included, and that converted fork themes look as they did.
- **Test result, 2026-12-25 (Windows):** the fork's CSS themed the Code tab, sidebar and title area. Setting `--cds-neutral-N` from the helper's `gray-N` values left the app almost entirely stock, so the mapping goes from the helper's names to our variables.

## Theme sources

Turning a source on downloads all of its themes, so rows and the quick picker have swatches and work offline. A failed download leaves the source as it was and says why. A source that is off hides its themes. Turning off the source of the active theme keeps that theme applied.

No themes are bundled with the app. Claude Extended is on by default and downloads the first time the Themes page or the quick picker opens. With no connection, both say "You need an internet connection to download themes" and offer Retry; Claude default stays available, and the source stays on. The Sources page says the same beside its switches. Themes already downloaded work offline.

| Source | How its themes arrive | Default | Phase |
|---|---|---|---|
| Claude Extended (the fork's themes other than Noctalia's) | Our catalog | On | 1 |
| tinted-theming (MIT, base16 and base24) | Converted when we publish, then listed in our catalog | Off | 2 |
| Noctalia community palettes | The app downloads them from Noctalia's repo at a pinned commit and converts them | Off | 2 |
| Gogh | Converted when we publish | Off | Later |
| CUTEPKQ gallery | Palette packs converted when we publish; art themes run as the mods they are | Off | 3, palette packs first |

- **Noctalia** has no licence file that we found, so we do not republish its palettes. The fork's 84 community themes carry Noctalia's names and are provided by this source instead.
- **tinted-theming** light and dark schemes are paired by name. Converted schemes that fail the contrast check are left out; a scheme with no partner uses its one palette for both modes.
- **CUTEPKQ** entries are Claude mods. See below.

### Repos you add

On the Sources page you paste a repo link. It works if the repo is one of:

- a catalog in our format (an `index.json` with a version and hash per theme; the themes repo template includes the script that generates it)
- a generic color scheme repo in base16, base24 or Noctalia format, converted on your machine

Anything else is refused with a message saying why. These repos are not reviewed: the engine adjusts text colors for contrast, custom CSS asks for approval (again when it changes), and they cannot provide art themes.

### Updates

Checked when the Themes page or quick picker opens, and skipped silently when offline. A source with changes shows "Update".

- **Our catalog:** `index.json` lists a version and hash for each bundle.
- **Noctalia and art themes:** the catalog pins a commit. A scheduled job opens a pull request to move the pin; art themes get a human review.
- **Repos you add:** their `index.json`, or their latest commit for generic repos.
- **Themes added by link:** fetched again and compared by hash.

### CUTEPKQ

Surveyed 2026-12-25: 189 themes from 34 repos, all MIT or Apache-2.0.

| Group | Themes | Plan |
|---|---|---|
| Anthropic's `theme-examples` | 20 | Skip. Its scenes appear to be the ones the fork already ships. |
| Palette packs: `looks` (colors and a still gradient) and `reskin-light` (colors only) | 113 | Convert the color data when we publish. Drop duplicates. |
| Art themes, mostly animated | 56 | Run as mods. |

- Rendering the still backdrop means running the mod's code when we publish. Do it in isolation and check the SVG for scripts and remote references.
- Check the credits of the `looks` themes before publishing: 30 come from named palettes with their own terms.

## Structure

- **Theme engine:** a required extension (`core: true`) built into `claude-desktop-extended`. It is listed under Required on the Extensions page, where it cannot be turned off, and it adds the Themes entry to Settings. This widens the repo rule that features live in the catalog, so update that rule.
- **Themes:** a new repo, `claude-desktop-extended-themes`, with a hash-pinned `index.json` and one zip per theme, like the extensions catalog.
- **A theme package:** `theme.json` and `CHANGELOG.md`. Fields: `name`, `title`, `version`, `description` (optional), `author`, `tags`, `repository`, `info`, `light`, `dark` (the few colors), and optionally `overrides`, `extends`, `spinner`, `backdrop`, `chatFont`, `messageStyle`, `customCss`, `hidden`.
- **Catalog entries** also carry the swatch colors: seven per mode (`--bg-000`, `--text-000`, `--accent-brand`, `--accent-pro-100`, `--danger-100`, `--warning-100`, `--success-100`; grey when a theme lacks one). Swatches draw the first as the tile, the second as a line and the rest as dots.
- The fork's Gaming, Linux and Scenes sections become tags.
- Scenes that several themes share ship with the engine. A backdrop used by one theme ships inside that theme.

## Duplicate names

Every theme is kept, identified by source and name, such as `noctalia/gruvbox` and `tinted/gruvbox`.

- Rows show the plain name and the source logo; when names clash, the source name too.
- The active theme and favorites store the full ID, so turning a source on never changes what is in use.
- A plain name in `extends` looks in the theme's own source, then ours. A full ID picks one.
- Your own themes are their own source. One named like a built-in sits beside it rather than replacing it.
- Duplicates sort together, ours first.

## Submitting a theme

The themes repo takes pull requests and documents them well enough that a first-time author needs nothing else:

- making a theme, by asking Claude or by hand, with a full worked example
- every field, and which colors are derived
- backdrops, spinners and their limits
- trying it locally from `themes.d/` before submitting
- the checks every pull request runs (format, contrast, no scripts or remote content), runnable locally
- the pull request steps, with light and dark screenshots
- the licence: submissions are MIT, stated in the pull request template

## Safety

Themes come from links and zips, so the engine treats them as data.

- No scripts in theme packages. A package with anything beyond JSON, Markdown and images is refused.
- No network: `@import` and remote `url()` in `customCss` are rejected.
- SVG in spinners and backdrops must not be able to run script or load remote content.
- A theme that fails to parse is skipped and named in the log. It never blocks startup.
- A broken theme must not lock the user out: Ctrl+Shift+T and "Claude default" work under any theme, and custom CSS does not apply to the picker.

## Licences

Keep the notices with what is ported or bundled: the fork (MIT), Anthropic's backdrop examples (Apache-2.0, as recorded in the fork's source), tinted-theming (MIT), each CUTEPKQ repo (MIT or Apache-2.0) and `make-colors.js`, marked as Anthropic's. Noctalia's palettes are not republished.

## Left to the builder

- How the Themes page shares code with the Extensions page.
- How the engine reaches each kind of window.
- The exact form of the reload request from outside the app.
- Build order.
