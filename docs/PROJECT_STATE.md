# Project state for 1.1.1

## Delivered

- Manifest V3 extension in **dist/** with toolbar activation, top-frame origin checks, and an isolated content script.
- Rendered user-message extraction, conversation-aware indexing, search, preview expansion, active-row highlighting, direct jumps, and scroll-to-top.
- Favorites, multi-collection membership, local persistence, a confirmed data reset, and saved-jump handoff between conversations.
- Smart Anchors with pointer and keyboard selection, range and container targets, local metadata search, precise jumps, and mixed message and anchor collections.
- Resizable, collapsible Shadow DOM sidebar with light and dark themes, keyboard controls, and RTL message text.
- Unit, artifact, and unpacked-Chrome browser tests with synthetic conversations. Installation and security documentation are included.
- Left-side dock and launcher, right-edge resize, loading-shell status, nested author compatibility, and isolated editors.

## Technical decisions

- Build with strict TypeScript and a small static bundler. Use browser-native APIs and no runtime dependencies.
- Keep ChatGPT selectors in one DOM adapter. Prefer message IDs, then turn IDs. Use a text fallback only when unique among rendered messages.
- Keep the conversation index transient. Serialize local writes in the worker and keep pending navigation keys in Chrome session storage.
- Use a separate versioned anchor locator scoped first to a canonical conversation and then to a stable response or turn. Verify a type and fingerprint and require a unique match. Retry delayed content for up to about five seconds after an explicit open.
- Keep the existing Chrome local storage key. Read V1 records as schema 2 in memory, then write the validated schema atomically on the next change. Keep collection entry ordering and bookmark keys.
- Inject only after a toolbar click. For a saved prompt in another conversation, continue the jump after the next toolbar click on the destination page.

## Verification

- V1.1.0 baseline passed strict TypeScript, 15 unit and artifact tests, and 15 Chrome browser scenarios.
- The supplied live-site snapshot was parsed locally as static HTML. It contains the opening skeleton, native rail, timeline scroll host, and pending composer, with zero rendered message-role or turn markers and zero message or turn IDs. It provides shell evidence only.
- V1.1.1 passed strict TypeScript, the production build, 15 unit and artifact tests, and 19 Chrome browser scenarios.
- Synthetic regressions combine the captured shell structure with authored message markup. They test hydration, boxless and nested wrappers, isolation from a simulated native keyboard handler, precise anchors, and responsive left docking. See the security report for verification details.

## Remaining verification

- Run the README acceptance checks on loaded authenticated ChatGPT. If a conversation still fails, collect the README's structural diagnostic after hydration. The exact cause on the reported loaded conversation is still unverified.
- Test older supported Chrome versions and assistive technologies separately.

