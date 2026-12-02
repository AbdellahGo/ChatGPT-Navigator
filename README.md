# ChatGPT Navigator

ChatGPT Navigator gives long ChatGPT conversations a searchable index of your messages. Jump back to a prompt, star it for later, or organize it in a collection. It runs locally in Chrome and activates when you click its toolbar icon.

## Install from the production build

1. Open Chrome and enter **chrome://extensions** in the address bar.
2. Turn on **Developer mode** and select **Load unpacked**.
3. Select this project's **dist** folder, which contains **manifest.json**.
4. Open a conversation on **https://chatgpt.com**. Click **ChatGPT Navigator** in the Extensions menu. Pin it there for quicker access.

The production folder is ready to load. Installation from that folder requires Chrome 106 or newer. Building from source requires Node.js 22 or newer.

## Use the navigator

- **All messages** shows your rendered prompts in conversation order. Select a row to scroll to the original message or use **Show full message** to read it in the sidebar. The star and folder icons save it.
- **Search messages** filters as you type. Results show the matched text and the total indexed count. Search works with accents and Arabic diacritics. Select the clear icon or press **Escape** in the search field to reset it.
- **Favorites** shows saved prompts from this conversation and earlier conversations. **Current conversation only** narrows the view.
- **Collections** lets you create, rename, and delete folders for saved prompts. Use a message's folder button to add it to several collections. Deleting a collection keeps starred favorites and other collection memberships.
- The toolbar has **Refresh message index** and **Scroll to top of conversation**. Drag the sidebar's left edge to resize it. You can also focus that edge with **Tab** and resize with the arrow keys, **Home**, or **End**.
- Collapse the sidebar to keep its launcher on screen, or close it to stop observation. Click the extension icon again to reopen it. The shield button opens **Local data**, including the confirmed action to delete your saved data.

Chrome stores favorites, collections, and display preferences in the current profile. Extension local storage is unencrypted by default. Saving a prompt stores a preview of up to 180 UTF-16 code units, its locator, conversation reference, and creation time.

## Conversation loading

The index covers supported user messages that ChatGPT has rendered. Scroll through a long conversation to load older messages, then use **Refresh message index** if needed. Numbering reflects the messages currently discovered on the selected branch. A prompt with an ambiguous text-only locator can still be opened from the current index. Saving becomes available when the navigator can identify it reliably.

Opening a saved message from another conversation navigates the current tab to the saved ChatGPT URL. **Click the extension icon again after the page loads** to finish the jump. A refresh also requires a click to activate the new document. If the prompt is on another branch, has been removed, or needs to be loaded by scrolling, the panel explains that it is unavailable in the rendered chat.

## Develop and verify

- **npm ci** installs the pinned TypeScript compiler. TypeScript is the sole development dependency.
- **npm run dev** watches source and assets and rebuilds **dist**. After a rebuild, reload the extension in **chrome://extensions**, refresh the ChatGPT tab, and activate it again.
- **npm run build** creates the unpacked production extension.
- **npm run test** builds the project and runs the automated unit and production artifact tests.
- **npm run typecheck** checks strict TypeScript.
- **npm run test:browser** loads **dist** in a fresh headless Chrome profile, exercises Chrome's extension toolbar action, and serves packaged synthetic fixtures via DevTools interception. It needs a recent Chrome with the DevTools Extensions domain. Set **NAVIGATOR_TEST_CHROME** if Chrome is installed at a nonstandard path. On Windows the test driver uses Python 3 for the local DevTools pipe. If the Chrome executable needs it in a restricted test runner, **NAVIGATOR_TEST_NO_SANDBOX=1** disables Chrome's process sandbox for the isolated, offline test only.

The extension uses vanilla TypeScript, CSS, and a closed Shadow DOM. The build compiles two local scripts for Manifest V3. See [SECURITY.md](docs/SECURITY.md) for scope and audit details and [PROJECT_STATE.md](docs/PROJECT_STATE.md) for implementation status.

