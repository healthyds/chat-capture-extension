# Changelog

All notable changes to WEIMER CAPTURE will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- DeepSeek chats were all saved under one key ("s"), so each chat overwrote the last. Gemini chats had the same problem under "unknown". Each chat now gets its own key from its real conversation ID.
- Pages without a conversation ID yet (a new or temporary chat) are no longer saved under a shared key.
- On first visit after updating, the one surviving capture under each old broken key is moved to its real key.
- Captures stopped saving past Chrome's 10 MB default quota, so the 25 MB, 50 MB and unlimited settings never worked. The extension now asks for `unlimitedStorage`, and the chosen limit is the only cap.
- A failed save was silently ignored. It now shows a red "!" badge and a "Last save failed" note in the popup until the next good save.
- The limit check no longer reads and serialises all of storage on every save; it uses `getBytesInUse`.

### Added
- Node tests for conversation IDs (`node --test`).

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
