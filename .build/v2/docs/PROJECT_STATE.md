# Project state for 2.0.0 candidate

V1.1.3 at `6cec7069de060317434d1e0eef4d788eb94e4dd8` remains the accepted live baseline. V1.1.2 and V1.1.3 passed the user's authenticated acceptance. V1.1.4 had erratic, unsuccessful unmounted jumps. The earlier live probe confirmed an unmounted target but stopped during discovery before issuing any navigation command.

## Implementation

- Development checkout `development/v2` starts from the exact V1.1.3 baseline. It uses separate Git metadata because the original workspace metadata was write-protected. The accepted recovery branch and ZIP remain in the original workspace.
- The sidebar, secure worker, favorites, mixed collections, Smart Anchors, isolated editor, RTL, themes, left docking and session cache come from V1.1.3. The saved-data key and record formats are compatible.
- Chose integration into the existing extension. Firefox 1.3.0 provides licensed history observation and paging precedent. The native geometry architecture came from static inspection of Chrome 1.4.0 and was independently implemented.
- Explicit **Load all questions** pages to the host's older-history boundary. Mounted navigation uses exact DOM identifiers. Unmounted navigation uses the verified host turn interval and resolves the original node after mounting.
- Older ChatGPT builds can use explicit DOM indexing. Unmounted navigation depends on the active renderer knowing the key. A cached index can survive a refresh while ChatGPT's previously loaded renderer history does not.

## Verification

- `npm run typecheck`, `npm run build` and 25 unit/artifact tests passed. The added tests execute the production page bundle with synthetic response traffic and a synthetic committed React graph. They exercise same-origin pagination, cross-route isolation, blocked ambiguous geometry and a single viewport request.
- Unpacked Chrome integration was attempted. All seven suite groups stopped at Crashpad startup before assertions, with the browser's registration pipe closing. The synthetic browser fixtures include ChatGPT-shaped paging and a sibling hook geometry handle.
- No authenticated browser comparison or live timing was available for this build. The README contains one installation and acceptance sequence. No live speed claim has been made.
