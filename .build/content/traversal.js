"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrollExtent = scrollExtent;
exports.scanConversation = scanConversation;
exports.searchEntireConversation = searchEntireConversation;
exports.seekConversation = seekConversation;
exports.restoreReadingPosition = restoreReadingPosition;
const dom_adapter_1 = require("./dom-adapter");
const OVERLAP_STEP = 0.65;
const TRAVERSAL_STEPS = 400;
const TRAVERSAL_MS = 105000;
const SEARCH_STEPS = 150;
const SEARCH_MS = 40000;
const EDGE = 3;
function scrollExtent(scroller) {
    return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
}
function scrollTo(scroller, top) {
    scroller.scrollTo({ top: Math.min(scrollExtent(scroller), Math.max(0, top)), behavior: 'instant' });
}
// A minimum wait permits delayed mounts; the quiet window and maximum wait
// tolerate rendering that never becomes idle, such as a streaming answer.
function settled(scroller, signal) {
    return new Promise((resolve) => {
        if (signal?.aborted) {
            resolve();
            return;
        }
        const started = performance.now();
        let last = started;
        let timer;
        const observer = new MutationObserver(() => { last = performance.now(); });
        const check = () => {
            const now = performance.now();
            if (now - started >= 480 || (now - started >= 165 && now - last >= 70))
                finish();
            else
                timer = setTimeout(check, 35);
        };
        const finish = () => {
            observer.disconnect();
            clearTimeout(timer);
            signal?.removeEventListener('abort', finish);
            resolve();
        };
        observer.observe(scroller === document.scrollingElement ? document.body : scroller, { childList: true, subtree: true, attributes: true, attributeFilter: dom_adapter_1.REMOUNT_ATTRIBUTES });
        timer = setTimeout(check, 165);
        signal?.addEventListener('abort', finish, { once: true });
    });
}
async function visit(session, top) {
    if (session.signal.aborted || !session.current())
        return false;
    scrollTo(session.scroller, top);
    await settled(session.scroller, session.signal);
    if (session.signal.aborted || !session.current())
        return false;
    session.sample();
    return true;
}
async function walk(session, limit, deadline, inspect) {
    const scroller = session.scroller;
    let next = 0;
    let previousTop = -1;
    let previousExtent = -1;
    let stalled = 0;
    let atEnd = 0;
    for (let step = 0; step < limit && performance.now() < deadline; step += 1) {
        if (!await visit(session, next))
            return 'cancelled';
        const top = scroller.scrollTop;
        const extent = scrollExtent(scroller);
        if (inspect(top, extent))
            return 'found';
        const viewport = scroller.clientHeight;
        if (viewport < 1)
            return 'partial';
        // If the host moves the viewport beyond the covered span, retry the same
        // requested step before treating continuity as unknown.
        if (top > next + viewport * 0.25 || (step === 0 && top > EDGE && extent > EDGE)) {
            if (++stalled >= 3)
                return 'partial';
            continue;
        }
        const unchanged = Math.abs(top - previousTop) <= EDGE && Math.abs(extent - previousExtent) <= EDGE;
        if (top >= extent - EDGE) {
            atEnd = unchanged ? atEnd + 1 : 1;
            if (atEnd >= 3)
                return 'end';
        }
        else {
            atEnd = 0;
            stalled = unchanged ? stalled + 1 : 0;
            if (stalled >= 3)
                return 'partial';
        }
        previousTop = top;
        previousExtent = extent;
        next = Math.min(extent, top + Math.max(1, viewport * OVERLAP_STEP));
    }
    return 'partial';
}
function scanConversation(session, progress) {
    return walk(session, TRAVERSAL_STEPS, performance.now() + TRAVERSAL_MS, (top, extent) => {
        progress(extent > EDGE ? Math.min(1, top / extent) : 1);
        return false;
    });
}
function searchEntireConversation(session, resolve) {
    return walk(session, SEARCH_STEPS, performance.now() + SEARCH_MS, resolve);
}
// Stop waiting as soon as the requested ID (and, for anchors, locator) verifies.
function awaitTarget(session, resolveTarget, ms) {
    return new Promise((finish) => {
        let checkTimer;
        const observer = new MutationObserver(() => {
            if (checkTimer === undefined)
                checkTimer = setTimeout(() => check(false), 32);
        });
        const abort = () => done(false);
        const done = (found) => {
            observer.disconnect();
            clearTimeout(checkTimer);
            clearTimeout(timeout);
            session.signal.removeEventListener('abort', abort);
            finish(found);
        };
        const check = (last) => {
            checkTimer = undefined;
            if (session.signal.aborted || !session.current())
                return done(false);
            session.sample();
            if (session.signal.aborted || !session.current())
                return done(false);
            if (resolveTarget())
                done(true);
            else if (last)
                done(false);
        };
        const timeout = setTimeout(() => { clearTimeout(checkTimer); check(true); }, ms);
        observer.observe(session.scroller, { childList: true, characterData: true, subtree: true, attributes: true,
            attributeFilter: dom_adapter_1.REMOUNT_ATTRIBUTES });
        session.signal.addEventListener('abort', abort, { once: true });
        check(false);
    });
}
async function seekConversation(session, target, known, mounted, resolve, searching) {
    const { scroller } = session;
    const deadline = performance.now() + 5500;
    let lower;
    let upper;
    const ranks = new Map(known.map((row) => [row.key, row]));
    const origin = scroller.scrollTop;
    const viewport = Math.max(1, scroller.clientHeight);
    const tried = [];
    let previousExtent = scrollExtent(scroller);
    const hint = target?.position;
    for (let attempt = 0; attempt < 7 && performance.now() < deadline; attempt++) {
        if (!session.current() || session.signal.aborted)
            return 'cancelled';
        // The owning prompt may already be present while its saved component hydrates.
        if (target && mounted().some((row) => row.key === target.key)) {
            if (await awaitTarget(session, resolve, Math.min(1250, deadline - performance.now())))
                return 'found';
            return session.signal.aborted || !session.current() ? 'cancelled' : 'partial';
        }
        const extent = scrollExtent(scroller);
        if (extent !== previousExtent) {
            previousExtent = extent;
            lower = upper = undefined;
        }
        const scale = (point) => point.extent ? point.top * extent / point.extent : point.top;
        const base = hint ? scale(hint) : origin;
        const landmarks = mounted().flatMap((row) => {
            const prior = ranks.get(row.key);
            return prior && row.position ? [{ prior, top: row.position.top }] : [];
        });
        const ordered = landmarks.every((item, i) => {
            const previous = landmarks[i - 1];
            return !previous || (item.prior.ordinal > previous.prior.ordinal && item.top >= previous.top);
        });
        if (!ordered)
            lower = upper = undefined;
        let corrected = base;
        let direction = 0;
        if (target && ordered && landmarks.length) {
            let nearest = Infinity;
            for (const { prior, top } of landmarks) {
                const distance = Math.abs(prior.ordinal - target.ordinal);
                if (prior.position && distance < nearest) {
                    corrected = base + top - scale(prior.position);
                    nearest = distance;
                }
                if (prior.ordinal < target.ordinal && (!lower || prior.ordinal >= lower.rank)) {
                    lower = { rank: prior.ordinal, top };
                }
                if (prior.ordinal > target.ordinal && (!upper || prior.ordinal <= upper.rank)) {
                    upper = { rank: prior.ordinal, top };
                }
            }
            if (landmarks.every(({ prior }) => prior.ordinal < target.ordinal))
                direction = 1;
            if (landmarks.every(({ prior }) => prior.ordinal > target.ordinal))
                direction = -1;
        }
        if (lower && upper && lower.top > upper.top)
            lower = upper = undefined;
        const low = Math.min(extent, lower?.top ?? 0);
        const high = Math.min(extent, upper?.top ?? extent);
        // A verified window on either side brackets a displaced hint. With only one
        // side, use its measured spacing for a provisional directional probe.
        let regional = corrected;
        const first = landmarks[0];
        const last = landmarks.at(-1);
        if (target && attempt && ordered) {
            if (lower && upper && upper.top >= lower.top) {
                regional = lower.top + (upper.top - lower.top) * (target.ordinal - lower.rank) / (upper.rank - lower.rank);
            }
            else if (first && last && last.prior.ordinal > first.prior.ordinal && last.top > first.top) {
                const spacing = (last.top - first.top) / (last.prior.ordinal - first.prior.ordinal);
                regional = first.top + spacing * (target.ordinal - first.prior.ordinal);
            }
        }
        const alternate = attempt % 2 ? 1 : -1;
        const local = scroller.scrollTop + (direction || alternate) * viewport * (0.8 + attempt / 2);
        // Without historical order, sample a few independent regions before offering deep search.
        const options = target ? [regional, corrected, base, hint?.top ?? base, local, (low + high) / 2]
            : [origin + viewport, origin - viewport, extent / 2, extent];
        const top = options.map((v) => Math.min(high, Math.max(low, v - viewport * 0.18)))
            .find((v) => tried.every((prev) => Math.abs(prev - v) > viewport * 0.22));
        if (top === undefined)
            break;
        tried.push(top);
        if (attempt === 1)
            searching();
        scrollTo(scroller, top);
        const wait = Math.min(deadline - performance.now(), attempt === 0 ? 1250 : 680);
        if (await awaitTarget(session, resolve, wait))
            return 'found';
    }
    return session.signal.aborted || !session.current() ? 'cancelled' : 'partial';
}
async function restoreReadingPosition(scroller, top, current, exactTop, hintTop) {
    if (!current())
        return;
    const mountedTop = exactTop();
    const hint = hintTop();
    scrollTo(scroller, mountedTop ?? hint ?? top);
    if (mountedTop !== undefined)
        return;
    await settled(scroller);
    if (!current())
        return;
    const corrected = exactTop();
    if (corrected !== undefined)
        scrollTo(scroller, corrected);
    else if (hint !== undefined)
        scrollTo(scroller, top);
}
