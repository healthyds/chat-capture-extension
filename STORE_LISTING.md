# Chrome Web Store Listing — WEIMER CAPTURE

## Store Title (max 45 chars)

```
WEIMER CAPTURE — Save AI chats locally
```
(38 chars ✓)

## Short Description (max 132 chars)

```
Save and archive your ChatGPT, Claude, Gemini, DeepSeek and Grok conversations locally. No cloud. No tracking. Just your data.
```
(126 chars ✓)

## Detailed Description (max 16,000 chars)

```
Never lose another AI chat.

WEIMER CAPTURE automatically saves your conversations from the major AI platforms — ChatGPT, Claude, DeepSeek, Gemini, Grok — locally in your browser. No account, no cloud, no third parties. Just a clean local archive of everything you've talked about.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

WHY YOU MIGHT WANT THIS

• You've had brilliant conversations with an AI and want to keep them.
• You've hit context limits and had to start a new chat, losing everything.
• You jump between Claude, ChatGPT, and others and want one place where everything is.
• You don't want OpenAI, Anthropic, or anyone else holding the only copy of your work.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

HOW IT WORKS

1. Install the extension.
2. Enable the AI platforms you use in the settings.
3. Chat normally. Captures happen automatically.
4. Open the popup any time to see what's been saved.
5. Export everything as JSON whenever you want.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

PRIVACY (the most important part)

WEIMER CAPTURE makes zero network requests. All captures are stored in your browser's local storage, scoped to your device. There is no cloud sync, no analytics, no telemetry, no tracking. The developer has no access to your data and no way to see what you've captured. Read the full privacy policy at weimersoftware.com.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

FEATURES

• Automatic capture as you chat — no buttons to press
• Works out of the box on Claude, ChatGPT, DeepSeek, Gemini, Grok
• Add any custom AI platform — the universal extractor handles most chat UIs automatically
• Configurable storage limit: 5 / 10 / 25 / 50 MB or unlimited
• Global on/off toggle
• Per-domain enable/disable
• JSON export
• Clean, minimal UI — no clutter

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

PERMISSIONS EXPLAINED

• storage — to save captures locally
• scripting — to read chat messages from the page
• host permissions (per platform, optional) — only platforms you explicitly enable

You can revoke any permission at any time from Chrome's settings.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

OPEN AND HONEST

This extension is part of WEIMER Software, a small operation focused on building useful software, nothing else. It's free. It will stay free. The full source code is open and inspectable on GitHub — verify the privacy claims for yourself.

Website: https://weimersoftware.com
Source code: https://github.com/weimersoftware/weimer-capture-extension
Issues / requests: https://github.com/weimersoftware/weimer-capture-extension/issues
```

## Category

Productivity

## Language

English

## Suggested Tags / Keywords

```
ai chat, chatgpt, claude, deepseek, gemini, grok, archive, save, export, backup, privacy, local storage, conversation history
```

## Screenshots Required (1280x800 or 640x400)

1. **Popup overview** — toolbar icon open showing captures list + toggle + stats
2. **Settings page** — platform toggles + storage limit + brand footer
3. **Hero shot** — extension working on a real chat page (Claude or ChatGPT) with badge visible
4. **Empty state** — clean popup before first capture
5. **Storage limit UI** — settings page showing storage progress bar

## Promo Tile (optional, 440x280)

- Black background
- White WEIMER CAPTURE wordmark
- Tagline: "Useful software, nothing else."

## Single Purpose Description

(Chrome Web Store now requires a "single purpose" statement)

```
WEIMER CAPTURE has a single purpose: to automatically save the user's conversations from supported AI chat platforms (ChatGPT, Claude, DeepSeek, Gemini, Grok, and user-added custom domains) into the user's own local browser storage, so that the user has a personal archive of their AI conversations. The extension does not transmit captured data anywhere; all data remains in chrome.storage.local on the user's device.
```

## Justification for Permissions

(Required for store submission)

**storage:**
> Required to save the user's captured chat conversations locally in `chrome.storage.local`. No other use.

**scripting:**
> Required to inject the content script that reads chat messages from the DOM of the AI platforms the user has explicitly enabled. The injected script reads page content only — it does not modify the page or send data anywhere.

**activeTab:**
> Used when the user opens the extension popup, to provide a current-tab context. Not used to access tab content automatically.

**host_permissions (optional, per domain):**
> Each AI platform (claude.ai, chatgpt.com, chat.deepseek.com, gemini.google.com, grok.com) is requested as an *optional* permission. The user grants permission explicitly per domain in the extension's settings, and can revoke it at any time. The extension cannot run on any site the user has not explicitly enabled.

## Privacy Policy URL

(Required field in store submission)

```
https://weimersoftware.com/privacy-weimer-capture
```

You'll need to host the contents of `PRIVACY.md` at this URL before submission. Alternatively, link to the privacy policy on GitHub:
```
https://github.com/weimersoftware/weimer-capture-extension/blob/main/PRIVACY.md
```
A hosted page on your domain looks more professional, but the GitHub URL works for review.

## Support Email

```
(your contact email — required by store)
```
