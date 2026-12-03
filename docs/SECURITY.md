# Security and privacy review for 1.1.2

## Activation and permissions

| Permission | Use |
| --- | --- |
| activeTab | Makes the clicked tab available temporarily after the user invokes the toolbar action. |
| scripting | Runs an origin probe and injects the packaged sidebar script into the explicitly activated top-frame document in Chrome's isolated world. |
| storage | Stores user-saved data in the current profile. It also permits transient activation grants and saved-jump requests in extension session storage. |

The worker validates the tab URL against HTTPS ChatGPT conversation or conversation-start routes. The isolated origin probe returns the top-frame document identity. The worker records that identity for the clicked tab before injecting into the exact document. The content script independently checks the URL and top-frame status. Full navigation requires another click. The manifest declares only the three permissions above. [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)

## Data access and flow

1. **Rendered user messages to memory.** The main index reads recognized user-role text containers and stable IDs. Assistant, system, and tool messages are outside the automatic index. Composer drafts, edit controls, and recognized attachment containers are excluded.
2. **Explicit anchor selection.** Anchor Mode starts from the sidebar after a trusted user action. Selection uses eligible rendered elements in the current conversation. The adapter only reads anchor content when capturing a selected target or resolving a saved target. Matching content is inspected within the identified response or turn. A component may use a bounded accessible label, caption, or neighboring heading in the same response. The adapter stays in the top document's light DOM.
3. **Explicit save to local storage.** A favorite or collection action saves a validated user message reference and a short preview. Confirming an anchor saves a user-supplied name and description and a versioned locator. The worker checks new records against the sender's current conversation and serializes writes. It constructs stored records from validated fields.
4. **Saved jump.** For another conversation, the worker verifies the saved canonical HTTPS ChatGPT URL and navigates the clicked tab. It holds the saved key and route in session storage for up to ten minutes so the next toolbar activation can continue the jump. Anchor resolution runs against the corresponding message or turn, checks a fixed semantic type and fingerprint, and accepts only a unique match.
5. **Close and delete.** Closing or switching conversations ends Anchor Mode, aborts selection listeners, and hides its outline. Closing also disconnects conversation observers and cancels pending retries and highlights. Confirming **Delete all saved data** removes local records and clears pending jump requests. Deleting an anchor removes its collection memberships. ChatGPT's original content stays intact.

Authentication and account data, cookies, site storage, private endpoints, uploaded file contents, and other tabs' contents are outside the extension's access path. The message adapter uses DOM selectors against the active conversation only.

## Data retained

| Store | Contents |
| --- | --- |
| Chrome local | Saved prompts keep their existing IDs, previews, flags and timestamps. Anchors store a canonical conversation URL and ID, response or turn IDs, versioned semantic locator, short fingerprints, optional text offsets, user-supplied name and description, and creation time. Collections and display preferences share the same local record. |
| Chrome session | Top-frame document grants and short-lived saved-jump keys with their destination and expiry. Chrome clears the session store when the browser restarts. |
| Content memory | The current conversation’s discovered prompt texts, stable IDs, ordering and position estimates, and mounted element references. Search and view state, range captures, and fingerprint input also stay transient. Switching conversations or closing Navigator clears them. |

