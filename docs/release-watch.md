# Releases

| Workflow | Job |
|---|---|
| `release.yml` | builds, boot-tests and publishes our files. Run by hand |
| `release-watch.yml` | every hour: does a new Claude still work with them? Publishes nothing |

## What a release holds

| File | Purpose |
|---|---|
| `cdx-payload-N.zip` and `.sig` | loader, core extensions and a newer patcher, signed |
| `cdx-patcher-x64.exe`, `-arm64.exe` | builds the app on the user's PC |
| `install.ps1` | the Windows one-liner, with the patcher fingerprints filled in |
| the same release | the `.deb` files and apt index |

Releases are tagged `payload-N`. Nothing of Anthropic's is in them.

## I want to…

### Ship a change

```bash
gh workflow run release.yml
```

Installed Windows copies show **Relaunch to update**. Linux gets it through `apt`.

### Test without publishing

```bash
gh workflow run release-watch.yml --ref my-branch -f dry_run=true
```

### Pull a bad release

```bash
gh release edit payload-4 --prerelease
```

Then ship a fix. Copies that already took it move on with the next number.

### Retry a failed check

Delete its issue. The next run tries again.

## When Claude updates

- Users get it straight from Anthropic. Nothing waits for us.
- The watch opens an issue (`new-version` or `linux-release`) and closes it if everything still builds and starts.
- If it stays open, ship a fix.

## What gets checked

1. The patcher's tests on four platforms.
2. The unit and DOM tests.
3. A real install on Windows x64 and ARM64, and on Linux amd64 and arm64.
4. `scripts/release-check.js`: our patches still fit.
5. A boot test on each.

A green run means the app **starts**, not that everything works. Check the Settings page by hand.

## Setup

- The workflows must be on `main`.
- Secrets: `CDX_SIGNING_KEY`, `CDX_APT_SIGNING_KEY`.
- A self-hosted Linux runner named `cdx-micro`, with `unzip`, `zip`, `curl`, `gh` and Google Chrome.
- Outside contributors need approval before their code runs on it.
