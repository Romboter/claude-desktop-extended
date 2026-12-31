# Extension format

The reference. New here? Start with [writing-extensions.md](writing-extensions.md).

- [Folder and name](#folder-and-name)
- [Manifest fields](#manifest-fields)
- [Settings](#settings)
- [Saving an option from a page](#saving-an-option-from-a-page)
- [Trust](#trust)
- [Files in the user-data folder](#files-in-the-user-data-folder)
- [Catalog entries](#catalog-entries)
- [Environment variables](#environment-variables)

## Folder and name

An extension is a folder with a `manifest.json` and the files it names.

| Kind | Lives in |
|---|---|
| built in | `extensions/` |
| yours | `<userData>\cdx-extensions\<name>\` |

- The folder name equals `name`.
- Letters, digits, `-`, `_`. Up to 64.
- A built-in name wins over yours.
- Reserved: `enabled`, `enabledAt`, `trusted`, `guard`, `catalogUrl`, `favorites`, `trustUserFolder`.

## Manifest fields

### About

| Field | Meaning |
|---|---|
| `name`, `version`, `description` | shown in the list |
| `details` | optional fuller plain text for the extension's page and, in Browse, behind "Show more"; line breaks are kept, up to 2000 characters. Lists keep `description` |
| `deprecated` | optional reason, plain text, up to 2000 characters. The list tags it, its page shows the reason, and Browse offers it only to people who have it. It keeps working |
| `title` | optional readable name shown instead of `name`, up to 60 characters; `name` stays the id |
| `author` | a string or a list |
| `repository` | an https GitHub or git URL, gives the source button |
| `tags` | up to 6, 24 characters each |

### Behaviour

| Field | Meaning |
|---|---|
| `core` | bundled extensions only: always on, listed as built in |
| `live` | applies without a restart (page and CSS only) |
| `settings[].maxLength` | longest value of a `text`, `textarea` or `shortcut` setting, when the default limit is too small |
| `liveOptions` | setting changes apply without a restart. `main` must read `api.options` each time it uses a value |
| `upstream` | like `["19.39.*"]`, other versions are `incompatible` |
| `api` | the loader API it needs (now `1`); a higher number is `incompatible` |
| `options` | default option values |
| `settings` | controls on its page, see [Settings](#settings) |
| `probe` | JS logged to `cdx.log` after the page script |

A `live` extension must remove its changes when `__CDX_OPTS.enabled === false`.

### Code

| Field | Runs where |
|---|---|
| `page`, `css` | https://claude.ai, https://claude.com, app://localhost |
| `main` | the main process, exports `start(api)` |
| `preload` | every session |
| `patches` | the app's own code |
| `assets` | files served to pages |

### `main` and IPC

- Register with `api.handle(channel, fn)`.
- Call with `window.cdx.invoke(ext, channel, ...args)`.
- `fn(ctx, ...args)` gets `ctx = { url, sender, frame, frameId }`.
- `sender` is the calling window. `window.cdx` cannot receive messages: to reach the page from `main`, use `ctx.sender.executeJavaScript(...)`.
- `api.health(state, reason)`: report `ok`, `degraded` or `broken`.
- `api.dataDir()`: your own folder for saved files; removing the extension keeps it unless the user asks to delete it.
- The page URL is checked before `fn` runs.

### `patches`

`[{target, find, replace, count}]`

- `target`: a file or glob under `.vite/build`.
- `find`: a regex string.
- All are checked before any apply.
- A wrong count fails only this extension.
- A target in a subfolder also patches the worker.

### `assets`

`[{match, find, replace, count, scheme}]`

- `match`: a regex on the URL path.
- `find`, `count`: same rules as patches.

| `scheme` | Rewrites |
|---|---|
| `app` (default) | the bundled web client, third-party inference only |
| `claude-ui` | the app's own windows, matched on `/<page>/<file>` |

## Settings

Each entry is `{key, type, label, help, default}`.

| `type` | Control |
|---|---|
| `switch` | on or off |
| `number` | number, optional `min` and `max`; with `"slider": true` (needs both) a slider that saves while dragged, in steps of `step` |
| `text` | one line, 500 characters |
| `textarea` | many lines, 20000 characters |
| `shortcut` | press keys, saves like `Ctrl+Alt+V` |
| `choice` | one of `choices` |
| `action` | a button, stores nothing |

A `number` may name how it reads beside its field, updated while typing: `"display": "compact"` (100000 as 100k), `"minutes"` or `"hours"` (4320 minutes as 3 days), or `"percent"` (0.2 as 20%). The stored value stays the plain number, and an older app ignores the field. A readout that would only repeat the number (under 24 hours, under 60 minutes) is left out.

`enabledWhen: { "key": "<key>", "equals": <value> }` dims a setting and disables its control while that other setting has a different value, for a limit that only one choice uses. An older app ignores the field.

An `action` takes `button` (its text), `channel` (what it calls) and `confirm: true` (click twice).

`with: "<key>"` puts a setting's control beside that other setting instead of on its own row, for example a `choice` of scope next to its `shortcut`. It shows no label of its own, and its `help` becomes a tooltip.

## Saving an option from a page

```
await window.cdx.setOption(name, key, value)
```

Saves into `cdx.json`. It is rejected unless:

- `key` is declared in `settings`
- `value` matches that type
- the extension is on
- the call comes from a claude page

Declare a setting even for state only your page uses.

The page is not reloaded. The next page load sees the value in `__CDX_OPTS`.

## Reporting health

A page script that throws is shown as `failed`. For quieter breakage, say so yourself:

```js
window.cdx?.health?.(name, state, reason)
```

| `state` | Use it when | The user sees |
|---|---|---|
| `broken` | the thing you need is on screen and you cannot use it | a tag, a red dot and one notice |
| `degraded` | part of it works | a tag |
| `ok` | it works again | nothing |

Do not report `broken` for a closed panel or an empty list.

## Trust

`page`, `main`, `patches`, `preload` and `assets` run code, so they need approval. CSS-only extensions do not.

A `page` script acts with the signed-in page's powers, so it counts as code.

**You approve by:**

- switching it on, or
- installing it from a zip, URL or catalog

**Later versions** stay trusted until they ask for more. Then they are `blocked` until you approve again.

"Trust my extensions folder" trusts all of yours.

## Files in the user-data folder

### `cdx.json`

| Key | Holds |
|---|---|
| `enabled` | names switched on |
| `enabledAt` | when, so the crash guard can drop the newest |
| `trusted` | what you approved |
| `trustUserFolder` | the trust switch |
| `favorites` | your favourites |
| `guard` | last crash-guard action |
| `catalogUrl` | catalog address |
| one per extension | its saved options |

### Others

- `cdx-data/<name>/`: what `api.dataDir()` returns
- `cdx.log`: the log
- `cdx-cache.json`: patch check cache
- `cdx-boot.json`: crash counter
- `cdx-shims/`, `cdx-preloads/`, `cdx-staging/`
- `cdx-extensions/`

## Catalog entries

```
{ "version": 1, "extensions": [{ name, title, version, description, details, deprecated, author, tags, platforms, repository, info, changelog, url, sha256 }] }
```

- `url` is https.
- `info` (also a manifest field, https) adds a "More info" link.
- `platforms` (also a manifest field) lists the `process.platform` values it works on, such as `["linux"]`. Browse hides it elsewhere. Leave it out to run everywhere.
- `sha256` is checked before unpacking.
- The catalog's `scripts/build.js` writes the file.
- Each extension needs a `CHANGELOG.md` with a `## <version>` section.

## Environment variables

| Variable | Does |
|---|---|
| `CDX_CATALOG_URL` | use another catalog (URL or local file) |
| `CDX_DEV_DIR` | install folder for `dev-loop.sh` |
