# Changelog

## 2.0.2

- Load older ChatGPT history on demand when a jump targets a known older cached turn. Retry the original jump once after hydration.
- Stop paging when the renderer can reach the target. Cancel paging and the pending retry from the jump controls.

## 2.0.1

- Consolidate the V2 extension into the repository root.
- Discover and revalidate the renderer from the active scroller and nearby hook refs. Resolve native turn keys through explicit identity evidence.
- Verify exact viewport visibility and support cancellation and bounded correction during layout changes.
- Reconcile authoritative branch snapshots and track cursor-connected pagination separately from renderer availability.
- Passed user-reported live ChatGPT acceptance for full question loading, mounted and unmounted navigation, and element-based Smart Anchors.

## 2.0.0 candidate

- Current-conversation history paging and a ChatGPT-owned turn geometry jump.
- Reuses the accepted V1.1.3 sidebar and storage formats.
- Adds bundled attribution for the MIT-licensed Firefox history adaptation.
- Unpacked browser and live acceptance pending.

## 1.1.3

- Retain discovered prompts and scan coverage in a session cache scoped to the tab and conversation. Toolbar reactivation restores it after closing Navigator or refreshing ChatGPT.
- Add a cache status and a confirmed conversation-only clear action. Confirmed full reset also removes all session caches. Expiration, tab-close cleanup, size limits, and write ordering preserve useful discoveries.
- Investigate the sandbox warning in Chrome. Clean activation emitted no warning. A synthetic host script attempt with the same sandbox policy reproduced the warning and was blocked. The live warning's source remains unconfirmed. The iframe sandbox and editor isolation are unchanged.
- Keep existing permissions, local data schema, and saved items.

## 1.1.2 — accepted on authenticated ChatGPT

- Modern virtualized conversations retain previously discovered prompts in memory. Search, favorites, and collections work for unmounted prompts.
- Added a user-triggered, cancellable full-conversation scan with overlapping viewport steps, progress, and reading-position restoration.
- Added bounded remount navigation for exact saved prompts and anchors. Modern Smart Anchors resolve verified response IDs, recognize DIL components, and preserve explicit text ranges across editor focus.
- Kept the Phase 1 modern DOM support, legacy workflows, existing permissions, local storage format, isolated editors, and left-side layout.
- Added offline browser coverage through a synthetic timeline that mounts, removes, and recycles real DOM nodes.
- The user verified scanning, accumulated indexing, remount navigation, favorites, collections, anchor saving and exact jumps, keyboard isolation, and left placement on authenticated ChatGPT.

### Phase 1 — accepted on authenticated ChatGPT

- Added user-prompt detection for the modern ChatGPT transcript. ChatGPT's accepted prompt IDs and enclosing turn keys are validated before use with existing bookmark formats.
- Added observer coverage for modern prompt mounts, marker changes, and unmounts. Direct jumps revalidate the mounted target to handle recycled DOM nodes.
- Added three sanitized snapshots and Chrome coverage for the 9, 2, and 3 mounted windows, ordering, search, direct jumps, favorites, and collections.
- Kept legacy Smart Anchors, isolated editors, the left layout, storage schema, and extension permissions. The Phase 1 live test confirmed modern prompt extraction, favorites, collection creation, and left placement.

## 1.1.1

- Fixed message extraction for boxless wrappers, self-matching text containers, nested author markers, and unrelated editors elsewhere in a turn.
- Recognized ChatGPT's captured timeline, native rail, composer, and opening skeleton. Added a local structural diagnostic for authenticated pages that still return an empty index.
- Separated Navigator keyboard events from document and window handlers in ChatGPT using a local sandboxed blank frame with a closed UI shadow root.
- Fixed anchor selection in nested response wrappers and added feedback for missing roots, stable IDs, rendered targets, ambiguous matches, embedded containers, and text ranges.
- Moved the panel and launcher to the left, placed resize on the right edge, and reserved reversible layout space on wide viewports.
- Kept Manifest V3 permissions and storage schema unchanged.

## 1.1.0

- Added Smart Anchors for precise targets in rendered ChatGPT conversations, with pointer and keyboard selection, text ranges, local names and descriptions, and target-specific jumps.
- Added an Anchors tab with search, current-conversation filtering, and controls for editing, deleting, and organizing anchors.
- Extended collections to hold both user messages and anchors. Existing saved data is loaded through an idempotent migration and written under the existing storage key on the next successful change.
- Extended the saved-jump handoff to anchors, including toolbar reactivation, bounded retries for delayed content, and an unavailable state for missing or ambiguous targets.
- Added synthetic migration, security, and end-to-end Chrome coverage. Manifest V3 permissions stay at **activeTab**, **scripting**, and **storage**.

## 1.0.0

- Added the local user-message index, search, preview expansion, direct jumps, favorites, collections, and the resizable sidebar.

