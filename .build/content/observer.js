"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.observeConversation = observeConversation;
const dom_adapter_1 = require("./dom-adapter");
function observeConversation(document, scan, route, appearance, signal) {
    if (signal.aborted)
        return;
    const view = document.defaultView;
    let timer;
    let first = 0;
    const schedule = () => {
        const now = performance.now();
        if (timer !== undefined)
            clearTimeout(timer);
        else
            first = now;
        timer = setTimeout(() => {
            timer = undefined;
            scan();
        }, Math.max(0, Math.min(115, 550 - (now - first))));
    };
    const observer = new MutationObserver((changes) => {
        const area = (0, dom_adapter_1.conversationArea)(document);
        if (changes.some((change) => (0, dom_adapter_1.affectsConversation)(change, area)))
            schedule();
        else
            route();
    });
    observer.observe(document.body, {
        subtree: true, childList: true, characterData: true,
        attributes: true, attributeOldValue: true, attributeFilter: dom_adapter_1.OBSERVED_ATTRIBUTES,
    });
    const appearanceObserver = new MutationObserver(appearance);
    for (const element of [document.documentElement, document.body]) {
        appearanceObserver.observe(element, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    }
    view.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', appearance, { signal });
    view.navigation?.addEventListener('currententrychange', route, { signal });
    view.addEventListener('popstate', route, { signal });
    view.addEventListener('pageshow', route, { signal });
    signal.addEventListener('abort', () => {
        observer.disconnect();
        appearanceObserver.disconnect();
        if (timer !== undefined)
            clearTimeout(timer);
    }, { once: true });
}