Chrome extension local storage is unencrypted by default. Other people with access to the profile or its backups may be able to read it. Fingerprints are noncryptographic and serve as locator checks. Saved anchor records contain fingerprints and metadata. The hashing input and response text stay in memory during the operation. [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

Schema 2 keeps the original **navigator.v1** storage key. The parser normalizes V1 records to schema 2 in memory and keeps existing prompt records, memberships, and preferences. The first successful write saves the updated record as one serialized operation. Reading and validating an already migrated record is idempotent.

## Network and messaging boundaries

The packaged runtime has no network client or remote runtime assets. It uses bundled CSS, system fonts, bundled icons, and Chrome APIs. The extension-page CSP limits scripts and images to bundled assets, denies connections, and blocks plugins, base changes, forms, and framing. Explicit navigation can load a ChatGPT conversation. During an explicit scan or remount, normal scrolling can cause ChatGPT to load content through its own site. The extension uses DOM and scrolling APIs for these operations.

The worker accepts internal messages only when the extension identity, top frame, active document lifecycle, ChatGPT origin and route, and session grant match. Mutation payloads are normalized, typed, and checked for expected lengths and IDs. The manifest exposes neither external messaging nor web-accessible resources. The host page has no page-to-extension message bridge. Saved content, search marks, and names are built from text nodes and fixed DOM elements. The closed Shadow DOM limits access to sidebar internals. Privileged UI controls act on trusted browser events.

Navigator's editors use the initial blank document of an iframe with no URL or packaged resource. The closed outer shadow root contains the frame and outlines. A second closed shadow root contains the controls. The sandbox allows same-origin DOM construction from the already activated isolated world and native form events. Scripts in the frame are disabled. Navigator cancels form submission and validates operations through its existing worker. Ordinary host window and document keyboard handlers are outside the frame's event path. This separation addresses event dispatch. ChatGPT still controls the containing page and can alter its layout.

The raw DOM snapshots are git-ignored and outside the build inputs. The modern user index uses accepted-prompt and turn markers. Scan and remount are bounded and user-triggered. Assistant text is outside ordinary indexing. The modern anchor path processes assistant content only for explicit selection and target verification. The separate local diagnostic script reports counts, focus categories, and flag presence. It has no network operations and does not report message content or raw IDs.

## Audit results

- Reviewed application source, packaged scripts, manifest, and production assets. Runtime has zero dependencies. The pinned development dependency is the TypeScript compiler, which is outside the production package.
- Verified that the manifest requests only **activeTab**, **scripting**, and **storage**, and has no static content script or persistent host grant. Verified that the unpacked extension stays uninitialized before activation and on an unrelated synthetic HTTPS origin.
- Checked source and built scripts for network calls, dynamic code execution, unsafe HTML insertion, site storage and cookie access, and remote resource references. The artifact tests assert the expected manifest, bundled resources, and disallowed API patterns.
- Verified safe text rendering with synthetic script and image payloads in anchor metadata, URL rejection, malformed locator rejection, sender checks, and confirmed data reset.
- Verified that saved anchor records contain no raw synthetic response text, code, figure labels, frame content, or HTML snapshots. The fixture confirms assistant text stays outside the ordinary index. Chrome's test interception saw only expected fixture traffic and favicon attempts.
- Verified V1 record migration in Chrome, nested scope rejection, selection cleanup, bounded retries, duplicate rejection, precise scrolling and range highlighting, cross-conversation reactivation, and persistence across Chrome restart.
- The 1.1.1 keyboard regression reproduces focus theft in a top-document closed shadow root under a synthetic window capture listener. The updated editors use a separate event path. Live ChatGPT's actual keyboard listener ordering was not captured.
- The left dock reserves conversation space using one reversible main-element padding adjustment. Collapse and close restore its previous value when it still belongs to Navigator. No site storage or native navigation state is changed.

## Known limitations and remaining risks

- The adapter targets rendered ChatGPT DOM conventions. ChatGPT can change selectors, split content into new containers, or keep older messages outside the rendered DOM. A changed or virtualized layout can produce a partial index. Public DOM references informed the selectors and the automated suite verifies them on synthetic fixtures. [Public ChatGPT DOM reference](https://github.com/sevenevesai/capsula/blob/main/docs/chatgpt-dom-structure.md)
- Cross-conversation jumps require toolbar reactivation. Edited, moved to a different response, missing, or ambiguous targets can fail resolution. The resolver can accommodate changes to viewport dimensions, sibling order, and wrapper styling when the identifying content and response stay recognizable.
- Embedded documents and shadow internals are inaccessible. Select an identifiable host in the rendered light DOM. Opaque components can use their caption, title, or section heading to identify the container. Their internal contents cannot be verified.
- A selected text range needs verifiable offsets in one eligible text block. Changes to the text or its semantic divisions can make a range unavailable. Very large text blocks above the fingerprinting limit may also be unavailable.
- A web page controls its own layout and conversation markup. Shadow DOM is a UI isolation measure. Chrome, the installed extension package, and the integrity of the ChatGPT page remain part of the trust boundary.
- The runtime uses permissions and validation as independent controls. This is a source and build review with automated tests.

## Tests performed and outstanding verification

The 1.1.1 baseline passed strict TypeScript, the production build, 15 unit and artifact tests, and 19 browser scenarios. Phase 1 passed 15 unit and artifact tests and 23 Chrome browser scenarios. The Phases 2 and 3 build passed strict TypeScript, the production build, 15 unit and artifact tests, and 29 Chrome browser scenarios. The modern fixtures are sanitized synthetic markup. The recycling fixture verifies that scanning alone creates no local storage record, and that exact saved targets can be found after restart. All browser checks use disposable profiles. The keyboard regression ran under a synthetic page policy with both script and frame sources disabled. The restricted Windows runner required Chrome's **--no-sandbox** flag for tests. The production extension needs no browser flags.

The user verified Phase 1 on authenticated ChatGPT. Live acceptance of the two new phases, older Chrome versions, screen-reader behavior, and independent security testing remain outside this run. Builds used the installed TypeScript 5.9.3 compiler.

