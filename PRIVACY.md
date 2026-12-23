# Privacy Policy for orgmem Capture

**Last updated: May 19, 2026**

## Summary

orgmem Capture is a browser extension for Chrome and Firefox that captures and locally archives your conversations with AI chat platforms (such as ChatGPT, Claude, DeepSeek, Gemini, and Grok). **All data stays on your device.** Nothing is uploaded, transmitted, or shared with any third party, including the developer.

## What Data is Collected

When you visit an AI platform that you have explicitly enabled in the extension's settings, orgmem Capture reads the visible chat messages from the page's DOM and stores them locally in your browser's storage (`chrome.storage.local`). The data stored includes:

- The text of user and assistant messages
- The platform name (e.g., "claude", "chatgpt")
- The page URL and conversation title
- A timestamp of when the capture occurred

This data is identical to what is already visible on the page and what you could manually copy yourself.

## Where Your Data Goes

**Nowhere except your own browser.** Specifically:

- Data is stored in `chrome.storage.local`, which is scoped to your browser profile on your device.
- Capture reads the rendered page locally. **Reopen chat** opens the provider's normal HTTPS conversation URL in a new tab when you click it. Your browser loads that page using the current profile. The extension makes no background requests for transcripts and sends no stored messages to the provider.
- The extension has no analytics, no telemetry, and no tracking of any kind.
- The developer has no access to your data and no way to see what you have captured.

## What Permissions the Extension Uses

- **`storage`** -- Required to save your captures locally.
- **`scripting`** -- Required to inject the capture script into the AI platforms you enable.
- **`activeTab`** -- Used to interact with the currently active tab when you open the popup.
- **Host permissions for AI platforms** (`https://claude.ai/*`, `https://chatgpt.com/*`, etc.) -- Optional and granted per domain. Only platforms you explicitly enable in settings will have permission to be read.

You can revoke any of these permissions at any time from your browser's extension settings or from the extension's options page.

## Data Retention and Deletion

- All data remains on your device until you explicitly delete it.
- You can delete individual captures or all captures using the "Clear all" button in the extension popup.
- Uninstalling the extension removes all stored data permanently.

## Data Export

The extension provides a manual JSON export of all your captures via the "Export JSON" button. The exported file is saved to your local Downloads folder. The developer never receives a copy of this export.

## Third-Party Services

orgmem Capture uses **no third-party services**, no external APIs, and no analytics platforms.

## Children's Privacy

This extension does not knowingly collect data from anyone, including children, because it does not collect data in any meaningful sense -- all data remains locally on the user's own device.

## Changes to this Policy

If this policy ever changes, the updated version will be published in the extension's repository and announced via the extension's update notes.

## Contact

For questions or concerns about this privacy policy or the extension, visit:

**https://github.com/healthyds/chat-capture-extension**
