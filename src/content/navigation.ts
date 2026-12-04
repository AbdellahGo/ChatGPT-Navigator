import { scrollContainer, selectionRange, topInset } from './dom-adapter';
import type { MountedMessage } from './message-index';
import { delay } from './host';
import type { ScrollSession, TraversalResult } from './traversal';

export interface JumpTarget { element: HTMLElement; range?: Range; key?: string }

function behavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

export class Navigation {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private highlight: Animation | undefined;
  private rangeLife: AbortController | undefined;
  private observer: IntersectionObserver | undefined;
  private observed: MountedMessage[] = [];
  private root: HTMLElement | null = null;
  private visible = new Set<HTMLElement>();

  constructor(
    private readonly onActive: (key: string | undefined) => void,
    private readonly onRange: (rect?: DOMRect) => void,
  ) {}

  update(messages: MountedMessage[], area: HTMLElement | null): void {
    const root = scrollContainer(messages[0]?.element ?? area);
    if (root === this.root && messages.length === this.observed.length &&
        messages.every((item, index) => item.element === this.observed[index]?.element &&
          item.key === this.observed[index]?.key)) return;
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
        const element = entry.target as HTMLElement;
        if (entry.isIntersecting) this.visible.add(element);
        else this.visible.delete(element);
      }
      this.onActive(this.observed.find((item) => this.visible.has(item.element))?.key);
    }, {
      root: root === document.scrollingElement ? null : root,
      rootMargin: '-15% 0px -25% 0px',
    });
    for (const item of messages) this.observer.observe(item.element);
  }

  reveal(element: HTMLElement): boolean {
    return this.scrollTo(element, selectionRange(element), 'instant');
  }

  async land(session: ScrollSession, resolve: () => JumpTarget | undefined, locate?: () => Promise<number | undefined>): Promise<TraversalResult> {
    const { scroller, signal, current, sample } = session;
    const deadline = performance.now() + 4300;
    let geometryWrites = 0;
    let geometryQueries = 0;
    let alignmentWrites = 0;
    let lastOffset: number | undefined;
    let lastGeometryCheck = -Infinity;
    let previous: { target: HTMLElement; top: number; left: number; height: number; scroll: number } | undefined;
    this.clearHighlight();
    while (!signal.aborted && current() && performance.now() < deadline) {
      sample();
      if (signal.aborted || !current()) return 'cancelled';
      const target = resolve();
      if (target?.element.isConnected) {
        const range = target.range ?? selectionRange(target.element);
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
        } else {
          previous = undefined;
          if (alignmentWrites < 2 && this.scrollTo(target.element, range, 'instant')) alignmentWrites++;
        }
      } else {
        previous = undefined;
        if (locate && geometryQueries === 2 && lastOffset === undefined) return 'partial';
        if (locate && geometryQueries < 4 && geometryWrites < 2 && performance.now() - lastGeometryCheck >= 400) {
          geometryQueries++;
          lastGeometryCheck = performance.now();
          const offset = await locate();
          if (!current() || signal.aborted) return 'cancelled';
          if (offset !== undefined && (lastOffset === undefined || Math.abs(offset - lastOffset) >= 8)) {
            scroller.scrollTo({ top: Math.max(0, offset - topInset(document, scroller)), behavior: 'instant' });
            lastOffset = offset;
            geometryWrites++;
          }
        }
      }
      await delay(session, 50);
    }
    return signal.aborted || !current() ? 'cancelled' : 'partial';
  }

  private visiblePosition(scroller: HTMLElement, element: HTMLElement, range?: Range): DOMRect | undefined {
    const doc = element.ownerDocument;
    const viewport = doc.documentElement;
    const boundary = scroller === doc.scrollingElement ? undefined : scroller.getBoundingClientRect();
    const position = (range ?? element).getBoundingClientRect();
    const top = Math.max(position.top, boundary?.top ?? 0, 0);
    const bottom = Math.min(position.bottom, boundary?.bottom ?? viewport.clientHeight, viewport.clientHeight);
    const left = Math.max(position.left, boundary?.left ?? 0, 0);
    const right = Math.min(position.right, boundary?.right ?? viewport.clientWidth, viewport.clientWidth);
    if (bottom - top < Math.min(8, position.height) || right - left < Math.min(8, position.width) ||
        position.width <= 0 || position.height <= 0) return;
    for (const fraction of [0.25, 0.5, 0.75]) {
      if (element.contains(doc.elementFromPoint(left + (right - left) * fraction, (top + bottom) / 2))) return position;
    }
  }

  private mark(element: HTMLElement, range?: Range, key?: string): void {
    if (key) this.onActive(key);
    this.clearHighlight();
    if (range) {
      this.rangeLife = new AbortController();
      const paint = () => this.onRange(element.isConnected ? range.getBoundingClientRect() : undefined);
      window.addEventListener('scroll', paint, { capture: true, signal: this.rangeLife.signal });
      window.addEventListener('resize', paint, { signal: this.rangeLife.signal });
      paint();
    } else {
      this.highlight = element.animate([
        { outline: '3px solid #477fed', outlineOffset: '4px' },
        { outline: '3px solid #477fed', outlineOffset: '4px' },
        { outline: '3px solid transparent', outlineOffset: '4px' },
      ], { duration: 1700, easing: 'ease-out' });
    }
    this.timer = setTimeout(() => this.clearHighlight(), 1750);
  }

  private scrollTo(element: HTMLElement, range: Range | undefined, motion: ScrollBehavior): boolean {
    if (!element.isConnected) return false;
    const scroller = scrollContainer(element.parentElement ?? element);
    if (!scroller) return false;
    const inset = topInset(element.ownerDocument, scroller);
    const origin = scroller === element.ownerDocument.scrollingElement ? 0
      : scroller.getBoundingClientRect().top + scroller.clientTop;
    scroller.scrollTo({
      top: Math.max(0, scroller.scrollTop + (range ?? element).getBoundingClientRect().top - origin - inset),
      behavior: motion,
    });
    return true;
  }

  top(area: HTMLElement | null): boolean {
    const root = scrollContainer(this.observed[0]?.element ?? area);
    if (!root) return false;
    root.scrollTo({ top: 0, behavior: behavior() });
    return true;
  }

  clearHighlight(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.highlight?.cancel();
    this.highlight = undefined;
    if (this.rangeLife) {
      this.rangeLife.abort();
      this.rangeLife = undefined;
      this.onRange();
    }
  }

  close(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    this.observed = [];
    this.visible.clear();
    this.root = null;
    this.clearHighlight();
  }
}

