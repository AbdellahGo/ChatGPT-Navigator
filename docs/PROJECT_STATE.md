# Project state

## Delivered

- Manifest V3 extension in **dist/** with toolbar activation, top-frame origin checks, and an isolated content script.
- Rendered user-message extraction, conversation-aware indexing, search, preview expansion, active-row highlighting, direct jumps, and scroll-to-top.
- Favorites, multi-collection membership, local persistence, a confirmed data reset, and saved-jump handoff between conversations.
- Resizable, collapsible Shadow DOM sidebar with light and dark themes, keyboard controls, and RTL message text.
- Unit, artifact, and unpacked-Chrome browser tests with synthetic conversations. Installation and security documentation are included.

## Technical decisions

- Build with strict TypeScript and a small static bundler. Use browser-native APIs and no runtime dependencies.
- Keep ChatGPT selectors in one DOM adapter. Prefer message IDs, then turn IDs. Use a text fallback only when unique among rendered messages.
- Keep the conversation index transient. Serialize local writes in the worker and keep pending navigation keys in Chrome session storage.
- Inject only after a toolbar click. For a saved prompt in another conversation, continue the jump after the next toolbar click on the destination page.

## Remaining verification

- Validate on live ChatGPT when the user chooses to try the extension. The selector adapter may need updates when ChatGPT changes its DOM.
- Test older supported Chrome versions and assistive technologies separately.

