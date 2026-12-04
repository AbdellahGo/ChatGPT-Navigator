"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Navigation = void 0;
const dom_adapter_1 = require("./dom-adapter");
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
    jump(message) {
        return this.jumpTo(message.element, undefined, message.key);
    }
    reveal(element) {
        return this.scrollTo(element, (0, dom_adapter_1.selectionRange)(element), 'instant');
    }
    jumpTo(element, range, key) {
        range ??= (0, dom_adapter_1.selectionRange)(element);
        if (!this.scrollTo(element, range, behavior()))
            return false;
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
        return true;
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
