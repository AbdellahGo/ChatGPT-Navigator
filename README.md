# ChatGPT Navigator 1.1.2 — Phase 1, pending live acceptance

ChatGPT Navigator gives long ChatGPT conversations a searchable index of your messages. Jump back to a prompt, star it for later, or use Smart Anchors to bookmark a specific place in a response. It runs locally in Chrome and activates when you click its toolbar icon.

## Install from the production build

1. Open Chrome and enter **chrome://extensions** in the address bar.
2. Turn on **Developer mode** and select **Load unpacked**.
3. Select this project's **dist** folder, which contains **manifest.json**.
4. Open a conversation on **https://chatgpt.com**. Click **ChatGPT Navigator** in the Extensions menu. Pin it there for quicker access.

The production folder is ready to load. Installation from that folder requires Chrome 106 or newer. Building from source requires Node.js 22 or newer.

**Upgrading** — Keep the installed extension and the same **dist** folder. Use the Phase 1 build of 1.1.2 there, select **Reload** in **chrome://extensions**, refresh ChatGPT, and click the toolbar icon. Favorites, anchors, collections, and display preferences carry over. A 1.0.0 record is converted to schema 2 on the first write. Version 1.1.2 Phase 1 keeps that schema.

## Use the navigator

- **All messages** shows your rendered prompts in conversation order. Select a row to scroll to the original message or use **Show full message** to read it in the sidebar. The star and folder icons save it.
- **Search messages** filters as you type. Results show the matched text and the total indexed count. Search works with accents and Arabic diacritics. Select the clear icon or press **Escape** in the search field to reset it.
- **Favorites** shows saved prompts from this conversation and earlier conversations. **Current conversation only** narrows the view.
- **Collections** groups saved prompts and Smart Anchors. Use an item's folder button to add it to multiple collections. Deleting a collection keeps anchors, starred favorites, and memberships in other collections.
- The toolbar has **Refresh message index** and **Scroll to top of conversation**. Drag Navigator's right edge to resize the left-side panel. You can also focus the edge with **Tab** and use the arrow keys, **Home**, or **End**. The default width is 400 px. Available viewport space can constrain the 300–550 px preference.
- On a wide viewport Navigator docks beside the native navigation rail and reserves space for the conversation and composer. At narrow widths it uses a smaller overlay above the composer. Collapse or close Navigator to release its reserved space.
- Collapse the sidebar to keep its launcher on screen, or close it to stop observation. Click the extension icon again to reopen it. The shield button opens **Local data**, including the confirmed action to delete your saved data.

Chrome stores favorites, anchors, collections, and display preferences in the current profile. Extension local storage is unencrypted by default. Saving a prompt stores a preview of up to 180 UTF-16 code units, its locator, conversation reference, and creation time.

## Smart Anchors

1. In a saved conversation, open **Anchors** and choose **Select anchor**.
2. Hover over the content and click the outlined element. Use **Previous target**, **Next target**, and **Use highlighted target** for keyboard navigation or to select an embedded container. To bookmark a text span, select it within a single supported block and choose **Use selected text**. Press **Escape** or select **Cancel selection** to exit.
3. Give the anchor a name. Add an optional description and choose any collections, then select **Save anchor**.
4. Find it in **Anchors** by name or description and select the row to jump back. Use the row's buttons to edit, organize, or delete it. **Current conversation only** narrows the list.

Supported targets include headings, paragraphs, code blocks, tables, lists, diagrams, charts, image containers, writing blocks, rendered prompts, and recognizable embedded containers. For iframes and Shadow DOM components, select the identifiable outer container. A saved text span highlights and scrolls to the range when its block and offsets can still be verified.

The jump checks the current conversation and the containing message or turn, then verifies a type and local fingerprint within that message. Repeated matches are reported as ambiguous. A removed target, edited content, or a different branch can make an anchor unavailable. For older responses, scroll to load the content, then choose the anchor again or refresh the index. The extension stores anchor names, descriptions, and locator metadata locally.

## Phase 1 acceptance on ChatGPT

