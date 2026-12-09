#!/usr/bin/env bash
# Builds both macOS installers for a C9N Work release, with the in-app update check on.
#   scripts/rebrand/release-mac.sh 0.1.13-beta.4
# Upload everything it lists to the GitHub release tagged c9n-work-v<version>.
set -euo pipefail
cd "$(dirname "$0")/../.."

version="${1:?usage: release-mac.sh <version, e.g. 0.1.13-beta.4>}"
# Each release needs its own version: installed apps only see a strictly newer one.
export T3CODE_DESKTOP_VERSION="$version"
# Writes app-update.yml into the app and latest-mac.yml beside the installers.
export T3CODE_DESKTOP_UPDATE_REPOSITORY=codepassion-team/c9n-work

rm -rf release
vp run dist:desktop:dmg:arm64
mv release/latest-mac.yml release/latest-mac-arm64.yml
vp run dist:desktop:dmg:x64
mv release/latest-mac.yml release/latest-mac-x64.yml
node scripts/rebrand/c9n-work.mjs merge-latest-mac release/latest-mac-arm64.yml release/latest-mac-x64.yml >release/latest-mac.yml
rm release/latest-mac-arm64.yml release/latest-mac-x64.yml

cd release
for f in *.dmg *.zip; do shasum -a 256 "$f" | sed 's/ .*//' >"$f.sha256"; done
ls -1 *.dmg *.zip *.blockmap *.sha256 latest-mac.yml
