# ChatGPT Navigator 1.1.4

ChatGPT Navigator gives long ChatGPT conversations a searchable index of your messages. Jump back to a prompt, star it for later, or use Smart Anchors to bookmark a specific place in a response. It runs locally in Chrome and activates when you click its toolbar icon.

## Install from the production build

1. Open Chrome and enter **chrome://extensions** in the address bar.
2. Turn on **Developer mode** and select **Load unpacked**.
3. Select this project's **dist** folder, which contains **manifest.json**.
4. Open a conversation on **https://chatgpt.com**. Click **ChatGPT Navigator** in the Extensions menu. Pin it there for quicker access.

The production folder is ready to load. Installation from that folder requires Chrome 106 or newer. Building from source requires Node.js 22 or newer.

**Upgrading** — Keep the installed extension and the same **dist** folder. Use the current 1.1.4 build there, select **Reload** in **chrome://extensions**, refresh ChatGPT, and click the toolbar icon. Favorites, anchors, collections, and display preferences carry over. A 1.0.0 record is converted to schema 2 on the first write. Version 1.1.4 keeps that schema.

## Use the navigator

- **All messages** shows prompts discovered in this conversation. The modern timeline retains earlier discoveries as you scroll, including prompts that are no longer mounted. Select a row to scroll to the original message or use **Show full message** to read it in the sidebar. The star and folder icons save it.
- **Search messages** filters as you type. Results show the matched text and the total indexed count. Search works with accents and Arabic diacritics. Select the clear icon or press **Escape** in the search field to reset it.
- **Favorites** shows saved prompts from this conversation and earlier conversations. **Current conversation only** narrows the view.
- **Collections** groups saved prompts and Smart Anchors. Use an item's folder button to add it to multiple collections. Deleting a collection keeps anchors, starred favorites, and memberships in other collections.
- The toolbar has **Refresh message index** and **Scroll to top of conversation**. Drag Navigator's right edge to resize the left-side panel. You can also focus the edge with **Tab** and use the arrow keys, **Home**, or **End**. The default width is 400 px. Available viewport space can constrain the 300–550 px preference.
- On a wide viewport Navigator docks beside the native navigation rail and reserves space for the conversation and composer. At narrow widths it uses a smaller overlay above the composer. Collapse or close Navigator to release its reserved space.
- Collapse the sidebar to keep its launcher on screen, or close it to stop observation. Click the extension icon again to reopen it. The shield button opens **Local data**, including confirmed actions to clear the conversation cache or delete all saved data.

Chrome stores favorites, anchors, collections, and display preferences in the current profile. Extension local storage is unencrypted by default. Saving a prompt stores a preview of up to 180 UTF-16 code units, its locator, conversation reference, and creation time.

## Smart Anchors

1. In a saved conversation, open **Anchors** and choose **Select anchor**.
2. Hover over the content and click the outlined element. Use **Previous target**, **Next target**, and **Use highlighted target** for keyboard navigation or to select an embedded container. To bookmark a text span, select it within a single supported block and choose **Use selected text**. Press **Escape** or select **Cancel selection** to exit.
3. Give the anchor a name. Add an optional description and choose any collections, then select **Save anchor**.
4. Find it in **Anchors** by name or description and select the row to jump back. Use the row's buttons to edit, organize, or delete it. **Current conversation only** narrows the list.

Supported targets include headings, paragraphs, code blocks, tables, lists, diagrams, charts, image containers, writing blocks, rendered prompts, and recognizable embedded containers. For iframes and Shadow DOM components, select the identifiable outer container. A saved text span highlights and scrolls to the range when its block and offsets can still be verified.

On the modern layout, Smart Anchors check the response’s selection or DIL identity and its enclosing turn. The jump can remount the turn and then verify the exact component or text range before highlighting it. Ambiguous owners or targets, edited contents, and reassigned turns can make an anchor unavailable. The extension saves anchor names, descriptions, and locator metadata locally.

## Scan and remount

Choose **All messages → Scan full conversation** to start a foreground traversal. Navigator saves your reading position, goes to the start, and scrolls through overlapping windows. It updates the number of discovered prompts and estimates progress from the current scroll range. **Cancel scan** keeps what was discovered and returns to your reading position when possible. Switching conversations or closing Navigator stops the operation.

Scan stops after up to 400 positions or about 105 seconds. A completed traversal report means it reached the end of the available scroll range. The discovered count can omit content that ChatGPT did not render. Stalled loading, uncovered windows, and limits produce a partial-coverage status.

Select an indexed message, favorite, collection item, or Smart Anchor to jump. Mounted targets open immediately. For an unmounted target, Navigator tries its saved position and uses currently visible prompts to narrow the search above or below the viewport. It waits for the exact ID or anchor locator to resolve. A quick search can make up to seven instant probes within about 5.5 seconds.

**Cancel search** returns to the previous reading position when possible. Selecting another target replaces the current jump. If the quick search misses, choose **Search entire conversation** to start a separate search from the beginning. This search stops at the target, at the end, or after its 150-step or 40-second limit. Incomplete rendering, branch changes, and ambiguous identifiers can make a target unavailable.

