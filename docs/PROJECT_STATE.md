# Project state for 1.1.0

## Delivered

- Manifest V3 extension in **dist/** with toolbar activation, top-frame origin checks, and an isolated content script.
- Rendered user-message extraction, conversation-aware indexing, search, preview expansion, active-row highlighting, direct jumps, and scroll-to-top.
- Favorites, multi-collection membership, local persistence, a confirmed data reset, and saved-jump handoff between conversations.
- Smart Anchors with pointer and keyboard selection, range and container targets, local metadata search, precise jumps, and mixed message and anchor collections.
- Resizable, collapsible Shadow DOM sidebar with light and dark themes, keyboard controls, and RTL message text.
- Unit, artifact, and unpacked-Chrome browser tests with synthetic conversations. Installation and security documentation are included.

## Technical decisions

- Build with strict TypeScript and a small static bundler. Use browser-native APIs and no runtime dependencies.
- Keep ChatGPT selectors in one DOM adapter. Prefer message IDs, then turn IDs. Use a text fallback only when unique among rendered messages.
- Keep the conversation index transient. Serialize local writes in the worker and keep pending navigation keys in Chrome session storage.
- Use a separate versioned anchor locator scoped first to a canonical conversation and then to a stable response or turn. Verify a type and fingerprint and require a unique match. Retry delayed content for up to about five seconds after an explicit open.
- Keep the existing Chrome local storage key. Read V1 records as schema 2 in memory, then write the validated schema atomically on the next change. Keep collection entry ordering and bookmark keys.
- Inject only after a toolbar click. For a saved prompt in another conversation, continue the jump after the next toolbar click on the destination page.

## Verification

- V1.0.0 baseline passed 10 unit and artifact tests and eight Chrome browser scenarios.
- V1.1.0 passed strict TypeScript, the production build, 15 unit and artifact tests, and 15 Chrome browser scenarios. Chrome 158 used offline synthetic fixtures and a disposable profile.

## Remaining verification

- Validate on live ChatGPT when the user chooses to try the extension. The selector adapter may need updates when ChatGPT changes its DOM.
- Test older supported Chrome versions and assistive technologies separately.

