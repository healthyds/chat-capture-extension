# Changelog

All notable changes to WEIMER CAPTURE will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
