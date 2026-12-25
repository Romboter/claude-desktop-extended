# Linux

A small `.deb` for amd64 and arm64. It holds only this project's files. Core only.

Just want to install it? See the [README](../README.md#linux-debian-or-ubuntu).

## How it works

1. You have Anthropic's official `claude-desktop` package.
2. Our package copies it to `/usr/lib/claude-desktop-extended` and patches the copy.
3. When `apt` updates the official app, our package rebuilds the copy.

If a new Claude cannot be patched, the previous copy stays and `apt` says so in its output.

## I want to…

### Build it

Needs dpkg-deb and cargo. WSL works.

```bash
(cd patcher && cargo build --release)
bash build/build-deb.sh patcher/target/release/cdx-patcher amd64 1 dist
```

### Try it safely

```bash
sudo apt install ./dist/claude-desktop-extended_1_amd64.deb
claude-desktop-extended --user-data-dir="$HOME/cdx-test"
```

> Without `--user-data-dir` it uses your real profile in `~/.config/Claude`.

The log is `cdx.log` in the profile folder.

### Test it

```bash
xvfb-run -a node scripts/boot-test-linux.js /usr/bin/claude-desktop-extended --ozone-platform=x11
node scripts/apt-repo-test.js
```

## Updates

The packages live on the [`linux` release](https://github.com/Romboter/claude-desktop-extended/releases/tag/linux), which works as an apt repository. Installing the `.deb` adds it.

- Claude updates come from Anthropic's repository.
- Our updates come from this one.
- The app does not show a button for either: use `apt upgrade`.

> **Never delete the `linux` release.** With immutable releases on, a new one could not be updated.

## Signing key

Set up once, already done.

- Made with `node scripts/make-apt-key.js`.
- Private half: the `CDX_APT_SIGNING_KEY` secret.
- Public half: `packaging/linux/cdx-apt-key.asc`.
- Separate from the Windows signing key.

## Not tested yet

- Installing and using it on a real desktop.
- The Ubuntu sandbox rule, enforced.
