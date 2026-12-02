# Changelog

## 1.1.2 — Phase 1, pending live acceptance

- Added user-prompt detection for the modern ChatGPT transcript. ChatGPT's accepted prompt IDs and enclosing turn keys are validated before use with existing bookmark formats.
- Added observer coverage for modern prompt mounts, marker changes, and unmounts. Direct jumps revalidate the mounted target to handle recycled DOM nodes.
- Added three sanitized snapshots and Chrome coverage for the 9, 2, and 3 mounted windows, ordering, search, direct jumps, favorites, and collections.
- Kept legacy Smart Anchors, isolated editors, the left layout, storage schema, and extension permissions. Phase 2 and Phase 3 remain pending live acceptance.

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

