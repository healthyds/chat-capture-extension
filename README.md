# WEIMER CAPTURE

> Save and archive your AI chat conversations locally. Never lose a chat again.

A lightweight Chrome extension that automatically captures conversations from major AI platforms (ChatGPT, Claude, DeepSeek, Gemini, Grok) and stores them locally in your browser. No cloud upload. No third parties. No tracking.

## Features

- **Automatic capture** — Conversations are recorded as you chat, no manual action required.
- **Multi-platform** — Works out of the box on ChatGPT, Claude, DeepSeek, Gemini, and Grok.
- **Custom domains** — Add any AI platform you want to capture.
- **Universal extractor** — Falls back to a copy-button-based detector on unknown platforms, so it works on most chat UIs without configuration.
- **Local-only storage** — All data stays in `chrome.storage.local` on your device.
- **Configurable storage limit** — 5, 10, 25, 50 MB or unlimited.
- **Two strategies on limit** — pause capturing (safe, default) or auto-delete oldest captures.
- **Global on/off toggle** — pause everything with one click.
- **JSON export** — download all captures as a single JSON file.
- **Full user control** — remove any platform from the list at any time, restore defaults with one click.

## Privacy

WEIMER CAPTURE makes **no network requests**. All captured data is stored locally in your browser's `chrome.storage.local`. The developer has no access to your data. See [PRIVACY.md](PRIVACY.md) for the full policy.

## Installation

### Chrome Web Store (recommended)

Coming soon.

### Manual installation (developer mode)

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this folder
5. The extension icon will appear in your toolbar

## Contributing

Issues and pull requests are welcome:  
https://github.com/weimersoftware/weimer-capture-extension

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## Usage

After installation:

1. Click the extension icon to open the popup.
2. Click the gear icon to open settings.
3. Enable the AI platforms you want to capture from.
4. Chrome will ask for permission for each domain — allow it.
5. Visit any enabled AI platform and chat normally. Captures happen automatically.
6. Open the popup to view captures, see statistics, export, or clear.

## File structure

```
manifest.json    Manifest V3, optional host permissions
content.js       DOM extraction logic per platform + universal fallback
background.js   Service worker (badge updates, script registration)
popup.html/js   Popup UI (captures list, toggle, export, clear)
options.html/js Settings page (platforms, custom domains, storage limit)
icon-*.png      Toolbar icons in 16, 32, 48, 128 px
icon.svg        Source SVG for regenerating icons
generate-icons.sh Script to regenerate PNG icons from icon.svg
```

## Roadmap

- Preview captures before export
- Additional platforms by community request
- IndexedDB migration for larger storage capacity
- Community-contributed selectors for niche platforms

## License

MIT — see [LICENSE](LICENSE).

---

Part of WEIMER Software. Useful software, nothing else.  
[weimersoftware.com](https://weimersoftware.com)
