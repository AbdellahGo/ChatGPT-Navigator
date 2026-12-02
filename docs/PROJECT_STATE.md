# Project state for 1.1.2 Phase 1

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

## Phase 1 evidence and scope

| Captured window | User bubbles | Assistant containers | Turn keys |
| --- | ---: | ---: | ---: |
| Top | 9 | 9 | 9 |
| Middle | 2 | 2 | 2 |
| Bottom | 3 | 3 | 3 |

The bottom capture was available locally as **tests/fixtures/real-chatgpt-dom.html**. The first two use their supplied top and middle filenames. The captures have 14 distinct turn keys and no overlap. All three are missing the four legacy author, turn, message ID, and turn ID markers. The old adapter therefore had no candidates in these captures.

The modern path uses the user bubble within its accepted-prompt and virtualized-turn wrappers. The accepted-prompt ID and enclosing turn key are equal in all 14 captured prompts. The content-search turn key is a separate value. Observed assistant search ID attributes contain two to four space-separated IDs. The Phase 1 implementation reads user text only and leaves those assistant IDs for Phase 3.

**Current gate:** Phase 1 is pending the user's authenticated browser acceptance. Accumulated indexing and remount navigation are Phase 2. Modern Smart Anchors are Phase 3. Neither phase is started.

## Verification

- V1.1.0 baseline passed strict TypeScript, 15 unit and artifact tests, and 15 Chrome browser scenarios.
- The original 1.1.1 reference was a loading-shell capture. The three later captures contain rendered turns and were inspected locally as static HTML. Regression fixtures reproduce their structure with synthetic IDs and text.
- V1.1.1 baseline passed strict TypeScript, the production build, 15 unit and artifact tests, and 19 Chrome browser scenarios.
- V1.1.2 Phase 1 passed strict TypeScript, the production build, 15 unit and artifact tests, and 23 Chrome browser scenarios. The four added scenarios cover the modern mounted windows, mutation and exclusion rules, search and bookmarks, and recycled DOM nodes.
- Synthetic regressions combine the captured shell structure with authored message markup. They test hydration, boxless and nested wrappers, isolation from a simulated native keyboard handler, precise anchors, and responsive left docking. See the security report for verification details.

## Remaining verification

- Run the Phase 1 checklist in the README on authenticated ChatGPT. If a conversation still fails, collect the structural diagnostic after the prompts appear.
- Test older supported Chrome versions and assistive technologies separately.

