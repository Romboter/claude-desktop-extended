# claude-desktop-extended

An extension loader for Claude Desktop (Anthropic's Electron app). The only change to the app is one injected loader. Releases carry only this project's files; `patcher/` (Rust) adds them to Anthropic's app on the user's PC.

## Rules
- Core stays small: `loader/` plus `patcher/`. Features go in the catalog repo, not here. Core bundles only `settings-panel`, `about-version`, `update-button` and `themes` (all `core: true`). `themes` is here because it restyles every window, Settings and pop-outs included, and has to work before anything is installed; the themes themselves are downloaded from `claude-desktop-extended-themes`; test extensions are fixtures.
- A broken extension must never block a core release.
- Every splice into the app's code declares `find` and `count`. A mismatch disables that extension only.
- On Windows, patching must also rewrite the asar integrity hash in the exe (the patcher does; `build/asar-integrity.js` checks).
- Never put Anthropic's app, or any part of it, in a release or a CI artifact.
- `build/inject-loader.sh` is only for the dev build; keep its one line the same as the patcher's.
- Fuses: NODE_OPTIONS and --inspect are off, so one line inside the asar loads the loader from `resources/cdx`.
- Never launch a built app without `--user-data-dir`: the default is the real Claude profile.
- Edit files with LF line endings.
- Commit and push only when asked.

## Start here
`README.md` (install), `docs/writing-extensions.md` and `docs/extension-format.md` (extensions), `docs/how-it-works.md` (layout and hooks), `docs/release-watch.md` (CI), `dev/drive/README.md` (drive a dev build from scripts).
