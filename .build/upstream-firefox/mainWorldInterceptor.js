/**
 * Runs in the page's own ("MAIN") JS world — registered dynamically by
 * src/background/index.ts via chrome.scripting.registerContentScripts, not
 * through the bundler's content_scripts pipeline (a static manifest entry
 * with world:"MAIN" fights @crxjs/vite-plugin's loader shim, which calls
 * chrome.runtime.getURL — undefined in the main world).
 *
 * Only the page's own fetch() can see ChatGPT's own network traffic — an
 * isolated-world content script has a separate fetch that never observes it.
 *
 * Purpose: ChatGPT virtualizes its thread — only a small window of turns is
 * ever mounted in the DOM, and older turns mount only when the real thread
 * scroller moves toward them, which makes ChatGPT's own frontend issue
 *   GET /backend-api/conversation/<id>?before=<cursor>&num_turns=<n>&include_has_versions=true
 * This script doesn't trigger that request itself (programmatic scrolling
 * doesn't reliably do that — see hydrateThreadByScrolling in domParser.ts,
 * which drives a real scrollIntoView instead) — it only *observes* these
 * responses as they happen, to report how many messages have loaded so far.
 */
(() => {
  if (window.__cnMainWorldInterceptorInstalled) return;
  window.__cnMainWorldInterceptorInstalled = true;

  const seenMessageIds = new Set();

  function isConversationPageUrl(url) {
    try {
      const u = new URL(url, location.href);
      return (
        /\/backend-api\/conversation\/[^/]+$/.test(u.pathname) &&
        u.searchParams.has('before') &&
        u.searchParams.has('num_turns')
      );
    } catch {
      return false;
    }
  }

  function emit(name, detail) {
    document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(detail) }));
  }

  function handlePage(data) {
    if (Array.isArray(data?.messages)) {
      for (const m of data.messages) {
        if (m && m.id) seenMessageIds.add(m.id);
      }
    }
    emit('cn:prefetch-progress', { loaded: seenMessageIds.size });
    if (data?.page_info && data.page_info.has_previous_page === false) {
      emit('cn:prefetch-done', { loaded: seenMessageIds.size });
    }
  }

  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    const promise = nativeFetch.call(this, input, init);
    if (url && isConversationPageUrl(url)) {
      promise
        .then((res) => res.clone().json())
        .then(handlePage)
        .catch(() => {
          /* not JSON, or request failed — nothing to report */
        });
    }
    return promise;
  };
})();
