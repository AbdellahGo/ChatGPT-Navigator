"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hostRequest = hostRequest;
exports.hostHistory = hostHistory;
exports.delay = delay;
exports.loadHostHistory = loadHostHistory;
exports.hostPosition = hostPosition;
const validation_1 = require("../security/validation");
const geometry_1 = require("../page/geometry");
function hostRequest(chat, command, key) {
    const nonce = crypto.randomUUID();
    let result;
    const receive = (event) => {
        const value = event.detail;
        if ((0, validation_1.record)(value) && value.nonce === nonce)
            result = value.result;
    };
    document.addEventListener('cgn:v2:reply', receive);
    try {
        document.dispatchEvent(new CustomEvent('cgn:v2:request', { detail: { url: chat.url, nonce, command, key } }));
    }
    finally {
        document.removeEventListener('cgn:v2:reply', receive);
    }
    return result;
}
function hostHistory(chat) {
    const value = hostRequest(chat, 'history');
    if (!(0, validation_1.record)(value) || !Array.isArray(value.prompts) || value.prompts.length > 8000 ||
        typeof value.observation !== 'number' || typeof value.inflight !== 'number')
        return;
    const prompts = [];
    const ids = new Set();
    let size = 0;
    for (const prompt of value.prompts) {
        if (!(0, validation_1.record)(prompt) || !(0, validation_1.isIdentifier)(prompt.id) || typeof prompt.text !== 'string' ||
            prompt.text.length > 100_000 || ids.has(prompt.id))
            return;
        size += prompt.text.length;
        if (size > 1_000_000)
            return;
        ids.add(prompt.id);
        prompts.push({ id: prompt.id, text: prompt.text, ...((0, validation_1.isIdentifier)(prompt.turnId) ? { turnId: prompt.turnId } : {}) });
    }
    return { prompts, complete: value.actualComplete === true,
        authoritative: value.actualComplete === true && value.authoritative === true,
        observation: value.observation, inflight: value.inflight };
}
function delay(session, ms) {
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer);
            session.signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        if (session.signal.aborted)
            done();
        else
            session.signal.addEventListener('abort', done, { once: true });
    });
}
async function loadHostHistory(session, chat) {
    const { scroller, signal, current, sample } = session;
    if (!current() || signal.aborted)
        return 'cancelled';
    if (hostRequest(chat, 'arm') !== true)
        return 'partial';
    const deadline = performance.now() + 75_000;
    const readProgress = () => {
        const state = hostRequest(chat, 'progress');
        return (0, validation_1.record)(state) ? state : undefined;
    };
    let idle = 0;
    try {
        for (let round = 0; round < 80 && performance.now() < deadline; round++) {
            const before = readProgress();
            if (before?.complete === true) {
                sample();
                return 'end';
            }
            const top = scroller.scrollHeight;
            if (scroller.scrollTop < 1 && round) {
                scroller.scrollTo({ top: Math.min(300, scroller.clientHeight / 2), behavior: 'instant' });
                await delay(session, 100);
            }
            if (!current() || signal.aborted)
                return 'cancelled';
            // Firefox 1.3.0's pager also brings the oldest real row into view so
            // ChatGPT can advance its own paging boundary. See THIRD_PARTY_NOTICES.
            const first = (0, geometry_1.timeline)(chat.id)?.transcript.querySelector('[data-turn-key]');
            if (first && round && scroller.scrollTop <= scroller.clientHeight) {
                first.scrollIntoView({ block: 'start', behavior: 'instant' });
            }
            scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true, cancelable: true }));
            scroller.scrollTo({ top: 0, behavior: 'instant' });
            const started = performance.now();
            let advanced = false;
            while (performance.now() < deadline) {
                await delay(session, 200);
                if (!current() || signal.aborted)
                    return 'cancelled';
                sample();
                const status = readProgress();
                if (status?.complete === true)
                    return 'end';
                if (status?.observation !== before?.observation || scroller.scrollHeight > top + 20) {
                    advanced = true;
                    break;
                }
                if (performance.now() - started > (status?.inflight ? 9000 : 2200))
                    break;
            }
            idle = advanced ? 0 : idle + 1;
            if (idle >= 2)
                break;
        }
        return 'partial';
    }
    finally {
        hostRequest(chat, 'disarm');
    }
}
function hostPosition(session, chat, identity) {
    const { signal, current, scroller } = session;
    const nonce = crypto.randomUUID();
    return new Promise(resolve => {
        const done = (position) => {
            clearTimeout(timer);
            document.removeEventListener('cgn:v2:reply', receive);
            signal.removeEventListener('abort', abort);
            resolve(position);
        };
        const abort = () => done();
        const receive = (event) => {
            const value = event.detail;
            if (!(0, validation_1.record)(value) || value.nonce !== nonce)
                return;
            const result = value.result;
            if (current() && (0, validation_1.record)(result) && (0, validation_1.isIdentifier)(result.turnId) &&
                (!identity.turnId || identity.turnId === result.turnId) &&
                typeof result.startPx === 'number' && Number.isFinite(result.startPx) && result.startPx >= 0 &&
                result.startPx <= scroller.scrollHeight + scroller.clientHeight)
                done(result.startPx);
            else
                done();
        };
        const timer = setTimeout(abort, 400);
        if (!current() || signal.aborted) {
            abort();
            return;
        }
        document.addEventListener('cgn:v2:reply', receive);
        signal.addEventListener('abort', abort, { once: true });
        document.dispatchEvent(new CustomEvent('cgn:v2:request', {
            detail: { url: chat.url, nonce, command: 'geometry', key: identity.turnId, promptId: identity.promptId },
        }));
    });
}
