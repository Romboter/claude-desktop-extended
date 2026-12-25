#!/usr/bin/env bash
# Make a directory holding the .debs (one per architecture) into a signed flat apt repository: apt-repo.sh <dir>
# Private key (armored) in CDX_APT_SIGNING_KEY. Needs apt-ftparchive, gpg and gpgv.
set -euo pipefail
REPO="$(readlink -f "$(dirname "$0")/..")"
PUB="${CDX_APT_PUBLIC_KEY:-$REPO/packaging/linux/cdx-apt-key.asc}"
[ -n "${CDX_APT_SIGNING_KEY:-}" ] || { echo "ERROR: CDX_APT_SIGNING_KEY is not set" >&2; exit 1; }
[ -f "$PUB" ] || { echo "ERROR: no public key $PUB" >&2; exit 1; }
cd "$1"
W="$(mktemp -d)"; trap 'gpgconf --homedir "$W" --kill all 2>/dev/null || true; rm -rf "$W"' EXIT
apt-ftparchive packages . > Packages
apt-ftparchive -o APT::FTPArchive::Release::Origin=claude-desktop-extended release . > "$W/Release"
gpg --homedir "$W" --batch --quiet --import <<<"$CDX_APT_SIGNING_KEY"
gpg --homedir "$W" --batch --yes --clearsign -o InRelease "$W/Release"
# installed copies trust only the committed key: a mismatched secret must stop here
gpg --homedir "$W" --batch --yes --dearmor -o "$W/pub.gpg" "$PUB"
gpgv --homedir "$W" --keyring "$W/pub.gpg" InRelease 2>/dev/null || { rm -f InRelease; echo "ERROR: CDX_APT_SIGNING_KEY does not match $PUB" >&2; exit 1; }
echo "apt repository in $PWD"
