# Contributing to orgmem Capture

Thanks for your interest in contributing. This is a small, focused project, but contributions are welcome.

## Reporting bugs

If a capture is failing on a specific platform:

1. Open the developer console on the platform's page (F12 → Console)
2. Look for messages starting with `[orgmem Capture]`
3. Open an issue with:
   - Platform URL (without sensitive content)
   - What you expected to be captured
   - What actually got captured (you can sanitize the JSON export)
   - Any console errors

## Adding a new platform

The universal copy-button-based extractor handles most modern chat UIs automatically. If a platform fails:

1. Open the platform's chat page
2. Run the diagnostic snippet from the issue template (we'll add this)
3. Submit the output in an issue, or
4. Submit a PR that adds the platform to `extractMessages()` in `content.js`

## Code style

- Plain JavaScript, no transpilation, no build step
- Match the existing style (2-space indents, semicolons, descriptive comments)
- All UI text in English
- No external dependencies — keep it dependency-free

## Privacy is non-negotiable

This extension stores nothing remotely. No PRs that:

- Add analytics, telemetry, or any phone-home behavior
- Add cloud sync to a third-party service (even optional)
- Add tracking pixels, fingerprinting, or user identification

Local storage only. Always.

## Pull requests

1. Fork
2. Create a feature branch
3. Make your changes
4. Test on Chrome and Firefox (Manifest V3, one shared codebase; avoid APIs only one browser has)
5. Open a PR with a clear description

Small PRs are easier to review than big ones.

## Questions

For bigger questions or ideas, open a discussion issue first before coding.
