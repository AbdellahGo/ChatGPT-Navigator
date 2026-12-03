import { scrollContainer, selectionRange, topInset } from './dom-adapter';
import type { MountedMessage } from './message-index';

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

  jump(message: MountedMessage): boolean {
    return this.jumpTo(message.element, undefined, message.key);
  }

  reveal(element: HTMLElement): boolean {
    return this.scrollTo(element, selectionRange(element), 'instant');
  }

  jumpTo(element: HTMLElement, range?: Range, key?: string): boolean {
    range ??= selectionRange(element);
    if (!this.scrollTo(element, range, behavior())) return false;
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
    return true;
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

