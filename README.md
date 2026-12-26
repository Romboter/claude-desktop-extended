# claude-desktop-extended

Claude Desktop with extensions. One extension per feature, and as little change to the app as possible.

- **Windows:** x64, ARM64
- **Linux:** amd64, arm64 (`.deb`)

Not affiliated with Anthropic. Releases contain none of Anthropic's app: you get it from Anthropic, and this adds to a copy on your PC.

## Install

### Windows

Paste into PowerShell. No admin rights needed.

```powershell
irm https://github.com/Romboter/claude-desktop-extended/releases/latest/download/install.ps1 | iex
```

**Windows may block it.** The program is not code-signed, and Smart App Control blocks unsigned programs.

It downloads Claude from Anthropic, adds the extensions and makes a **Claude Extended** shortcut in the Start menu.

1. Quit the official Claude app.
2. Start **Claude Extended**.

Your sessions are already there. Only one of the two apps can run at a time.

| To… | Do this |
|---|---|
| update | click **Relaunch to update** when it appears |
| uninstall | delete `%LOCALAPPDATA%\Programs\Claude Extended` and the shortcut. Your data is kept |
| check a download | `gh attestation verify <file> --repo Romboter/claude-desktop-extended` |

**Had the older zip version?** Uninstall it first: `Install.cmd -Uninstall` from its unzipped folder.

### Linux (Debian or Ubuntu)

1. Install Anthropic's official `claude-desktop` package.
2. Download the `.deb` from the [latest release](https://github.com/Romboter/claude-desktop-extended/releases/latest). Not sure which? Run `dpkg --print-architecture`.
3. Install it:

   ```bash
   sudo apt install ./claude-desktop-extended_*.deb
   ```

Start **Claude Extended** from your app menu. The official app stays as it was.

| To… | Do this |
|---|---|
| update | `sudo apt update && sudo apt upgrade` |
| uninstall | `sudo apt remove claude-desktop-extended` |

## Extensions

Find them in **Settings → Extensions**.

**Settings → Themes** restyles the whole app, and Ctrl+Shift+T opens a quick picker. The themes are downloaded the first time.

The page's **Sources** button turns on more: tinted-theming (base16 and base24) and Noctalia, both off to start, or a GitHub repo you add by link. Each downloads when you turn it on and then works offline. Added repos are not reviewed, and their custom CSS asks before it applies.

Your own themes go in the `themes.d` folder of the app's data folder (**Open themes folder** on the page), as JSON or JSONC files; saving one shows within a second. You can also add a theme by a link to a `.json`, `.jsonc` or `.zip` file, or from a zip. A theme marked `"hidden": true` that names a few colors can be laid over the active one under **Options → Colors from wallpaper**, so a wallpaper tool only has to rewrite that file.

Core features are built in. Everything else lives in a separate catalog repo, `claude-desktop-extended-extensions`, so a broken extension never holds up a release.

> The catalog is private for now, so **Browse catalog** does not work yet.

## More docs

| I want to… | Read |
|---|---|
| write an extension | [writing-extensions.md](docs/writing-extensions.md) |
| look up a manifest field | [extension-format.md](docs/extension-format.md) |
| understand the loader | [how-it-works.md](docs/how-it-works.md) |
| build or run the Linux package | [linux.md](docs/linux.md) |
| publish a release | [release-watch.md](docs/release-watch.md) |

## Credits and licence

MIT, see `LICENSE`.

Parts of the Settings panel, `loader/profile.js` and `build/asar-integrity.js` come from [claude-desktop-extra](https://github.com/patrickjaja/claude-desktop-extra) by Patrick Jaja and its Windows build by stratosjl. So does the theme engine; see `extensions/themes/NOTICE`.