1. Reload Navigator in **chrome://extensions**, refresh the affected authenticated conversation, and click the toolbar icon.
2. At the top, middle, and bottom, wait for the prompts to render. Check that the **All messages** tab lists the prompts shown by ChatGPT in their on-page order. Assistant responses and composer drafts should stay outside the list. The mounted count may change as you scroll.
3. Search for text from a visible prompt, then click the result and confirm Navigator jumps to that exact prompt. Try another prompt after scrolling to a different section.
4. Star a rendered prompt, create a test collection, add the prompt to it, and reload the tab. Confirm the favorite and collection membership persist. Open a collection dialog and type while checking that the native composer stays unchanged.
5. Report which steps passed and which failed. If the count is zero or a jump fails, run the local structural diagnostic after the prompts have rendered. Share only the returned object and the step that failed.

The 9, 2, and 3 counts are reference observations and fixture expectations. They can vary on the live page with render timing and viewport. This build shows currently mounted prompts. Conversation-wide accumulation, remounting an unmounted prompt, and modern Smart Anchors remain gated behind the next acceptance steps.

## Conversation loading

The index covers supported user messages that ChatGPT has rendered. Scroll through a long conversation to load older messages, then use **Refresh message index** if needed. Numbering reflects the messages currently discovered on the selected branch. A prompt with an ambiguous text-only locator can still be opened from the current index. Saving becomes available when the navigator can identify it reliably.

If ChatGPT only exposes its opening skeleton, Navigator displays a loading notice. Wait for the messages to appear. If the count is still zero, follow the structural diagnostic below.

Opening a saved message or an anchor from another conversation navigates the current tab to the saved ChatGPT URL. **Click the extension icon again after the page loads** to finish the jump. A refresh also requires a click to activate the new document. Anchor resolution retries for up to about five seconds for delayed content.

## Live acceptance and structural diagnosis

1. Reload Navigator in **chrome://extensions**, refresh a long authenticated ChatGPT conversation, and activate it again. Wait until the conversation is visible. Check that the prompts are in order, and test search and a jump to an older one.
2. With the native composer empty, create and rename a temporary collection. Type in both search fields and in a new anchor's name and description. Test English, French and Arabic text, arrows, Backspace, selection, paste, Tab, Enter, and Escape. The composer should stay unchanged.
3. Use **Select anchor** on a heading, paragraph, code block, table, or diagram. Verify the outline identifies the exact element before saving. Open the saved anchor, then test a jump from another conversation and reactivate on the destination page. For an embedded frame, choose an identifiable outer container with **Next target**.
4. Open and close ChatGPT's native navigation, resize Navigator, narrow the browser, and collapse or close Navigator. Check that the composer stays available and Navigator releases its reserved space when collapsed or closed.

If the symptoms remain, open the affected tab's **DevTools → Sources → Snippets** after the messages are visible. Create a snippet from the local **scripts/dom-diagnostic.js** file, run it, and copy only its returned object. For a focus check, start it after focusing the affected field if the console preserves page focus. The report consists of structural counts, marker and visibility flags, identifier presence, and a focus category. It excludes message content, raw IDs, URLs, credentials, and page HTML. The raw snapshot should stay local.

## Develop and verify

- **npm ci** installs the pinned TypeScript compiler. TypeScript is the sole development dependency.
- **npm run dev** watches source and assets and rebuilds **dist**. After a rebuild, reload the extension in **chrome://extensions**, refresh the ChatGPT tab, and activate it again.
- **npm run build** creates the unpacked production extension.
- **npm run test** builds the project and runs the automated unit and production artifact tests.
- **npm run typecheck** checks strict TypeScript.
- **npm run test:browser** loads **dist** in a fresh headless Chrome profile, exercises Chrome's extension toolbar action, and serves packaged synthetic fixtures via DevTools interception. It needs a recent Chrome with the DevTools Extensions domain. Set **NAVIGATOR_TEST_CHROME** if Chrome is installed at a nonstandard path. On Windows the test driver uses Python 3 for the local DevTools pipe. If the Chrome executable needs it in a restricted test runner, **NAVIGATOR_TEST_NO_SANDBOX=1** disables Chrome's process sandbox for the isolated, offline test only.

The extension uses vanilla TypeScript, CSS, and a closed Shadow DOM. The build compiles two local scripts for Manifest V3. See [CHANGELOG.md](CHANGELOG.md), [SECURITY.md](docs/SECURITY.md), and [PROJECT_STATE.md](docs/PROJECT_STATE.md).

