# ChatGPT Navigator 2.0.2

Index and search the questions in the active ChatGPT conversation. Jump to the original message, save favorites and element-based Smart Anchors, and organize them in mixed collections. The resizable left sidebar supports light and dark themes, Arabic RTL text and isolated keyboard input.

## Install

1. Open `chrome://extensions` in Chrome 111 or later and enable **Developer mode**.
2. Select **Load unpacked** and choose this checkout's `dist` folder. If keeping the earlier installation, enable only one Navigator during a trial.
3. Refresh the ChatGPT tab after installing or reloading the extension. Click Navigator's toolbar icon. Open **All messages → Load all questions**. A long conversation may page older turns into ChatGPT during this step.

### Keep your saved data during an upgrade

Chrome associates extension data with its extension ID. To upgrade an existing unpacked installation in place, back up its loaded folder, replace its packaged files with the contents of the V2 `dist` folder **at the existing path**, then reload that same entry in `chrome://extensions`. Keep the old entry installed. Confirm its extension ID before and after the reload. Never copy or replace Chrome profile storage files.

V2 reads the same saved-data key and schema for favorites, anchors, collections and preferences. Chrome clears temporary extension session storage when the extension reloads. Load the history again after upgrading. To roll back, extract `ChatGPT-Navigator-2.0.1.zip` to the same loaded folder and reload the existing entry. V2.0.1 passed live ChatGPT acceptance for full question loading, mounted and unmounted navigation, and element-based Smart Anchors. Its source is Git commit `c97ec0e`.

## How loading and jumping work

The local ChatGPT page script observes the active thread's first-party history responses from document start. **Load all questions** asks ChatGPT to page older turns by bringing its loading boundary into view. The isolated sidebar merges the user prompts with the mounted conversation. It reports partial coverage if it cannot establish that ChatGPT returned the start of history. An already-open tab may need a refresh to capture its first page.

For a mounted item, Navigator scrolls to the original immediately. For an unmounted item with a stable key, it asks the live renderer for that turn's geometry, moves to that region and allows a bounded correction if ChatGPT changes the layout. Navigator verifies the exact message or saved anchor is visible before highlighting it and reporting success.

After a ChatGPT refresh, a click on a cached question, favorite or anchor can load older history and retry the jump once. The active renderer must report the turn missing, and the restored index must place the prompt before the oldest observed ChatGPT page. The loader stops once the turn becomes available and has a limit of 12 rounds or 25 seconds. Press Escape or use **Cancel jump** to stop waiting and skip the retry. If the renderer is incompatible or Navigator cannot establish that the item belongs to older history, it reports the unavailable target. Older layouts retain explicit DOM traversal for indexing.

Questions may be cached in Chrome session storage until tab close, expiration, extension reload or browser restart. Saved items and preferences use Chrome local extension storage. See [SECURITY.md](docs/SECURITY.md) for site access, limits and the source audit. The build includes the Firefox upstream attribution in [THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt).

## Live acceptance checklist

Use the same long synthetic ChatGPT thread, viewport and zoom for both extensions. Enable one at a time and refresh between runs. On the competitor, use **Go** to the original ChatGPT message rather than its internal viewer.

1. Load all questions. Compare the count and check first and last question labels.
2. From the last question, wait until the first is unmounted and jump to it. Repeat in reverse. Confirm each exact original bubble and record seconds to visible plus any intermediate scrolls.
3. Repeat after manually scrolling away and waiting for virtualization. Check nearby and distant questions. In a long window, the sidebar marks entries **Not currently mounted**.
4. Close Navigator via **X**, reopen it and confirm the session cache restores the discovered list. Refresh ChatGPT, reactivate Navigator, and click an older cached item with a single click. Check that the exact original appears. Repeat the jump after scrolling away and check that it uses history already loaded by ChatGPT.
5. Check saved favorites, element anchors and mixed collections. In an in-place upgrade, verify previously saved items before adding new ones.
6. In Chrome DevTools Network, while using synthetic content, check that loading adds only normal same-origin ChatGPT history requests and that a jump within already loaded history sends no extension-originated request. Record a failure as well as a success.

## Development

Requires Node.js 22+ and the pinned development compiler.

```sh
npm ci
npm run typecheck
npm test
npm run test:browser
npm run build
```

`npm run dev` watches the source and regenerates `dist`. V2 browser and live acceptance status are tracked in [PROJECT_STATE.md](docs/PROJECT_STATE.md).
