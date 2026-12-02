# Security and privacy review

## Activation and permissions

| Permission | Use |
| --- | --- |
| activeTab | Makes the clicked tab available temporarily after the user invokes the toolbar action. |
| scripting | Runs an origin probe and injects the packaged sidebar script into the explicitly activated top-frame document in Chrome's isolated world. |
| storage | Stores user-saved data in the current profile. It also permits transient activation grants and saved-jump requests in extension session storage. |

The worker validates the tab URL against HTTPS ChatGPT conversation or conversation-start routes. The isolated origin probe returns the top-frame document identity. The worker records that identity for the clicked tab before injecting into the exact document. The content script independently checks the URL and top-frame status. Full navigation requires another click. The manifest declares only the three permissions above. [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)

## Data access and flow

1. **Rendered conversation to memory.** The DOM adapter finds chat messages inside the main conversation area through explicit user role or user turn markers. It extracts recognized visible text containers and stable IDs. It excludes assistant, tool, and system content, composer drafts, edit controls, and recognized attachment containers. The index, full message text, and search query exist in the active content script's memory.
2. **Explicit save to local storage.** An add-to-favorites or add-to-collection action sends a validated message reference and a short preview to the service worker. It confirms the entry belongs to the sender's current conversation. The worker serializes writes against the current saved state so simultaneous tabs preserve each other's changes.
3. **Saved jump.** The worker looks up the selected record, validates its canonical HTTPS ChatGPT conversation URL, and uses Chrome to navigate that same tab. A session request keeps the saved key and route for up to ten minutes so the next toolbar activation can find the prompt. Requests are consumed on activation or removed when the tab closes.
4. **Close and delete.** Closing disconnects DOM and intersection observers, unregisters browser event listeners, cancels timers and highlight animations, and removes the sidebar. Confirming **Delete all saved data** removes the extension's local state. Saved jump requests can only resolve to an entry that still exists.

Authentication and account data, cookies, site storage, private endpoints, uploaded file contents, and other tabs' contents are outside the extension's access path. The message adapter uses DOM selectors against the active conversation only.

## Data retained

| Store | Contents |
| --- | --- |
| Chrome local | Canonical conversation URL and ID, message ID or minimal fallback locator, preview up to 180 UTF-16 code units, save timestamp, favorite flag, collection names and memberships, width, and collapsed preference. |
| Chrome session | Top-frame document grants and short-lived saved-jump keys with their destination and expiry. Chrome clears the session store when the browser restarts. |
| Content memory | Current rendered prompt index, search and view state, element references, and a temporary saved-jump target. |

Chrome extension local storage is unencrypted by default. Other people with access to the profile or its backups may be able to read it. The text fallback contains a noncryptographic fingerprint and text length. It serves only as a locator with an additional preview check. Unstarring a prompt removes its record when no collections reference it. Collection deletion follows the same rule and preserves favorites. [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

## Network and messaging boundaries

The packaged runtime has no network client or remote runtime assets. It uses bundled CSS, system fonts, bundled icons, and Chrome APIs. The extension-page CSP limits scripts and images to bundled assets, denies connections, and blocks plugins, base changes, forms, and framing. The one operation that can cause network activity is when you explicitly open a saved ChatGPT conversation in Chrome.

The worker accepts internal messages only when the extension identity, top frame, active document lifecycle, ChatGPT origin and route, and session grant match. Mutation payloads are normalized, typed, and checked for expected lengths and IDs. The manifest exposes neither external messaging nor web-accessible resources. The host page has no page-to-extension message bridge. Saved content, search marks, and names are built from text nodes and fixed DOM elements. The closed Shadow DOM limits access to sidebar internals. Privileged UI controls act on trusted browser events.

## Audit results

- Reviewed application source, packaged scripts, manifest, and production assets. Runtime has zero dependencies. The pinned development dependency is the TypeScript compiler, which is outside the production package.
- Verified that the manifest requests only **activeTab**, **scripting**, and **storage**, and has no static content script or persistent host grant. Verified that the unpacked extension stays uninitialized before activation and on an unrelated synthetic HTTPS origin.
- Checked source and built scripts for network calls, dynamic code execution, unsafe HTML insertion, site storage and cookie access, and remote resource references. The artifact tests assert the expected manifest, bundled resources, and disallowed API patterns.
- Verified safe text rendering of synthetic script and image payloads, URL rejection, malformed storage validation, sender checks, DOM observation cleanup, and a confirmed data reset.
- Verified with a fresh Chrome profile that saving writes a limited record, synthetic drafts and assistant text are excluded, and saved records survive Chrome restart.

## Known limitations and remaining risks

- The adapter targets rendered ChatGPT DOM conventions. ChatGPT can change selectors, split content into new containers, or keep older messages outside the rendered DOM. A changed or virtualized layout can produce a partial index. Public DOM references informed the selectors and the automated suite verifies them on synthetic fixtures. [Public ChatGPT DOM reference](https://github.com/sevenevesai/capsula/blob/main/docs/chatgpt-dom-structure.md)
- Cross-conversation jumps require toolbar reactivation. A deleted conversation, changed branch, edited text-only prompt, or duplicated fingerprint can prevent resolution. Identical unstable prompts remain separately navigable while rendered.
- A web page controls its own layout and conversation markup. Shadow DOM is a UI isolation measure. Chrome, the installed extension package, and the integrity of the ChatGPT page remain part of the trust boundary.
- The runtime uses permissions and validation as independent controls. This is a source and build review with automated tests.

## Tests performed and outstanding verification

Strict TypeScript and the production build passed. All 10 unit and artifact tests passed. All eight browser scenarios passed on Chrome 158.0.8127.88 using offline synthetic pages and a disposable profile. The restricted Windows runner required Chrome's **--no-sandbox** flag for tests. The production extension needs no browser flags.

Live authenticated ChatGPT, older Chrome versions, screen-reader behavior, and independent security testing were outside the performed checks. A network-backed npm install and npm registry audit were unavailable in this environment. Builds used the installed TypeScript 5.9.3 compiler.

