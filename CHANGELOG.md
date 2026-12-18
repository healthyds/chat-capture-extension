# Changelog

All notable changes to orgmem Capture will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Replies are now saved as Markdown instead of plain text, on every supported site and on custom domains. Code blocks keep their line breaks and language, and lists (nested and numbered), tables, headings, bold, italic, strikethrough, inline code, links, quotes and math (as TeX) are kept. Buttons, icons and hidden labels are left out. User messages are still saved as typed. Each saved chat has `"contentFormat": "markdown"`.
- A chat saved as plain text by an older version is still recognised as the same chat, so a part-loaded page doesn't replace it.

### Fixed
- DeepSeek chats were all saved under one key ("s"), so each chat overwrote the last. Gemini chats had the same problem under "unknown". Each chat now gets its own key from its real conversation ID.
- Pages without a conversation ID yet (a new or temporary chat) are no longer saved under a shared key.
- On first visit after updating, the one surviving capture under each old broken key is moved to its real key.
- Captures stopped saving past Chrome's 10 MB default quota, so the 25 MB, 50 MB and unlimited settings never worked. The extension now asks for `unlimitedStorage`, and the chosen limit is the only cap.
- A failed save was silently ignored. It now shows a red "!" badge and a "Last save failed" note in the popup until the next good save.
- A partly loaded or scrolled page could replace a fuller capture of the same chat with fewer messages. A shorter view whose messages all match the saved ones (from the start or the end) is now skipped; an edited chat still replaces it.
- On custom domains, the copy-button extractor's alignment check could never run, because the button-count check always decided first. A user message with three or more buttons was read as the assistant's. Alignment now comes first.
- Gemini user messages started with a hidden "You said" line holding a cut-off copy of the message. That line is now dropped.
- ChatGPT chats were not captured at all on ChatGPT's newer page layout, which marks each turn with `data-turn` instead of `data-message-author-role`. Both layouts are now read, and the hidden "You said:" / "ChatGPT said:" headings are dropped.
- ChatGPT changed its layout again (December 2026) and dropped both `data-turn` and `data-message-author-role`, so still nothing was captured. The extension now reads user text from `data-user-message-bubble` and replies from `data-response-body`, and keeps the two older layouts as fallbacks.
- ChatGPT keeps only the turns near the scroll position on the page, so a long chat was saved with just the turns on screen, and each save replaced the last. Now, once per chat, the extension scrolls quickly through it to collect every turn and then puts the view back. It stops as soon as you scroll, type or click, and waits while the tab is in the background. Each message carries its ChatGPT turn key, so turns seen at different times are merged into one capture and never dropped. Only a full sweep that finds new turns (an edited chat) replaces the old ones.
- Two views of a chat whose messages had the same lengths were taken for the same view, so the second was not saved. The check now also compares ChatGPT turn keys.
- Reloading or updating the extension cut off capture in chat tabs that were already open, until each tab was reloaded. The extension now starts capture again in those tabs after an update.
- The limit check no longer reads and serialises all of storage on every save; it uses `getBytesInUse`.
- On browsers without `storage.local.getBytesInUse` (Firefox before 144, such as ESR 140), the limit check failed and nothing was saved. It now measures storage itself there.
- Turning on a site in settings asked for the `scripting` permission as well as the site. `scripting` is already granted at install, and Firefox refuses such a request, so only the site is asked for now.
- Export JSON now attaches its download link to the popup and frees the file a few seconds later, instead of at once, so the download also works in Firefox.

### Added
- Firefox support (140 or newer) from the same code as Chrome. `manifest.json` now also has a Firefox background script entry, a Firefox add-on ID and Mozilla's "collects no data" declaration. Chrome ignores these.
- `build.sh` now builds both `orgmem-capture-v<version>.zip` for Chrome and `orgmem-capture-firefox-v<version>.xpi` for Firefox, and reads the version from `manifest.json`.
- A Gemini extractor that reads each turn from Gemini's `user-query` and `model-response` elements. Gemini used to rely on the copy-button guesswork. If those elements are missing, it falls back to the old way.
- `firstSeenAt` on each capture: when the chat was first captured. It is kept on later saves; for captures from 1.0.0 it starts as their `capturedAt`.
- Node tests for conversation IDs (`node --test`).

### Changed
- Renamed from WEIMER CAPTURE to orgmem Capture, an independent fork of [weimersoftware/weimer-capture-extension](https://github.com/weimersoftware/weimer-capture-extension). Links now point to this repository, and the export file is now `orgmem-captures-<date>.json`.
- New toolbar icon: a white chat bubble with a download arrow on a blue tile, easy to see on light and dark toolbars. The badge uses the same blue.
- The console log prefix is now `[orgmem Capture]`.

### Security
- The popup put each chat's page title into its HTML unescaped, so a site could add markup (for example an image that loads from elsewhere) to the popup through its title. Titles, platform names and domain names are now escaped in the popup and settings page.

## [1.0.0] — 2026-05-19

### First public release

#### Added
- Automatic capture of chat conversations from major AI platforms
- Platform-specific extractors for ChatGPT, Claude, DeepSeek, Gemini, Grok
- Universal copy-button-based extractor as fallback for unknown platforms
- Configurable storage limit (5 / 10 / 25 / 50 MB / unlimited)
- Two strategies on limit reached: pause capture (default) or auto-delete oldest
- Global on/off toggle in popup
- Per-domain enable/disable via toggles
- Add custom domains
- Remove platforms from the list with one-click restore
- JSON export of all captures
- Clear all captures with single click
- Minimal, monochrome UI

#### Privacy
- Zero network requests
- All data stored in `chrome.storage.local`
- No analytics, no telemetry, no tracking
- Optional host permissions, granted per domain
