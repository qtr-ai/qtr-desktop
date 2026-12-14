#!/bin/bash
# Builds, signs (Developer ID Application certificate in the login keychain), notarizes and publishes a GitHub release.
# Apple credentials come from ~/.secrets so they never live in this repo.
set -euo pipefail
KEY_JSON="${QTR_ASC_KEY_JSON:-$HOME/.secrets/ragaphone-asc-key.json}"
export APPLE_API_KEY="${QTR_ASC_P8:-$HOME/.secrets/ragaphone-asc.p8}"
export APPLE_API_KEY_ID="$(node -p "require('$KEY_JSON').key_id")"
export APPLE_API_ISSUER="$(node -p "require('$KEY_JSON').issuer_id")"
export GH_TOKEN="${GH_TOKEN:-$(gh auth token)}"
if ! security find-identity -v -p codesigning | grep -q "Developer ID Application"; then
  echo "No Developer ID Application certificate in the keychain. See README → Updates." >&2
  exit 1
fi
VERSION="$(node -p "require('./package.json').version")"
if gh release view "v$VERSION" --repo qtr-ai/qtr-desktop >/dev/null 2>&1; then
  echo "v$VERSION is already released. Bump \"version\" in package.json first." >&2
  exit 1
fi
rm -rf dist
# Build both arches without publishing: electron-builder's own GitHub publish creates the release once per arch in
# parallel, and the second create fails ("Published releases must have a valid tag") before latest-mac.yml goes up.
npx electron-builder --mac --publish never
if ! grep -q "^version: $VERSION$" dist/latest-mac.yml; then
  echo "dist/latest-mac.yml is missing or not for $VERSION; running apps would not see this update." >&2
  exit 1
fi
# The Windows installer (x64, unsigned: SmartScreen warns on first run) and its own update feed, latest.yml.
npx electron-builder --win --x64 --publish never
if ! grep -q "^version: $VERSION$" dist/latest.yml; then
  echo "dist/latest.yml is missing or not for $VERSION; running Windows apps would not see this update." >&2
  exit 1
fi
# The Linux AppImage (self-updating, through latest-linux.yml) and .deb (x64, unsigned).
npx electron-builder --linux --x64 --publish never
if ! grep -q "^version: $VERSION$" dist/latest-linux.yml; then
  echo "dist/latest-linux.yml is missing or not for $VERSION; running Linux apps would not see this update." >&2
  exit 1
fi
# A draft: neither the running apps' updaters nor the download links see it until it is published on GitHub
# (gh release edit "v$VERSION" --repo qtr-ai/qtr-desktop --draft=false), so a bad build reaches no one until it's been tried.
gh release create "v$VERSION" --repo qtr-ai/qtr-desktop --draft --title "$VERSION" --notes "QTR $VERSION" \
  dist/*.dmg dist/*.zip dist/*.exe dist/*.AppImage dist/*.deb dist/*.blockmap dist/latest-mac.yml dist/latest.yml dist/latest-linux.yml
