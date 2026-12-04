import { conversationShell } from '../content/dom-adapter';

export const MIN_WIDTH = 300;
export const MAX_WIDTH = 550;
export const DEFAULT_WIDTH = 400;
const GUTTER = 8;
const CHAT_MIN_WIDTH = 480;

interface Reservation {
  main: HTMLElement;
  previous: string;
  priority: string;
  baseline: number;
  applied: string;
}

export class SidebarLayout {
  private width = DEFAULT_WIDTH;
  private collapsed = false;
  private reservation: Reservation | undefined;
  private watched: HTMLElement[] = [];
  private raf = 0;
  private readonly observer = new ResizeObserver(() => this.schedule());

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly grip: HTMLElement,
    private readonly signal: AbortSignal,
  ) {
    window.addEventListener('resize', () => this.schedule(), { signal });
    signal.addEventListener('abort', () => {
      this.observer.disconnect();
      if (this.raf) cancelAnimationFrame(this.raf);
      this.release();
    }, { once: true });
  }

  update(width: number, collapsed: boolean): void {
    if (this.signal.aborted) return;
    this.width = width;
    this.collapsed = collapsed;
    this.sync();
  }

  private schedule(): void {
    if (this.raf || this.signal.aborted) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.sync();
    });
  }

  private sync(): void {
    if (this.signal.aborted) return;
    const { main, nativeSidebar, header, composer } = conversationShell(document);
    const watched = [main, nativeSidebar, header, composer].filter((element) => element !== null);
    if (watched.length !== this.watched.length || watched.some((item, index) => item !== this.watched[index])) {
      this.observer.disconnect();
      for (const element of watched) this.observer.observe(element);
      this.watched = watched;
    }
    const viewport = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const content = main?.getBoundingClientRect();
    const native = nativeSidebar?.getBoundingClientRect();
    const mainLeft = Math.max(0, content?.left ?? 0);
    const nativeRight = native && native.width > 0 && native.left <= mainLeft + GUTTER ? Math.max(0, native.right) : 0;
    const dockLeft = Math.max(mainLeft, nativeRight);
    const right = Math.min(viewport, content?.right ?? viewport);
    const available = right - dockLeft - 2 * GUTTER;
    const dock = !this.collapsed && !!main && available >= MIN_WIDTH + CHAT_MIN_WIDTH;
    // On very narrow layouts an open native sidebar can leave no usable edge for
    // a second surface. Keep it within the viewport and below native chrome.
    const left = this.collapsed
      ? Math.min(dockLeft + GUTTER, Math.max(GUTTER, viewport - 52))
      : available >= Math.min(MIN_WIDTH, viewport - 2 * GUTTER) ? dockLeft + GUTTER : GUTTER;
    const width = this.collapsed ? 44 : Math.max(0, Math.min(this.width,
      dock ? available - CHAT_MIN_WIDTH : viewport - left - GUTTER));
    if (dock && main) this.reserve(main, width + dockLeft - mainLeft + 2 * GUTTER);
    else this.release();

    const headerRect = header?.getBoundingClientRect();
    const top = headerRect && headerRect.height > 0 && headerRect.bottom <= 160
      ? Math.max(GUTTER, headerRect.bottom + GUTTER) : 54;
    const composerRect = composer?.getBoundingClientRect();
    const intersectsComposer = composerRect && composerRect.height > 0 && composerRect.top > top &&
      composerRect.top < height && composerRect.left < left + width && composerRect.right > left;
    const bottom = intersectsComposer ? composerRect.top - GUTTER : height - (dock ? GUTTER : 110);
    this.frame.style.left = left + 'px';
    this.frame.style.top = top + 'px';
    this.frame.style.width = width + 'px';
    const paneHeight = this.collapsed ? 44 : Math.max(0, bottom - top);
    this.frame.style.height = paneHeight + 'px';
    this.grip.hidden = this.collapsed || paneHeight < 34;
    this.grip.style.left = (left + width - 11) + 'px';
    this.grip.style.top = (top + 16) + 'px';
    this.grip.style.height = Math.max(0, paneHeight - 32) + 'px';
  }

  private reserve(main: HTMLElement, amount: number): void {
    const current = main.style.getPropertyValue('padding-left');
    const priority = main.style.getPropertyPriority('padding-left');
    if (this.reservation?.main !== main) this.release();
    if (!this.reservation || current !== this.reservation.applied || priority !== 'important') {
      this.reservation = {
        main, previous: current, priority,
        baseline: Number.parseFloat(getComputedStyle(main).paddingLeft) || 0,
        applied: '',
      };
    }
    const value = (this.reservation.baseline + amount) + 'px';
    if (value !== current || priority !== 'important') main.style.setProperty('padding-left', value, 'important');
    this.reservation.applied = value;
  }

  private release(): void {
    const saved = this.reservation;
    if (!saved) return;
    this.reservation = undefined;
    if (saved.main.style.getPropertyValue('padding-left') !== saved.applied ||
        saved.main.style.getPropertyPriority('padding-left') !== 'important') return;
    if (saved.previous) saved.main.style.setProperty('padding-left', saved.previous, saved.priority);
    else saved.main.style.removeProperty('padding-left');
  }
}

