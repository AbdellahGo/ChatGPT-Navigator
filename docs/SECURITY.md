# Security and privacy review for 1.1.4

## Activation and permissions

| Permission | Use |
| --- | --- |
| activeTab | Makes the clicked tab available temporarily after the user invokes the toolbar action. |
| scripting | Runs an origin probe and injects the packaged sidebar script into the explicitly activated top-frame document in Chrome's isolated world. |
| storage | Stores user-saved data in the current profile. It also permits conversation caches, transient activation grants, and saved-jump requests in extension session storage. |

The worker validates the tab URL against HTTPS ChatGPT conversation or conversation-start routes. The isolated origin probe returns the top-frame document identity. The worker records that identity for the clicked tab before injecting into the exact document. The content script independently checks the URL and top-frame status. Full navigation requires another click. The manifest declares only the three permissions above. [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)

## Data access and flow

1. **Rendered user messages to memory.** The main index reads recognized user-role text containers and stable IDs. Assistant, system, and tool messages are outside the automatic index. Composer drafts, edit controls, and recognized attachment containers are excluded.
2. **Explicit anchor selection.** Anchor Mode starts from the sidebar after a trusted user action. Selection uses eligible rendered elements in the current conversation. The adapter only reads anchor content when capturing a selected target or resolving a saved target. Matching content is inspected within the identified response or turn. A component may use a bounded accessible label, caption, or neighboring heading in the same response. The adapter stays in the top document's light DOM.
3. **Explicit save to local storage.** A favorite or collection action saves a validated user message reference and a short preview. Confirming an anchor saves a user-supplied name and description and a versioned locator. The worker checks new records against the sender's current conversation and serializes writes. It constructs stored records from validated fields.
4. **Saved jump.** For another conversation, the worker verifies the saved canonical HTTPS ChatGPT URL and navigates the clicked tab. It holds the saved key and route in session storage for up to ten minutes so the next toolbar activation can continue the jump. Anchor resolution runs against the corresponding message or turn, checks a fixed semantic type and fingerprint, and accepts only a unique match.
5. **Session cache.** The active content script serializes discovered user prompts with stable keys, ordering, approximate scroll hints, and coverage. The background worker binds each record to Chrome's sender tab ID and the canonical route, then applies its schema version and timestamps. On restore, each prompt starts without a DOM reference and is reconciled with the active conversation. Ordinary indexing remains limited to rendered user messages.
6. **Close and delete.** Closing or switching conversations ends Anchor Mode, aborts selection listeners, and hides its outline. Closing also disconnects conversation observers, cancels navigation and highlights, and lets an already captured cache update finish. **Clear conversation cache** removes this tab's record for the current conversation. Confirming **Delete all saved data** removes local records, all session caches, and pending jump requests. Deleting an anchor removes its collection memberships. ChatGPT's original content stays intact.

Authentication and account data, cookies, site storage, private endpoints, uploaded file contents, and other tabs' contents are outside the extension's access path. The message adapter uses DOM selectors against the active conversation only.

## Data retained

| Store | Contents |
| --- | --- |
| Chrome local | Saved prompts keep their existing IDs, previews, flags and timestamps. Anchors store a canonical conversation URL and ID, response or turn IDs, versioned semantic locator, short fingerprints, optional text offsets, user-supplied name and description, and creation time. Collections and display preferences share the same local record. |
| Chrome session | Top-frame document grants, short-lived saved-jump keys, and schema 1 conversation caches. Each cache contains stable user prompt text, IDs and keys, ordering and position hints, coverage, timestamps, and worker-assigned tab and writer metadata. Chrome clears session storage on browser restart and when the extension is reloaded, disabled, or updated. |
| Content memory | The current conversation’s discovered prompt texts, stable IDs, ordering and position estimates, and mounted element references. Search and view state, range captures, and fingerprint input also stay transient. Switching conversations or closing Navigator clears them. |

