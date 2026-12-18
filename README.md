# orgmem Capture

> Save and archive your AI chat conversations locally. Never lose a chat again.

A lightweight Chrome and Firefox extension that automatically captures conversations from major AI platforms (ChatGPT, Claude, DeepSeek, Gemini, Grok) and stores them locally in your browser. No cloud upload. No third parties. No tracking.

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
- **Formatting kept** — replies are saved as Markdown, so code blocks, lists, tables, headings, bold, italic, links and math survive.
- **Full user control** — remove any platform from the list at any time, restore defaults with one click.

## Privacy

orgmem Capture makes **no network requests**. All captured data is stored locally in your browser's `chrome.storage.local`. The developer has no access to your data. See [PRIVACY.md](PRIVACY.md) for the full policy.

## Installation

### Chrome Web Store (recommended)

Coming soon.

### Manual installation (developer mode)

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this folder
5. The extension icon will appear in your toolbar

### Firefox

The same folder works in Firefox 140 or newer. There is no separate Firefox copy of the code.

To try it (removed again when Firefox closes):

1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on...**
3. Select `manifest.json` in this folder
4. Open the add-on's settings from the toolbar popup and turn on the sites you want

To keep it installed, Firefox needs a signed copy. Run `./build.sh`, then sign `orgmem-capture-firefox-v<version>.xpi` on [addons.mozilla.org](https://addons.mozilla.org/developers/) with your own Mozilla account, choosing **On your own** so it stays private and unlisted. Signing is free and usually automatic. Install the signed `.xpi` it gives back by opening it in Firefox. The add-on ID in `manifest.json` (`browser_specific_settings.gecko.id`) is fixed once a copy is signed.

Captures are kept per browser, so captures made in Chrome don't appear in Firefox.

### Building

`./build.sh` makes both packages from the same files: `orgmem-capture-v<version>.zip` for Chrome and `orgmem-capture-firefox-v<version>.xpi` for Firefox.

## Contributing

Forked from: 
https://github.com/weimersoftware/weimer-capture-extension

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## Usage

After installation:

1. Click the extension icon to open the popup.
2. Click the gear icon to open settings.
3. Enable the AI platforms you want to capture from.
4. Your browser will ask for permission for each domain — allow it.
5. Visit any enabled AI platform and chat normally. Captures happen automatically.
6. Open the popup to view captures, see statistics, export, or clear.

## Export format

Export JSON in the popup downloads one array with a record per chat:

```json
[
  {
    "platform": "claude",
    "url": "https://claude.ai/chat/0b1c2d3e-...",
    "title": "Listing files",
    "conversationId": "0b1c2d3e-...",
    "contentFormat": "markdown",
    "messageCount": 2,
    "userMessages": 1,
    "assistantMessages": 1,
    "firstSeenAt": "2026-12-18T03:41:00.000Z",
    "capturedAt": "2026-12-18T03:45:00.000Z",
    "messages": [
      { "role": "user", "content": "How do I list files?", "index": 0, "length": 20 },
      { "role": "assistant", "content": "Use `ls`:\n\n```bash\nls -la\n```", "index": 1, "length": 29 }
    ]
  }
]
```

Each reply's `content` is Markdown (GitHub style: fenced code blocks with the language, pipe tables, `$...$` and `$$...$$` for math). User messages are saved as typed, as plain text. Chats saved before this change have no `contentFormat` field and hold plain text. ChatGPT messages also carry a `turnKey`.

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

