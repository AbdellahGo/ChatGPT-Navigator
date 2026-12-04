# Security review for 2.0.2

## Site access and trust boundaries

| Access | Purpose |
|---|---|
| `activeTab` and `scripting` | On a toolbar click, validate the top frame and inject the isolated UI into the exact document. |
| `storage` | Keep saved records and settings in Chrome local storage and the thread index in Chrome session storage. |
| Static content script on `https://chatgpt.com/*` | Install the MAIN-world history observer before ChatGPT makes its first history request, including a later SPA transition from the home page into a chat. This grants ongoing script access on ChatGPT while the extension is enabled. |

The MAIN script runs in the host realm. It has no Chrome extension API or saved record access. Its buffer contains only the active conversation's user prompt text and stable IDs. It clears on route changes. Capturing the initial window requires observation before the toolbar is clicked. Disable the extension to prevent that observation on newly opened pages.

The isolated content script keeps the closed Shadow DOM and sandboxed editor iframe. The worker restricts local and session storage to trusted contexts and validates extension sender, frame, origin, active document grant, request schema and route. Page-world event messages are untrusted. They can provide bounded prompt rows and a renderer coordinate. Saved mutations still require the isolated sidebar's trusted user interaction, and a navigation success requires an exact mounted original. The event bridge exchanges current-page data only. It never includes saved previews, collection names, stored anchors, auth material, or cache contents.

## Source and build audit

Reviewed the supplied XPI against Mozilla's official release metadata. The archive identifies **ChatGPT Conversation Navigator 1.3.0**, manifest Gecko ID `conversation-navigator@chatgpt.local`, with Mozilla/COSE signature entries. Its SHA-256 is `3fc601d9fc1d74ce38bad0a15337b4c1276a0c3467b573f8861c2027ed2afc19`. The filename, publisher and version match the official version listing. An independent binary comparison with the remote XPI and signature-chain verification were unavailable. No source map or unbundled application source was in the XPI. [Mozilla versions and license](https://addons.mozilla.org/en-US/firefox/addon/chatgpt-conversation-navigator/versions/) · [Upstream XPI](https://addons.mozilla.org/firefox/downloads/file/5211100/chatgpt_conversation_navigator-1.3.0.xpi)

| Surface | Audit finding |
|---|---|
| Firefox `mainWorldInterceptor.js` and background loader | Early dynamic MAIN registration. Wrapping fetch observes older-page responses and emits progress. V2 adapts this under MIT with stricter method, route and size checks. |
| Firefox `assets/index.tsx-CsDOH2-1.js` | Its DOM hydration drives the oldest rendered row into view. Its older jump path walks mounted windows, and its API fallback reads an auth session token and can resolve file download URLs. The UI also includes feedback and store links. V2 ports only the relevant history observation, active-branch extraction and paging behavior. |
| Chrome 1.4.0 `mainWorldInterceptor.js` and UI bundle | Initial and paged conversations enter a page buffer. Explicit loading can increase older-page size. A renderer hook/ref supplies the target geometry. V2 implements the architecture independently. The Chrome bundle is a behavioral reference. |
| V2 `page.js` | Passes host fetch calls to the original browser API. Observes same-origin GET responses only for the active conversation and known conversation paths. While the user loads all, it can enlarge existing older-page `num_turns` up to 100. It creates no request of its own. It discards assistant messages, hidden prompts, attachment objects and unrelated branches before retention. |
| V2 `content.js` and `background.js` | Bundled UI assets and Chrome APIs. Follow saved conversation URLs only after validation on `https://chatgpt.com`. No fetch, XHR, WebSocket, beacon, remote executable script, dynamic import or remote media loader. The extension-page CSP denies connections and restricts resources to local files. |
| V2 runtime assets | Locally bundled CSS and icons. No upstream UI, attachment downloader, feedback form, runtime third-party library or external update URL. |

Normal ChatGPT paging can generate first-party requests. Selecting an older cached target can now trigger this same bounded paging flow. The active renderer must report the target missing, and observed history and restored order must support paging. Cancelling disarms the pager and skips the renderer retry. ChatGPT may finish requests it already started. The page observer preserves existing request credentials as managed by the site and browser. It reads no authentication headers, session endpoints, cookies or site storage. Text typed into a user prompt can enter the local index, including any secret pasted into that prompt. The observer retains at most 8,000 prompts and 1,000,000 text characters per active document. Large responses are bounded to 16 MiB per clone. The session cache retains bounded snapshots for up to 24 hours within the current Chrome session. Session and local extension storage are not encrypted by Navigator.

The MIT notice and author attribution are bundled in `dist/THIRD_PARTY_NOTICES.txt`. [MIT license](https://opensource.org/license/mit)

## Dependencies and supply chain

Runtime dependencies and transitive runtime dependencies are zero. The only build dependency is Microsoft TypeScript **5.9.3** (Apache-2.0), pinned in the lockfile with an npm tarball integrity value. It has zero npm dependencies in this lockfile and is excluded from all runtime assets. TypeScript remains maintained. The checked npm tag and upstream releases list **7.0.2** as the newer stable version on 4 December 2026. V2 retains the compiler version used by V1.1.3 to keep the separate navigation change reproducible. The public Snyk version check listed no direct vulnerability for `typescript@5.9.3`. Registry audit is additional coverage if registry access is available. The upstream Firefox archive also contains React, a browser polyfill, marked and DOMPurify. They are outside the reused portion. [Microsoft repository](https://github.com/microsoft/TypeScript) · [npm latest](https://registry.npmjs.org/typescript/latest) · [Pinned-version advisory check](https://security.snyk.io/package/npm/typescript/5.9.3)

## Observed verification and limits

The synthetic network test executes the packaged MAIN script with a recorded host fetch. It verifies zero fetch calls originating from bridge commands, scoped pagination changes, disarming, pass-through requests, active route checks and stale response cleanup. The renderer fixture checks explicit prompt-to-turn mapping, route-local hook discovery without a committed-root pointer, cache invalidation and ambiguity rejection. The browser fixture checks the original prompt's identity and viewport hit-testing after genuine DOM unmounting. The packaged asset test and static review cover the network-capable paths separately from manifest permission checks.

Google Chrome startup failed during Crashpad registration in the workspace. The test harness also supports Edge's Chromium runtime via a loopback DevTools connection in an isolated profile. Authenticated browser traffic, comparative live timings and live geometry compatibility are unverified. If ChatGPT changes its pagination, React representation or stable IDs, Navigator may have partial history or an unavailable jump. A wrong or ambiguous renderer candidate must fail capability checks or final identity verification. Capture and playback of real user conversation data were excluded from automated tests.