Opening a saved prompt or anchor from another conversation navigates the current tab to the saved ChatGPT URL. **Click the extension icon again after the page loads** to continue the jump. A refresh also requires a click to activate the new document.

## Session cache

Navigator retains discovered prompt text, stable prompt and turn IDs, ordering, approximate positions, and scan coverage in Chrome's extension session storage. Closing with **X** stops observation and scanning and flushes pending discoveries for the current conversation. Click the toolbar icon again to restore the cache in that tab. After a ChatGPT refresh, click the toolbar icon to restore it for the new document. Each tab and conversation has its own cache.

The status under the toolbar shows the cached count, whether it was restored, the last update, and any partial coverage. Records expire 24 hours after their last meaningful update and are pruned on cache access or tab closure. Chrome clears session storage on browser restart or when the extension is reloaded, disabled, or updated. The cache allows up to 2 MiB per record and 6 MiB total, with at most 128 conversation records and 8,000 stable prompts per record. An oversized or quota-rejected update leaves the prior cache available when one exists. Uncached discoveries remain searchable until Navigator closes.

**Clear conversation cache** removes the session cache for the open conversation in this tab. The currently mounted prompts remain visible. Favorites, anchors, collections, and preferences are stored separately and survive cache removal and browser restarts. **Delete all saved data** clears those items and every Navigator cache. The temporary cache can hold complete user-prompt text. See [SECURITY.md](docs/SECURITY.md) for the data boundary.

## Verify Smart Jump on ChatGPT

1. Reload the unpacked extension, refresh a long ChatGPT conversation, activate Navigator, and run a full scan.
2. Scroll until a nearby prompt shows **Not currently mounted**, then open it. Check the highlighted prompt. Repeat in the other direction and with a saved element anchor.
3. Close and reopen Navigator. Repeat the jump using the restored cache. During a longer jump, click **Cancel search** and check the reading position. If the quick search misses, use **Search entire conversation** to try the wider traversal.

The user accepted 1.1.3 scanning, accumulated indexing, session caching, saved items, element anchors, and precise navigation on authenticated ChatGPT. Selected-text anchors remain unreliable there. The 1.1.4 timing results in the project state are from a synthetic timeline.

## Cache verification and structural diagnosis

The user accepted 1.1.2 scanning, unmounted jumps, Smart Anchors, saved items, and the isolated sidebar on authenticated ChatGPT.

1. Reload Navigator in **chrome://extensions**, refresh a long ChatGPT conversation, and activate it. Run **Scan full conversation** and wait for the cache count to appear. Close with **X**, click the toolbar icon, and confirm the restored count and search results.
2. Refresh the ChatGPT page and click the toolbar icon again. Open a cached prompt that was off-screen and confirm Navigator remounts it and highlights the exact original prompt. Cancel another scan and confirm it returns to your reading position and keeps useful discoveries.
3. Switch conversations in the same tab, then return. Confirm each conversation sees its own cache. Open the same conversation in another tab and check that it builds its own cache.
4. Save a favorite and an anchor. Use **Local data → Clear conversation cache** and confirm that the cache is removed and those entries remain. Scan again, restart Chrome, and reactivate Navigator. Confirm that it starts from mounted prompts and your saved items still open.
5. Type in the search field or a collection editor and confirm the ChatGPT composer stays unchanged. If Chrome reports the sandbox warning again, record the warning and source location. Keep conversation text and identifiers private.

If the symptoms remain, open the affected tab's **DevTools → Sources → Snippets** after the messages are visible. Create a snippet from the local **scripts/dom-diagnostic.js** file, run it, and copy only its returned object. For a focus check, start it after focusing the affected field if the console preserves page focus. The report consists of structural counts, marker and visibility flags, identifier presence, and a focus category. It excludes message content, raw IDs, URLs, credentials, and page HTML. The raw snapshot should stay local.

## Develop and verify

- **npm ci** installs the pinned TypeScript compiler. TypeScript is the sole development dependency.
- **npm run dev** watches source and assets and rebuilds **dist**. After a rebuild, reload the extension in **chrome://extensions**, refresh the ChatGPT tab, and activate it again.
- **npm run build** creates the unpacked production extension.
- **npm run test** builds the project and runs the automated unit and production artifact tests.
- **npm run typecheck** checks strict TypeScript.
- **npm run test:browser** loads **dist** in a fresh headless Chrome profile, exercises Chrome's extension toolbar action, and serves packaged synthetic fixtures via DevTools interception. It needs a recent Chrome with the DevTools Extensions domain. Set **NAVIGATOR_TEST_CHROME** if Chrome is installed at a nonstandard path. On Windows the test driver uses Python 3 for the local DevTools pipe. If the Chrome executable needs it in a restricted test runner, **NAVIGATOR_TEST_NO_SANDBOX=1** disables Chrome's process sandbox for the isolated, offline test only.

The extension uses vanilla TypeScript, CSS, and a closed Shadow DOM. The build compiles two local scripts for Manifest V3. See [CHANGELOG.md](CHANGELOG.md), [SECURITY.md](docs/SECURITY.md), and [PROJECT_STATE.md](docs/PROJECT_STATE.md).

