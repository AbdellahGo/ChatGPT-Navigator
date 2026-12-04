"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearGeometry = clearGeometry;
exports.timeline = timeline;
exports.turnGeometry = turnGeometry;
const validation_1 = require("../security/validation");
let cached;
function clearGeometry() { cached = undefined; }
function timeline(chatId) {
    if (!(0, validation_1.isIdentifier)(chatId))
        return;
    const matches = [...document.querySelectorAll('[data-chatgpt-conversation-selection-target]')].filter(el => el.getAttribute('data-chatgpt-conversation-selection-target') === chatId &&
        el.closest('[data-app-action-timeline-scroll][role="region"], .thread-scroll-container[role="region"]'));
    if (matches.length !== 1)
        return;
    const transcript = matches[0];
    const scroller = transcript.closest('[data-app-action-timeline-scroll][role="region"], .thread-scroll-container[role="region"]');
    if (scroller)
        return { transcript, scroller };
}
function attachment(element) {
    const name = Object.getOwnPropertyNames(element).find(key => key.startsWith('__reactFiber$'));
    return name ? element[name] : undefined;
}
function read(api, key) {
    try {
        const value = api.getEntryGeometry(key);
        if ((0, validation_1.record)(value) && typeof value.startPx === 'number' && typeof value.endPx === 'number' &&
            Number.isFinite(value.startPx) && Number.isFinite(value.endPx) &&
            value.startPx >= 0 && value.endPx > value.startPx && value.endPx < 1e9) {
            return { startPx: value.startPx, endPx: value.endPx };
        }
    }
    catch { /* The renderer can dispose the handle during a transition. */ }
}
function lists(owner, route) {
    const result = new Set();
    for (let node = owner, depth = 0; node && depth < 26; node = node.return, depth++) {
        const props = node.memoizedProps;
        if (typeof props?.conversationId === 'string' && props.conversationId !== route)
            return;
        if (Array.isArray(props?.entries) && props.entries.length <= 20_000)
            result.add(props.entries);
    }
    return [...result];
}
function explicitTurn(entries, prompt, deadline) {
    const matches = new Set();
    let scanned = 0;
    for (const list of entries) {
        for (const entry of list) {
            if (++scanned > 24_000 || (scanned % 64 === 0 && performance.now() > deadline))
                return;
            if ((0, validation_1.record)(entry) && (0, validation_1.isIdentifier)(entry.turnKey) && (0, validation_1.record)(entry.turn) &&
                Array.isArray(entry.turn.messageIds) && entry.turn.messageIds.includes(prompt))
                matches.add(entry.turnKey);
        }
    }
    return matches;
}
async function turnGeometry(route, target) {
    const surface = timeline(route);
    if (!surface)
        return;
    const { transcript, scroller } = surface;
    const seed = attachment(scroller);
    if (!seed)
        return;
    const started = performance.now();
    const origin = scroller.getBoundingClientRect().top + scroller.clientTop;
    const controls = [...transcript.querySelectorAll('[data-turn-key]')].slice(0, 12).flatMap(turn => {
        const key = turn.getAttribute('data-turn-key');
        const box = (turn.querySelector('[data-user-message-bubble]') ?? turn).getBoundingClientRect();
        return (0, validation_1.isIdentifier)(key) && key !== target.turnId && box.height > 0
            ? [{ key, top: scroller.scrollTop + box.top - origin, height: box.height }] : [];
    });
    const unknown = crypto.randomUUID();
    function validate(candidate) {
        if (candidate.readHandle() !== candidate.api)
            return;
        const entries = lists(candidate.owner, route);
        if (!entries)
            return;
        if (!controls.some(control => {
            const area = read(candidate.api, control.key);
            return area && area.endPx > control.top && area.startPx < control.top + control.height;
        }))
            return;
        if (read(candidate.api, unknown))
            return;
        const keys = target.promptId ? explicitTurn(entries, target.promptId, performance.now() + 4) : new Set();
        if (!keys || keys.size > 1 || (target.turnId && keys.size && !keys.has(target.turnId)))
            return;
        const turnId = target.turnId ?? [...keys][0];
        if (!turnId)
            return;
        const range = read(candidate.api, turnId);
        if (range)
            return { ...range, turnId };
    }
    if (cached?.route === route && cached.scroller === scroller && cached.transcript === transcript && cached.seed === seed) {
        const result = validate(cached.candidate);
        if (result)
            return result;
    }
    cached = undefined;
    if (!controls.length)
        return;
    // Start at the scroller and its nearby owners. React's DOM attachment can
    // lead to usable hooks even when the committed-root pointer is unavailable.
    const path = [seed];
    while (path.length < 26 && path.at(-1)?.return)
        path.push(path.at(-1).return);
    const pending = [path.at(-1), ...path.slice(0, -1), ...(seed.alternate ? [seed.alternate] : [])];
    const visited = new Set(), checked = new Set();
    const matches = [];
    let work = 0;
    let slice = performance.now();
    function inspect(owner, readHandle) {
        const value = readHandle();
        if (!value || typeof value.getEntryGeometry !== 'function' || checked.has(value))
            return;
        const candidate = { api: value, owner, readHandle };
        const result = validate(candidate);
        if (result) {
            checked.add(value);
            matches.push({ result, candidate });
        }
    }
    while (pending.length && work < 24_000 && performance.now() - started < 180) {
        if (performance.now() - slice > 4) {
            await new Promise(resolve => setTimeout(resolve, 0));
            if (timeline(route)?.scroller !== scroller || attachment(scroller) !== seed)
                return;
            slice = performance.now();
        }
        const node = pending.pop();
        work++;
        if (visited.has(node))
            continue;
        visited.add(node);
        if (node.tag === 4 || (typeof node.memoizedProps?.conversationId === 'string' &&
            node.memoizedProps.conversationId !== route))
            continue;
        inspect(node, () => node.memoizedProps?.turnListApi);
        inspect(node, () => node.ref?.current);
        inspect(node, () => node.memoizedProps?.ref?.current);
        for (let hook = node.memoizedState, i = 0; hook && typeof hook === 'object' &&
            'memoizedState' in hook && i < 128 && work < 24_000; hook = hook.next, i++, work++) {
            const current = hook;
            inspect(node, () => current.memoizedState);
            inspect(node, () => current.memoizedState?.current);
        }
        if (matches.length > 1)
            return;
        if (node !== path.at(-1) && node.sibling)
            pending.push(node.sibling);
        if (node.child)
            pending.push(node.child);
    }
    const match = matches[0];
    if (match && timeline(route)?.transcript === transcript && attachment(scroller) === seed) {
        const result = validate(match.candidate);
        if (!result)
            return;
        cached = { route, scroller, transcript, seed, candidate: match.candidate };
        return result;
    }
}
