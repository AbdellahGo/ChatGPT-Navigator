# Project state for 1.1.3

## Delivered

- Manifest V3 extension in **dist/** with toolbar activation, top-frame origin checks, and an isolated content script.
- Rendered user-message extraction, conversation-aware indexing, search, preview expansion, active-row highlighting, direct jumps, and scroll-to-top.
- Favorites, multi-collection membership, local persistence, a confirmed data reset, and saved-jump handoff between conversations.
- Smart Anchors with pointer and keyboard selection, range and container targets, local metadata search, precise jumps, and mixed message and anchor collections.
- Resizable, collapsible Shadow DOM sidebar with light and dark themes, keyboard controls, and RTL message text.
- Unit, artifact, and unpacked-Chrome browser tests with synthetic conversations. Installation and security documentation are included.
- Left-side dock and launcher, right-edge resize, loading-shell status, nested author compatibility, and isolated editors.

- Session cache for accumulated prompts, restored by tab and conversation across Navigator close and ChatGPT refresh. It reports cache coverage and supports confirmed per-conversation clearing.

## Technical decisions

- Build with strict TypeScript and a small static bundler. Use browser-native APIs and no runtime dependencies.
- Keep ChatGPT selectors in one DOM adapter. Prefer message IDs, then turn IDs. Use a text fallback only when unique among rendered messages.
- Keep the modern index scoped to one active conversation. Merge stable prompt and turn keys as the DOM mounts and unmounts. Order entries using measured geometry and overlapping observations. Drop detached element references. Leave ambiguous branch history discoverable, and replace a prior prompt when the same observed turn supplies a distinct verified prompt ID.
- Share bounded viewport traversal between an explicit scan and a user-requested remount. Read approximate positions only as hints. Confirm exact prompt or anchor identity from the mounted DOM before performing the final jump.
- Keep the existing Chrome local storage key. Read V1 records as schema 2 in memory, then write the validated schema atomically on the next change. Keep collection entry ordering and bookmark keys.
- Broker session cache reads and writes through the trusted worker. Keep the saved data schema separate. Serialize only stable user-prompt rows and approximate geometry. Restore rows without DOM references and verify mounted targets against the current conversation.
- Inject only after a toolbar click. For a saved prompt in another conversation, continue the jump after the next toolbar click on the destination page.

## Phase 1 evidence and scope

| Captured window | User bubbles | Assistant containers | Turn keys |
| --- | ---: | ---: | ---: |
| Top | 9 | 9 | 9 |
| Middle | 2 | 2 | 2 |
| Bottom | 3 | 3 | 3 |

The bottom capture was available locally as **tests/fixtures/real-chatgpt-dom.html**. The first two use their supplied top and middle filenames. The captures have 14 distinct turn keys and no overlap. All three are missing the four legacy author, turn, message ID, and turn ID markers. The old adapter therefore had no candidates in these captures.

The modern path uses the user bubble within its accepted-prompt and virtualized-turn wrappers. The accepted-prompt ID and enclosing turn key are equal in all 14 captured prompts. The content-search turn key is a separate value. Observed assistant search ID attributes contain two to four space-separated IDs. Ordinary indexing still reads only user prompts. Assistant owners are inspected for explicit anchor capture and resolution. A unique structural selection or DIL ID wins over search aliases. Multiple search tokens alone supply no owner.

**Root causes resolved:** Phase 1 replaced the legacy-only prompt adapter. The Phase 1 index then replaced every row from a fresh DOM snapshot, so virtualization removed older rows. Legacy-only owner matching also rejected modern assistant targets. Phases 2 and 3 add accumulated discovery, remounting, and verified modern response and DIL component ownership.

**Acceptance:** The user accepted Phase 1 on authenticated ChatGPT at commit cdeef917bda7613f3ad0618576227a12fd689a24. The user also accepted 1.1.2 at commit c61f8c1ef7fa50f884cb1900d50e514e4503622e on authenticated ChatGPT, including full scans, index retention while scrolling, unmounted navigation, favorites and collections, anchor selection and precise jumps, keyboard isolation, and left placement.

## 1.1.3 findings

Closing Navigator destroyed the only accumulated index. The close action now cancels active work, submits an immutable snapshot when a write is pending, and tears down the sidebar immediately. The next activation in the same tab reloads its snapshot and reconciles it with the current DOM. Chrome session storage loses its cache on a browser restart or extension reload. Pending responses are scoped to the route and writer generation.

The existing sandboxed about:blank frame showed no script attempt or warning during clean activation in Chrome 158. An intentionally blocked script in a separate synthetic frame produced the reported warning. The source of the reported live attempt remains unconfirmed. The frame sandbox and keyboard isolation are unchanged.

## Verification

- V1.1.0 baseline passed strict TypeScript, 15 unit and artifact tests, and 15 Chrome browser scenarios.
- The original 1.1.1 reference was a loading-shell capture. The three later captures contain rendered turns and were inspected locally as static HTML. Regression fixtures reproduce their structure with synthetic IDs and text.
- V1.1.1 baseline passed strict TypeScript, the production build, 15 unit and artifact tests, and 19 Chrome browser scenarios.
- V1.1.2 Phase 1 passed strict TypeScript, the production build, 15 unit and artifact tests, and 23 Chrome browser scenarios.
- V1.1.2 Phases 2 and 3 passed strict TypeScript, the production build, 15 unit and artifact tests, and 29 Chrome browser scenarios. The recycling fixture verifies 14 prompts in order, position restoration through layout growth and cancellation, modern DIL and range anchors, route isolation, and saved target remounting after restart.
- V1.1.3 passed strict TypeScript, the production build, 21 unit and artifact tests, and 36 browser test entries (31 scenarios and five suite groups) on Chrome 158. Chrome coverage exercises close and reopen, page refresh and reactivation, exact remounting of restored prompts, newly added prompts, same-tab routes, separate tabs, tab closure, both clear actions, and the sandbox warning.
- Synthetic regressions combine the captured shell structure with authored message markup. They test hydration, boxless and nested wrappers, isolation from a simulated native keyboard handler, precise anchors, and responsive left docking. See the security report for verification details.

## Remaining verification

- Run the 1.1.3 cache checklist in the README on authenticated ChatGPT and record any recurring sandbox warning. Exact ordering between disjoint windows remains an estimate until stable observations overlap. A pass through the scroll range can still miss a prompt that the host never mounts.
- Test older supported Chrome versions and assistive technologies separately.

