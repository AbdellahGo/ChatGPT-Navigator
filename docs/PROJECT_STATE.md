# Project state for 2.0.2

The user accepted V2.0.1 on live ChatGPT for full question loading, mounted and unmounted navigation, and element-based Smart Anchors. V2.0.1 is the stable baseline. Its source is available at Git commit `c97ec0e` and its release ZIP is retained locally. V2.0.2 uses the existing saved-data key and schema for favorites, anchors, collections and preferences.

## Navigation and history

- The renderer path starts at the active scroller and searches nearby fibers and hook/ref state. It no longer needs React's committed-root pointer. Work is sliced and capped. The validated handle is reused while the route, scroller attachment, ref and mounted controls still match.
- A jump resolves the freshest message identity through the visible transcript, prior verified mapping or renderer entry membership. Text, history order and coordinates alone cannot establish identity.
- One click drives the complete transaction for messages, favorites, collections and anchors. It can correct changing geometry within fixed limits, verifies an unobstructed viewport intersection after layout settles and then highlights the exact original. Escape, the Cancel jump control, a trusted wheel input and route changes cancel pending work.
- Pagination tracks the request generation and cursor chain. Missing or unlinked response pages leave coverage partial. Authoritative snapshots prune detached obsolete rows and prevent a stale session cache from restoring them. Renderer coverage remains independent of the question index.
- V2.0.2 can page older history during a jump after refresh. A validated renderer miss, a current ChatGPT history response indicating an older page, and the restored prompt's order establish eligibility. The pager and one automatic navigation retry use the same cancellable operation. Targets without enough order or renderer evidence remain unavailable.
- Browser coverage uses an unpacked MV3 build, real input and hit-testing against a synthetic virtualized transcript. The Firefox MIT attribution and Chrome behavioral analysis are in the security and navigation research documents.

## V2.0.2 verification

- Type checking, the production build and all 29 unit and packaged-artifact tests passed. The added tests cover a single hydration retry, stopping as soon as the target becomes reachable, cancellation, repeat jumps, and rejection of unrelated failures.
- Chrome failed during Crashpad startup. The targeted Edge Chromium run timed out during offline fixture navigation before reaching the new browser assertions. V2.0.2 live acceptance is pending.

## V2.0.1 development verification

- Type checking, the production build and all 26 unit and packaged-artifact tests passed.
- A real unpacked Edge Chromium 158 run passed the four navigation/pagination scenarios covering accumulated discovery, full synthetic history, unmounted exact landing after geometry changed, and blocked-mount/cancellation handling. The layout-changing jump took 674 ms with two observed viewport movements. The browser test checked the original prompt's exact ID and hit-tested viewport visibility. These measurements are from the synthetic fixture.
- Separate browser runs exercised the legacy activation, message extraction, search, favorites, collections, route-isolation and close/reopen flows. The entire browser suite did not pass. Chrome still fails Crashpad startup here. Edge reaches the browser suite through loopback DevTools, but later reruns have intermittently timed out navigating offline fixtures or connecting after profile restart. The full anchor and cache/restart scenarios remain unverified for this release.
- The installed competitor was compared at the source and lifecycle level. An authenticated, like-for-like benchmark remains unavailable. The README contains installation, storage-preserving upgrade and rollback instructions.