Chrome extension local storage is unencrypted by default. Other people with access to the profile or its backups may be able to read it. Fingerprints are noncryptographic and serve as locator checks. Saved anchor records contain fingerprints and metadata. The hashing input and response text stay in memory during the operation. [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

Cache records expire 24 hours after their last meaningful update. Cache access and tab closure prune expired or malformed records. Tab closure removes that tab's entries. The extension limits the store to 128 conversation records, 2 MiB per record, and 6 MiB total, measured as UTF-8 JSON with keys. A record is also limited to 8,000 prompts and 128 Ki UTF-16 code units per prompt. Oversized snapshots or Chrome quota failures preserve the previous accepted cache and report a status. Session caching can retain complete user-prompt text for the session. Assistant response text, attachments, raw markup, DOM references, and range objects are outside the cache schema. Both Chrome stores are restricted to **TRUSTED_CONTEXTS**. [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

Schema 2 keeps the original **navigator.v1** storage key. The parser normalizes V1 records to schema 2 in memory and keeps existing prompt records, memberships, and preferences. The first successful write saves the updated record as one serialized operation. Reading and validating an already migrated record is idempotent.

## Network and messaging boundaries

The packaged runtime has no network client or remote runtime assets. It uses bundled CSS, system fonts, bundled icons, and Chrome APIs. The extension-page CSP limits scripts and images to bundled assets, denies connections, and blocks plugins, base changes, forms, and framing. Explicit navigation can load a ChatGPT conversation. During an explicit scan or remount, normal scrolling can cause ChatGPT to load content through its own site. The extension uses DOM and scrolling APIs for these operations.

The worker accepts internal messages only when the extension identity, top frame, active document lifecycle, ChatGPT origin and route, and session grant match. Mutation payloads are normalized, typed, and checked for expected lengths and IDs. Cache requests additionally require an exact canonical route match. A new read issues a writer lease for that tab and conversation. The worker serializes cache operations, checks increasing write sequences, and invalidates leases on clearing or reset. Late replies cannot hydrate a different route. The manifest exposes neither external messaging nor web-accessible resources. The host page has no page-to-extension message bridge. Saved content, search marks, and names are built from text nodes and fixed DOM elements. The closed Shadow DOM limits access to sidebar internals. Privileged UI controls act on trusted browser events.

Navigator's editors use the initial blank document of an iframe with no URL or packaged resource. The closed outer shadow root contains the frame and outlines. A second closed shadow root contains the controls. The sandbox allows same-origin DOM construction from the already activated isolated world and native form events. Scripts in the frame are disabled. Navigator cancels form submission and validates operations through its existing worker. Ordinary host window and document keyboard handlers are outside the frame's event path. This separation addresses event dispatch. ChatGPT still controls the containing page and can alter its layout.

A disposable Chrome 158 profile recorded no matching security warning and contained no scripts in Navigator's frame at clean activation. In a separate synthetic frame with the same sandbox flags, attempting to append a test script reproduced the about:blank warning and the script marker stayed unset. That identifies the cause of the controlled warning. The source of the live warning remains unconfirmed. The sandbox and extension CSP are unchanged.

The raw DOM snapshots are git-ignored and outside the build inputs. The modern user index uses accepted-prompt and turn markers. Scan and remount are bounded and user-triggered. Assistant text is outside ordinary indexing. The modern anchor path processes assistant content only for explicit selection and target verification. The separate local diagnostic script reports counts, focus categories, and flag presence. It has no network operations and does not report message content or raw IDs.

## Smart Jump boundaries

The quick search starts with a user-selected target. Its temporary observer samples rendered prompts and retries the requested locator during a bounded wait. Reading position, measured geometry, chronological order, and cached hints guide scrolling. Final navigation requires a verified prompt identity or the existing exact anchor resolver. Duplicate mounted IDs and ambiguous anchors produce an unavailable status. Only a separate user action starts a search from the beginning after a quick miss.

Each search shares the existing operation controller and document/route checks. Cancellation, sidebar closure, or a replacement navigation disconnects the target wait and clears its timers. Performance counters exist only in the synthetic Chrome test driver. The production scripts use existing storage formats, permissions, and the isolated editor sandbox.

## Audit results

- Reviewed application source, packaged scripts, manifest, and production assets. Runtime has zero dependencies. The pinned development dependency is the TypeScript compiler, which is outside the production package.
- Verified that the manifest requests only **activeTab**, **scripting**, and **storage**, and has no static content script or persistent host grant. Verified that the unpacked extension stays uninitialized before activation and on an unrelated synthetic HTTPS origin.
- Checked source and built scripts for network calls, dynamic code execution, unsafe HTML insertion, site storage and cookie access, and remote resource references. The artifact tests assert the expected manifest, bundled resources, and disallowed API patterns.
- Verified that session cache records are scoped to a tab and conversation, expire on access after the lifetime, and are removed on tab closure and confirmed reset. Invalid, stale, and oversized payloads are rejected. Quota errors preserve previous records. Only stable prompt data enters the cache. Saved local items survive a conversation-only cache clear.
- Verified safe text rendering with synthetic script and image payloads in anchor metadata, URL rejection, malformed locator rejection, sender checks, and confirmed data reset.
- Verified that saved anchor records contain no raw synthetic response text, code, figure labels, frame content, or HTML snapshots. The fixture confirms assistant text stays outside the ordinary index. Chrome's test interception saw only expected fixture traffic and favicon attempts.
- Verified V1 record migration in Chrome, nested scope rejection, selection cleanup, bounded retries, duplicate rejection, precise scrolling and range highlighting, cross-conversation reactivation, and persistence across Chrome restart.
- The 1.1.1 keyboard regression reproduces focus theft in a top-document closed shadow root under a synthetic window capture listener. The updated editors use a separate event path. Live ChatGPT's actual keyboard listener ordering was not captured.
- The left dock reserves conversation space using one reversible main-element padding adjustment. Collapse and close restore its previous value when it still belongs to Navigator. No site storage or native navigation state is changed.

## Known limitations and remaining risks

- The adapter targets rendered ChatGPT DOM conventions. ChatGPT can change selectors, split content into new containers, or keep older messages outside the rendered DOM. A changed or virtualized layout can produce a partial index. Public DOM references informed the selectors and the automated suite verifies them on synthetic fixtures. [Public ChatGPT DOM reference](https://github.com/sevenevesai/capsula/blob/main/docs/chatgpt-dom-structure.md)
- An unexpected page exit before a debounced write can lose recent discoveries. Older Chrome versions can enforce a lower session storage quota. A cached prompt can outlive a branch change or a host edit until the extension observes the replacement. Cached positions are hypotheses and never authorize a jump without identifier checks.
- Cross-conversation jumps require toolbar reactivation. Edited, moved to a different response, missing, or ambiguous targets can fail resolution. The resolver can accommodate changes to viewport dimensions, sibling order, and wrapper styling when the identifying content and response stay recognizable.
- Embedded documents and shadow internals are inaccessible. Select an identifiable host in the rendered light DOM. Opaque components can use their caption, title, or section heading to identify the container. Their internal contents cannot be verified.
- A selected text range needs verifiable offsets in one eligible text block. Changes to the text or its semantic divisions can make a range unavailable. Very large text blocks above the fingerprinting limit may also be unavailable.
- A web page controls its own layout and conversation markup. Shadow DOM is a UI isolation measure. Chrome, the installed extension package, and the integrity of the ChatGPT page remain part of the trust boundary.
- The runtime uses permissions and validation as independent controls. This is a source and build review with automated tests.

## Tests performed and outstanding verification

The 1.1.1 baseline passed strict TypeScript, the production build, 15 unit and artifact tests, and 19 browser scenarios. Phase 1 passed 15 unit and artifact tests and 23 Chrome browser scenarios. The Phases 2 and 3 build passed strict TypeScript, the production build, 15 unit and artifact tests, and 29 Chrome browser scenarios. The modern fixtures are sanitized synthetic markup. The recycling fixture verifies that scanning alone creates no local storage record, and that exact saved targets can be found after restart. All browser checks use disposable profiles. The keyboard regression ran under a synthetic page policy with both script and frame sources disabled. The restricted Windows runner required Chrome's **--no-sandbox** flag for tests. The production extension needs no browser flags.

Version 1.1.4 passed strict TypeScript, 21 unit and artifact tests, and all 37 unpacked Chrome test entries. The recycling fixture checked duplicate identity rejection, cancellation, replacement requests, and explicit deep-search initiation. Browser performance instrumentation ran only in the disposable test profile.

Version 1.1.3 passed strict TypeScript, the production build, 21 unit and artifact tests, and 36 browser test entries (31 scenarios and five suite groups) on Chrome 158. Cache expiry, quota rejection, and stale writer handling were verified with a controlled storage adapter. Close and reopen, page refresh, exact cached jumps, tab and route isolation, both clearing actions, sandbox diagnostics, and previous editor and anchor behavior were exercised in the unpacked browser extension.

The user verified all three 1.1.2 phases on authenticated ChatGPT. The user also accepted 1.1.3 on authenticated ChatGPT. Authenticated 1.1.4 performance measurements, older Chrome versions, screen-reader behavior, and independent security testing remain outside this run. Builds used the installed TypeScript 5.9.3 compiler.

