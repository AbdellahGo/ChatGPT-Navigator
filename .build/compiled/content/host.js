"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hostRequest = hostRequest;
exports.hostHistory = hostHistory;
exports.delay = delay;
exports.loadHostHistory = loadHostHistory;
exports.isOlderCachedPrompt = isOlderCachedPrompt;
exports.navigateWithHistory = navigateWithHistory;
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
        hasOlder: value.hasOlder === true,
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
async function loadHostHistory(session, chat, targetReady) {
    const { scroller, signal, current, sample } = session;
    if (!current() || signal.aborted)
        return 'cancelled';
    if (hostRequest(chat, 'arm') !== true)
        return 'partial';
    const deadline = performance.now() + (targetReady ? 25_000 : 75_000);
    const readProgress = () => {
        const state = hostRequest(chat, 'progress');
        return (0, validation_1.record)(state) ? state : undefined;
    };
    let idle = 0;
    try {
        for (let round = 0; round < (targetReady ? 12 : 80) && performance.now() < deadline; round++) {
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
                if (targetReady && await targetReady())
                    return 'found';
                if (!current() || signal.aborted)
                    return 'cancelled';
                const status = readProgress();
                if (status?.complete === true) {
                    // A response can arrive before ChatGPT commits its new list.
                    if (!targetReady || performance.now() - started > 1600)
                        return 'end';
                    continue;
                }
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
            if (current() && (0, validation_1.record)(result) && result.missingTurn === true)
                done('missing-turn');
            else if (current() && (0, validation_1.record)(result) && (0, validation_1.isIdentifier)(result.turnId) &&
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
function isOlderCachedPrompt(chat, promptId, cachedOrder) {
    const target = cachedOrder.get(promptId);
    if (target === undefined)
        return false;
    const history = hostHistory(chat);
    if (!history?.hasOlder || history.complete || history.prompts.some(prompt => prompt.id === promptId))
        return false;
    const oldest = history.prompts[0];
    const boundary = oldest && cachedOrder.get(oldest.id);
    return boundary !== undefined && target < boundary;
}
async function navigateWithHistory(session, chat, identity, land, isMounted, mayLoadHistory, onHydrate) {
    let missing = false;
    let otherResult = false;
    const first = await land(async () => {
        const position = await hostPosition(session, chat, identity);
        if (position === 'missing-turn')
            missing = true;
        else
            otherResult = true;
        return typeof position === 'number' ? position : undefined;
    });
    if (first !== 'partial' || !missing || otherResult || !session.current() || session.signal.aborted ||
        isMounted() || !mayLoadHistory())
        return first;
    const locate = async () => {
        const position = await hostPosition(session, chat, identity);
        return typeof position === 'number' ? position : undefined;
    };
    onHydrate();
    const outcome = await loadHostHistory(session, chat, async () => isMounted() || await locate() !== undefined);
    if (outcome === 'cancelled' || !session.current() || session.signal.aborted)
        return 'cancelled';
    return land(locate);
}
