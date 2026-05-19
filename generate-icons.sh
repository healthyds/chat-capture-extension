#!/bin/bash
# Generate PNG icons in all required sizes from icon.svg
# Run this once on your Mac to create the icon set.

set -e

cd "$(dirname "$0")"

# Check for rsvg-convert (best quality) or fall back to sips / qlmanage
if command -v rsvg-convert &> /dev/null; then
    echo "Using rsvg-convert..."
    for size in 16 32 48 128; do
        rsvg-convert -w $size -h $size icon.svg -o icon-${size}.png
        echo "  ✓ icon-${size}.png"
    done
elif command -v magick &> /dev/null; then
    echo "Using ImageMagick..."
    for size in 16 32 48 128; do
        magick -background none -density 384 icon.svg -resize ${size}x${size} icon-${size}.png
        echo "  ✓ icon-${size}.png"
    done
elif command -v convert &> /dev/null; then
    echo "Using ImageMagick (legacy)..."
    for size in 16 32 48 128; do
        convert -background none -density 384 icon.svg -resize ${size}x${size} icon-${size}.png
        echo "  ✓ icon-${size}.png"
    done
else
    echo "No SVG converter found. Install one of these:"
    echo "  brew install librsvg     (recommended, best quality)"
    echo "  brew install imagemagick (alternative)"
    exit 1
fi

echo ""
echo "Done. PNGs ready for the extension."
