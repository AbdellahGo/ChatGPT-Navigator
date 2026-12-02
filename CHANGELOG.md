# Changelog

## 1.1.0

- Added Smart Anchors for precise targets in rendered ChatGPT conversations, with pointer and keyboard selection, text ranges, local names and descriptions, and target-specific jumps.
- Added an Anchors tab with search, current-conversation filtering, and controls for editing, deleting, and organizing anchors.
- Extended collections to hold both user messages and anchors. Existing saved data is loaded through an idempotent migration and written under the existing storage key on the next successful change.
- Extended the saved-jump handoff to anchors, including toolbar reactivation, bounded retries for delayed content, and an unavailable state for missing or ambiguous targets.
- Added synthetic migration, security, and end-to-end Chrome coverage. Manifest V3 permissions stay at **activeTab**, **scripting**, and **storage**.

## 1.0.0

- Added the local user-message index, search, preview expansion, direct jumps, favorites, collections, and the resizable sidebar.

