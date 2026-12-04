"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Navigation = void 0;
const dom_adapter_1 = require("./dom-adapter");
const host_1 = require("./host");
function behavior() {
    return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}
class Navigation {
    onActive;
    onRange;
    timer;
    highlight;
    rangeLife;
    observer;
    observed = [];
    root = null;
    visible = new Set();
    constructor(onActive, onRange) {
        this.onActive = onActive;
        this.onRange = onRange;
    }
    update(messages, area) {
        const root = (0, dom_adapter_1.scrollContainer)(messages[0]?.element ?? area);
        if (root === this.root && messages.length === this.observed.length &&
            messages.every((item, index) => item.element === this.observed[index]?.element &&
                item.key === this.observed[index]?.key))
            return;
        this.observer?.disconnect();
        this.visible.clear();
        this.observed = messages;
        this.root = root;
        if (!messages.length) {
            this.onActive(undefined);
            return;
        }
        this.observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const element = entry.target;
                if (entry.isIntersecting)
                    this.visible.add(element);
                else
                    this.visible.delete(element);
            }
            this.onActive(this.observed.find((item) => this.visible.has(item.element))?.key);
        }, {
            root: root === document.scrollingElement ? null : root,
            rootMargin: '-15% 0px -25% 0px',
        });
        for (const item of messages)
            this.observer.observe(item.element);
    }
    reveal(element) {
        return this.scrollTo(element, (0, dom_adapter_1.selectionRange)(element), 'instant');
    }
    async land(session, resolve, locate) {
        const { scroller, signal, current, sample } = session;
        const deadline = performance.now() + 4300;
        let geometryWrites = 0;
        let geometryQueries = 0;
        let alignmentWrites = 0;
        let lastOffset;
        let lastGeometryCheck = -Infinity;
        let previous;
        this.clearHighlight();
        while (!signal.aborted && current() && performance.now() < deadline) {
            sample();
            if (signal.aborted || !current())
                return 'cancelled';
            const target = resolve();
            if (target?.element.isConnected) {
                const range = target.range ?? (0, dom_adapter_1.selectionRange)(target.element);
                const position = this.visiblePosition(scroller, target.element, range);
                if (position) {
                    if (previous?.target === target.element && Math.abs(previous.top - position.top) < 2 &&
                        Math.abs(previous.left - position.left) < 2 && Math.abs(previous.height - position.height) < 2 &&
                        Math.abs(previous.scroll - scroller.scrollTop) < 2) {
                        this.mark(target.element, range, target.key);
                        return 'found';
                    }
                    previous = { target: target.element, top: position.top, left: position.left,
                        height: position.height, scroll: scroller.scrollTop };
                }
                else {
                    previous = undefined;
                    if (alignmentWrites < 2 && this.scrollTo(target.element, range, 'instant'))
                        alignmentWrites++;
                }
            }
            else {
                previous = undefined;
                if (locate && geometryQueries === 2 && lastOffset === undefined)
                    return 'partial';
                if (locate && geometryQueries < 4 && geometryWrites < 2 && performance.now() - lastGeometryCheck >= 400) {
                    geometryQueries++;
                    lastGeometryCheck = performance.now();
                    const offset = await locate();
                    if (!current() || signal.aborted)
                        return 'cancelled';
                    if (offset !== undefined && (lastOffset === undefined || Math.abs(offset - lastOffset) >= 8)) {
                        scroller.scrollTo({ top: Math.max(0, offset - (0, dom_adapter_1.topInset)(document, scroller)), behavior: 'instant' });
                        lastOffset = offset;
                        geometryWrites++;
                    }
                }
            }
            await (0, host_1.delay)(session, 50);
        }
        return signal.aborted || !current() ? 'cancelled' : 'partial';
    }
    visiblePosition(scroller, element, range) {
        const doc = element.ownerDocument;
        const viewport = doc.documentElement;
        const boundary = scroller === doc.scrollingElement ? undefined : scroller.getBoundingClientRect();
        const position = (range ?? element).getBoundingClientRect();
        const top = Math.max(position.top, boundary?.top ?? 0, 0);
        const bottom = Math.min(position.bottom, boundary?.bottom ?? viewport.clientHeight, viewport.clientHeight);
        const left = Math.max(position.left, boundary?.left ?? 0, 0);
        const right = Math.min(position.right, boundary?.right ?? viewport.clientWidth, viewport.clientWidth);
        if (bottom - top < Math.min(8, position.height) || right - left < Math.min(8, position.width) ||
            position.width <= 0 || position.height <= 0)
            return;
        for (const fraction of [0.25, 0.5, 0.75]) {
            if (element.contains(doc.elementFromPoint(left + (right - left) * fraction, (top + bottom) / 2)))
                return position;
        }
    }
    mark(element, range, key) {
        if (key)
            this.onActive(key);
        this.clearHighlight();
        if (range) {
            this.rangeLife = new AbortController();
            const paint = () => this.onRange(element.isConnected ? range.getBoundingClientRect() : undefined);
            window.addEventListener('scroll', paint, { capture: true, signal: this.rangeLife.signal });
            window.addEventListener('resize', paint, { signal: this.rangeLife.signal });
            paint();
        }
        else {
            this.highlight = element.animate([
                { outline: '3px solid #477fed', outlineOffset: '4px' },
                { outline: '3px solid #477fed', outlineOffset: '4px' },
                { outline: '3px solid transparent', outlineOffset: '4px' },
            ], { duration: 1700, easing: 'ease-out' });
        }
        this.timer = setTimeout(() => this.clearHighlight(), 1750);
    }
    scrollTo(element, range, motion) {
        if (!element.isConnected)
            return false;
        const scroller = (0, dom_adapter_1.scrollContainer)(element.parentElement ?? element);
        if (!scroller)
            return false;
        const inset = (0, dom_adapter_1.topInset)(element.ownerDocument, scroller);
        const origin = scroller === element.ownerDocument.scrollingElement ? 0
            : scroller.getBoundingClientRect().top + scroller.clientTop;
        scroller.scrollTo({
            top: Math.max(0, scroller.scrollTop + (range ?? element).getBoundingClientRect().top - origin - inset),
            behavior: motion,
        });
        return true;
    }
    top(area) {
        const root = (0, dom_adapter_1.scrollContainer)(this.observed[0]?.element ?? area);
        if (!root)
            return false;
        root.scrollTo({ top: 0, behavior: behavior() });
        return true;
    }
    clearHighlight() {
        if (this.timer !== undefined)
            clearTimeout(this.timer);
        this.timer = undefined;
        this.highlight?.cancel();
        this.highlight = undefined;
        if (this.rangeLife) {
            this.rangeLife.abort();
            this.rangeLife = undefined;
            this.onRange();
        }
    }
    close() {
        this.observer?.disconnect();
        this.observer = undefined;
        this.observed = [];
        this.visible.clear();
        this.root = null;
        this.clearHighlight();
    }
}
exports.Navigation = Navigation;
