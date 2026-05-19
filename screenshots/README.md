# Screenshots for Chrome Web Store

This folder contains 5 HTML mockups, each designed at exactly **1280×800 pixels** — the size Chrome Web Store expects.

## How to turn them into PNGs

### Method 1 — Chrome DevTools (recommended, exact size)

For each HTML file (`01-hero.html` to `05-universal.html`):

1. Open the file in Chrome (drag onto Chrome, or `cmd+O`)
2. Open DevTools: `Cmd + Opt + I` (or right-click → Inspect)
3. Toggle the **device toolbar**: `Cmd + Shift + M` (icon next to "Elements")
4. At the top, set:
   - Dimensions: **Responsive**
   - Width: **1280**
   - Height: **800**
   - DPR: **1**
5. Click the **three dots** menu in the device toolbar → **Capture screenshot**
6. PNG gets saved to your Downloads folder, exactly 1280×800

### Method 2 — macOS Screenshot (faster, may need cropping)

1. Open the file in Chrome
2. Maximize the window
3. Press `Cmd + Shift + 4`, then **press Space**, then click on the page
4. Crop the resulting PNG to exactly 1280×800 in Preview

## What each screenshot shows

| File | Use as | Purpose |
|---|---|---|
| `01-hero.html` | **Main listing image** | Marketing hero with popup preview |
| `02-platforms.html` | Settings screenshot | Shows the platform toggle UI |
| `03-storage.html` | Storage limit screenshot | Shows storage controls |
| `04-privacy.html` | Privacy highlight | Dark hero emphasizing the privacy promise |
| `05-universal.html` | Universal compatibility | Shows the 5 supported platforms + universal detector |

## Order for submission

Upload them to Chrome Web Store in this order — the first one is shown most prominently:

1. `01-hero.png` (the marketing hero)
2. `04-privacy.png` (privacy is the killer feature)
3. `05-universal.png` (platform compatibility)
4. `02-platforms.png` (settings UI proof)
5. `03-storage.png` (configurability proof)
