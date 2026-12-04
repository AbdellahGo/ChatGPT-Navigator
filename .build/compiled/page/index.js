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
    const pages = new history_1.HistoryPages();
    let generation = 0;
    let armedUntil = 0;
    let observation = 0;
    let inflight = 0;
    let reading = 0;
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
        (0, geometry_1.clearGeometry)();
        generation++;
        armedUntil = 0;
        pages.reset();
        observation = 0;
        inflight = 0;
        reading = 0;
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
        const before = (0, history_1.cursor)(request.searchParams.get('before') ?? request.searchParams.get('cursor'));
        let ticket = chat?.id === match[2] ? pages.begin(!older, before) : undefined;
        const pending = nativeFetch.call(this, input, init);
        if (ticket)
            inflight++;
        void pending.then(async (response) => {
            if (synchronize()?.id !== match[2] || (ticket ? generation !== version : generation !== version + 1 || older))
                return;
            if (!ticket) {
                ticket = pages.begin(true);
                inflight++;
            }
            const current = generation;
            const complete = (page) => {
                if (synchronize()?.id === match[2] && current === generation && pages.finish(ticket, page))
                    observation++;
            };
            if ((response.url && new URL(response.url).origin !== location.origin) || reading >= 3) {
                complete();
                inflight--;
                return;
            }
            reading++;
            try {
                complete(await (0, history_1.readPage)(response.clone()));
            }
            catch {
                complete();
            }
            finally {
                if (generation === current) {
                    inflight--;
                    reading--;
                }
            }
        }, () => {
            if (ticket && synchronize()?.id === match[2] && version === generation) {
                inflight--;
                if (pages.finish(ticket))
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
        const nonce = detail.nonce;
        const reply = (result) => document.dispatchEvent(new CustomEvent('cgn:v2:reply', { detail: { nonce, result } }));
        let result;
        if (detail.command === 'history') {
            const history = pages.snapshot();
            const mounted = new Map();
            const transcript = (0, geometry_1.timeline)(chat.id)?.transcript;
            for (const prompt of transcript?.querySelectorAll('[data-accepted-prompt-id]') ?? []) {
                const id = prompt.getAttribute('data-accepted-prompt-id');
                const key = prompt.closest('[data-turn-key]')?.getAttribute('data-turn-key');
                if (!(0, validation_1.isIdentifier)(id) || !(0, validation_1.isIdentifier)(key))
                    continue;
                if (!mounted.has(id))
                    mounted.set(id, new Set());
                mounted.get(id).add(key);
            }
            result = { ...history, actualComplete: history.complete, observation, inflight,
                prompts: history.prompts.map(prompt => {
                    const keys = mounted.get(prompt.id);
                    return keys?.size === 1 ? { ...prompt, turnId: [...keys][0] } : prompt;
                }) };
        }
        else if (detail.command === 'progress') {
            result = { complete: pages.snapshot().complete, observation, inflight };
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
        else if (detail.command === 'geometry' && ((0, validation_1.isIdentifier)(detail.key) || (0, validation_1.isIdentifier)(detail.promptId))) {
            const version = generation;
            const identity = {
                ...((0, validation_1.isIdentifier)(detail.key) ? { turnId: detail.key } : {}),
                ...((0, validation_1.isIdentifier)(detail.promptId) ? { promptId: detail.promptId } : {}),
            };
            void (0, geometry_1.turnGeometry)(chat.id, identity).then(value => {
                reply(synchronize()?.url === chat.url && generation === version ? value : undefined);
            }, () => reply(undefined));
            return;
        }
        reply(result);
    });
}
