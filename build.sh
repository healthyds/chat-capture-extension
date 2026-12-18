#!/bin/bash
# Build clean packages for Chrome and Firefox from the same files.
# Excludes dev files (.sh scripts, .svg sources, README, LICENSE, tests, etc.)
#
#   orgmem-capture-v<version>.zip          Chrome (Chrome Web Store upload)
#   orgmem-capture-firefox-v<version>.xpi  Firefox (sign it on addons.mozilla.org)

set -e

cd "$(dirname "$0")"

VERSION="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' manifest.json | head -n 1)"
if [ -z "$VERSION" ]; then
    echo "Could not read the version from manifest.json" >&2
    exit 1
fi

CHROME_OUT="orgmem-capture-v$VERSION.zip"
FIREFOX_OUT="orgmem-capture-firefox-v$VERSION.xpi"

# Files that ship with the extension
FILES=(
    manifest.json
    content.js
    background.js
    popup.html
    popup.js
    options.html
    options.js
    icon-16.png
    icon-32.png
    icon-48.png
    icon-128.png
)

rm -f "$CHROME_OUT" "$FIREFOX_OUT"

# Both browsers read the same manifest: Chrome uses background.service_worker,
# Firefox uses background.scripts and browser_specific_settings.
zip -q -X "$CHROME_OUT" "${FILES[@]}"
zip -q -X "$FIREFOX_OUT" "${FILES[@]}"

echo ""
echo "Built: $CHROME_OUT ($(du -h "$CHROME_OUT" | cut -f1))"
echo "Built: $FIREFOX_OUT ($(du -h "$FIREFOX_OUT" | cut -f1))"
echo ""
echo "Chrome: upload $CHROME_OUT to the Chrome Web Store Developer Dashboard:"
echo "  https://chrome.google.com/webstore/devconsole"
echo ""
echo "Firefox: release builds only keep signed add-ons. Sign $FIREFOX_OUT"
echo "on addons.mozilla.org, choosing 'On your own' for a private, unlisted add-on."
