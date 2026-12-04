"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Fetch observation adapted from ChatGPT Conversation Navigator for Firefox
// 1.3.0 by Shubham Saini (MIT). See THIRD_PARTY_NOTICES.txt.
const validation_1 = require("../security/validation");
const history_1 = require("./history");
const geometry_1 = require("./geometry");
if (window === window.top && location.origin === 'https://chatgpt.com')
    install();
function install() {
    let url;
    let history = { prompts: [], complete: false };
    let generation = 0;
    let armedUntil = 0;
    let observation = 0;
    let inflight = 0;
    let rejected = false;
    let initialObserved = false;
    const nativeFetch = window.fetch;
    function synchronize() {
        const active = (0, validation_1.conversation)(location.href);
        if (active?.url !== url) {
            url = active?.url;
            clear();
        }
        return active;
    }
    function clear() {
        generation++;
        armedUntil = 0;
        history = { prompts: [], complete: false };
        observation = 0;
        inflight = 0;
        rejected = false;
        initialObserved = false;
    }
    window.addEventListener('popstate', synchronize);
    window.navigation?.addEventListener('currententrychange', synchronize);
    window.fetch = function (input, init) {
        let request;
        try {
            request = new URL(input instanceof Request ? input.url : input, location.href);
        }
        catch {
            return nativeFetch.call(this, input, init);
        }
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        const match = /^\/backend-api\/(conversations|conversation)\/([A-Za-z0-9_-]{1,128})(\/messages)?$/u.exec(request.pathname);
        const chat = synchronize();
        if (typeof method !== 'string' || method.toUpperCase() !== 'GET' ||
            request.origin !== location.origin || request.username || request.password || !match ||
            (!match[3] && match[1] === 'conversations' && request.searchParams.has('before')) ||
            (match[1] === 'conversation' && match[3]))
            return nativeFetch.call(this, input, init);
        const older = Boolean(match[3] || request.searchParams.has('before'));
        if (older && chat?.id === match[2] && armedUntil > Date.now() &&
            request.searchParams.has('num_turns') && Number(request.searchParams.get('num_turns')) < 100) {
            request.searchParams.set('num_turns', '100');
            try {
                input = input instanceof Request ? new Request(request, input) : request;
            }
            catch { /* Leave ChatGPT's original request in place. */ }
        }
        const version = generation;
        const pending = nativeFetch.call(this, input, init);
        void pending.then(async (response) => {
            if (synchronize()?.id !== match[2] || (chat?.id === match[2] && generation !== version) ||
                (response.url && new URL(response.url).origin !== location.origin) || inflight >= 3)
                return;
            const current = generation;
            inflight++;
            try {
                const page = await (0, history_1.readPage)(response.clone());
                if (synchronize()?.id !== match[2] || current !== generation)
                    return;
                if (page) {
                    initialObserved ||= !older || page.replaces;
                    history = (0, history_1.mergePage)(history, page, !older);
                }
                else
                    rejected = true;
                observation++;
            }
            catch {
                if (generation === current) {
                    rejected = true;
                    observation++;
                }
            }
            finally {
                if (generation === current)
                    inflight--;
            }
        }, () => {
            if (synchronize()?.id === match[2] && version === generation) {
                rejected = true;
                observation++;
            }
        }).catch(() => undefined);
        return pending;
    };
    document.addEventListener('cgn:v2:request', event => {
        const detail = event.detail;
        const chat = synchronize();
        if (!chat || !(0, validation_1.record)(detail) || detail.url !== chat.url || !(0, validation_1.isIdentifier)(detail.nonce))
            return;
        let result;
        if (detail.command === 'history') {
            result = { ...history, actualComplete: initialObserved && history.complete && !rejected, observation, inflight };
        }
        else if (detail.command === 'progress') {
            result = { complete: initialObserved && history.complete && !rejected, observation, inflight };
        }
        else if (detail.command === 'arm') {
            armedUntil = Date.now() + 85_000;
            result = true;
        }
        else if (detail.command === 'disarm') {
            armedUntil = 0;
            result = true;
        }
        else if (detail.command === 'clear') {
            clear();
            result = true;
        }
        else if (detail.command === 'geometry' && (0, validation_1.isIdentifier)(detail.key)) {
            try {
                result = (0, geometry_1.turnGeometry)(chat.id, detail.key);
            }
            catch { /* The host has an incompatible renderer. */ }
        }
        document.dispatchEvent(new CustomEvent('cgn:v2:reply', { detail: { nonce: detail.nonce, result } }));
    });
}
