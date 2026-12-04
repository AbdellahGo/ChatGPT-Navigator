import type { AnchorLocator } from '../../security/anchors';
import { anchorCandidate, anchorCandidates, anchorProblem, selectionRange, type AnchorCandidate } from '../dom-adapter';
import { captureAnchor } from './locator';

interface SelectionActions {
  area: () => HTMLElement | null;
  sidebar: HTMLElement;
  outline: (rect?: DOMRect) => void;
  mode: (active: boolean) => void;
  reveal: (element: HTMLElement) => void;
  selected: (target: AnchorLocator, bounds: DOMRect) => void;
  notice: (message: string) => void;
}

export class AnchorSelection {
  private session: AbortController | undefined;
  private current: AnchorCandidate | undefined;
  private text: { range: Range; item: AnchorCandidate } | undefined;
  private frame = 0;

  constructor(private readonly actions: SelectionActions) {}

  start(): void {
    if (this.session || !this.actions.area()) return;
    this.session = new AbortController();
    const options = { capture: true, signal: this.session.signal };
    document.addEventListener('selectionchange', () => this.rememberText(), options);
    window.addEventListener('pointerdown', (event) => {
      if (event.isTrusted && event.target instanceof Node && this.actions.area()?.contains(event.target)) this.text = undefined;
    }, options);
    window.addEventListener('pointerup', () => this.rememberText(), options);
    window.addEventListener('pointermove', (event) => {
      if (!event.isTrusted || event.target === this.actions.sidebar) return;
      this.current = anchorCandidate(event.target, this.actions.area());
      this.draw();
    }, options);
    window.addEventListener('click', (event) => {
      if (!event.isTrusted || event.button !== 0) return;
      const area = this.actions.area();
      const item = anchorCandidate(event.target, area);
      if (!item) {
        if (event.target instanceof Node && area?.contains(event.target)) this.actions.notice(anchorProblem(area, event.target));
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      // Keep native text selection intact after a drag so it can be saved explicitly.
      const selection = document.getSelection();
      if (event.detail > 0 && selection && !selection.isCollapsed && selection.rangeCount === 1 &&
          item.element.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
      this.choose(item);
    }, options);
    window.addEventListener('auxclick', (event) => {
      if (!event.isTrusted || event.button !== 1 || !anchorCandidate(event.target, this.actions.area())) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, options);
    window.addEventListener('keydown', (event) => {
      if (!event.isTrusted || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.stop();
    }, options);
    window.addEventListener('scroll', () => this.draw(), options);
    window.addEventListener('resize', () => this.draw(), options);
    this.actions.mode(true);
  }

  stop(): void {
    if (!this.session) return;
    this.session.abort();
    this.session = undefined;
    this.current = undefined;
    this.text = undefined;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.actions.outline();
    this.actions.mode(false);
  }

  step(direction: number): void {
    const area = this.actions.area();
    if (!this.session || !area) return;
    const items = anchorCandidates(area);
    const at = items.findIndex((item) => item.element === this.current?.element);
    const next = at < 0 ? (direction > 0 ? 0 : items.length - 1) : (at + direction + items.length) % items.length;
    this.current = items[next];
    if (this.current) this.actions.reveal(this.current.element);
    else this.actions.notice(anchorProblem(area));
    this.draw();
  }

  useHighlighted(): void {
    if (this.session && this.current) this.choose(this.current);
    else this.actions.notice('Choose a target with Next target or point at an element.');
  }

  useText(): void {
    if (!this.session) return;
    this.rememberText();
    const text = this.text;
    if (!text || !text.range.startContainer.isConnected || !text.range.endContainer.isConnected) {
      this.actions.notice('Unsupported text range. Select text within one eligible block, then choose Use selected text.');
      return;
    }
    this.choose(text.item, text.range);
  }

  private rememberText(): void {
    const selection = document.getSelection();
    const range = selection?.rangeCount === 1 && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
    const parent = range?.startContainer.parentElement;
    const item = parent && anchorCandidate(parent, this.actions.area());
    if (range) this.text = item && item.element.contains(range.endContainer) ? { range: range.cloneRange(), item } : undefined;
  }

  private choose(item: AnchorCandidate, range?: Range): void {
    const area = this.actions.area();
    if (!area || !this.session) return;
    const fresh = anchorCandidate(item.element, area);
    if (!fresh || fresh.scope.owner.messageId !== item.scope.owner.messageId ||
        fresh.scope.owner.turnId !== item.scope.owner.turnId || fresh.scope.owner.role !== item.scope.owner.role) {
      this.actions.notice(anchorProblem(area, item.element));
      return;
    }
    const locator = captureAnchor(area, fresh, range);
    if (!locator || locator === 'ambiguous') {
      this.actions.notice(locator === 'ambiguous'
        ? 'Several elements look identical. Select a different target with distinctive content.'
        : range ? 'Unsupported text range. Select one contiguous range inside an identifiable text block.'
          : fresh.type === 'embed' ? 'Unsupported embedded content. This container has no reliable visible label.'
            : 'This target has no reliable locator. Try an element with distinctive visible content.');
      return;
    }
    this.stop();
    const bounds = (range ?? selectionRange(fresh.element) ?? fresh.element).getBoundingClientRect();
    this.actions.selected(locator, bounds);
  }

  private draw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const element = this.current?.element;
      this.actions.outline(element?.isConnected ? (selectionRange(element) ?? element).getBoundingClientRect() : undefined);
    });
  }
}

