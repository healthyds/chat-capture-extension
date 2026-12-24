# orgmem Capture

> Save and archive your AI chat conversations locally. Check coverage before relying on a capture.

A lightweight Chrome and Firefox extension that automatically captures conversations from major AI platforms (ChatGPT, Claude, OpenEvidence, DeepSeek, Gemini, Grok) and stores them locally in your browser. No cloud upload. No third parties. No tracking.

## Features

- **Automatic capture** -- Conversations are recorded as you chat, no manual action required.
- **Multi-platform** -- Works out of the box on ChatGPT, Claude, OpenEvidence, DeepSeek, Gemini, and Grok.
- **Custom domains** -- Add any AI platform you want to capture.
- **Universal extractor** -- Falls back to a copy-button-based detector on unknown platforms, so it works on most chat UIs without configuration.
- **Local-only storage** -- All data stays in `chrome.storage.local` on your device.
- **Configurable storage limit** -- 5, 10, 25, 50 MB or unlimited.
- **Two strategies on limit** -- pause capturing (safe, default) or auto-delete oldest captures.
- **Global on/off toggle** -- pause everything with one click.
- **JSON export** -- download all captures as a single JSON file.
- **Formatting kept** -- replies are saved as Markdown, so code blocks, lists, tables, headings, bold, italic, links and math survive.
- **Full user control** -- remove any platform from the list at any time, restore defaults with one click.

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
4. Your browser will ask for permission for each domain -- allow it.
5. Visit any enabled AI platform and chat normally. Captures happen automatically.
6. Open the popup to view captures, see statistics, export, or clear.

## Checking older messages

Ordinary capture reads the mounted conversation without moving the viewport. A page can unload earlier turns. Read the coverage shown next to each chat in the popup.

- **Partial** means the available view could not establish both ends or a response was still missing. For ChatGPT and numbered Claude transcripts, disjoint runs stay separate until an overlapping view connects them. Only the main run is in `messages`. The optional `fragments` field holds the other runs for recovery.
- **Complete** means the extension saw a paired, bounded view of the displayed branch. For Claude it checks positions, text and roles across overlapping views. A page can report a count that excludes older messages. For a long ChatGPT chat it checks overlap and waits for the top to stop moving. A site can still hide content or load it late. This is a browser observation, without independent provider confirmation.
- **Conflict** means the views disagree. Review the current branch before replacing the snapshot. **Unverified** includes older exports and platforms without coverage checks.

**Reply pending** means the browser saw a submitted question without a saved answer. Leave its tab open or use **Reopen chat** to load the provider page in a new tab. A closed tab cannot observe later replies. If you leave before the prompt reaches the page, even the pending warning may be missed.

**History gap** means the current page could not be joined to a saved section. Claude may number the last page from one again. The extension keeps disconnected text in `fragments` or, for a Claude page without reliable positions, `unplaced`. Check the count in the profile that will export. Each profile has separate storage. Back up the JSON before running a full pass.

`pendingSince` is the time the pending question was observed and `lastCompleteAt` is the last known complete local save. Earlier versions may lack these timestamps. The export confirmation lets you save a backup with incomplete chats.

For a chat that was open from the beginning, let the last reply finish and allow a few seconds for the local save. Check the count and final reply before relying on the export. A chat first opened after it grew long can be missing its beginning. A fresh profile cannot automatically reconstruct messages it never saw.

For OpenEvidence, enable www.openevidence.com and open a saved /ask/ conversation. Expand the References sections and let the answer finish. The extension reads submitted questions from numbered turns and saves citations with each answer. The free-standing draft field and suggested follow-ups are excluded. **Capture full chat** rechecks the loaded turns. Reopen the saved page if a question was edited or the site reused rows when you switched chats. Older custom-domain records remain separate and may lack the prompt.

For a long ChatGPT or Claude thread, export a backup first. Open the conversation, let it finish responding, and click **Capture full chat**. This action scrolls the active page. It can take minutes. Keep the tab visible. Using the mouse wheel, typing or clicking the page cancels the pass. A completed pass replaces the local record with the displayed branch. If it stops, retry when the page is ready. For important archives, compare with a provider export.

A fresh ChatGPT thread can retain a temporary target while acquiring a URL. The extension binds it once to that address after a new chat transition. If the site changes its layout and no record appears, open the conversation directly in a fresh tab and check it again.

## Export format

Export JSON in the popup downloads one array with a record per chat:

```json
[
  {
    "platform": "claude",
    "schemaVersion": 2,
    "coverage": "complete",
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

MIT -- see [LICENSE](LICENSE).

