#!/bin/bash
# Build a clean ZIP for Chrome Web Store submission.
# Excludes dev files (.sh scripts, .svg sources, README, LICENSE, .DS_Store, etc.)

set -e

cd "$(dirname "$0")"

OUT="orgmem-capture-v1.0.0.zip"
rm -f "$OUT"

# Files that ship with the extension
zip -r "$OUT" \
    manifest.json \
    content.js \
    background.js \
    popup.html \
    popup.js \
    options.html \
    options.js \
    icon-16.png \
    icon-32.png \
    icon-48.png \
    icon-128.png

echo ""
echo "Built: $OUT"
echo ""
echo "Size: $(du -h "$OUT" | cut -f1)"
echo ""
echo "Upload this file to the Chrome Web Store Developer Dashboard:"
echo "  https://chrome.google.com/webstore/devconsole"
