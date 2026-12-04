import type { ScrollHint } from './message-index';

const OVERLAP_STEP = 0.65;
const TRAVERSAL_STEPS = 400;
const TRAVERSAL_MS = 105000;
const SEARCH_STEPS = 150;
const SEARCH_MS = 40000;
const EDGE = 3;

export interface ScrollSession {
  scroller: HTMLElement;
  signal: AbortSignal;
  current: () => boolean;
  sample: () => void;
}

export type TraversalResult = 'end' | 'partial' | 'cancelled' | 'found';

export function scrollExtent(scroller: HTMLElement): number {
  return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
}

function scrollTo(scroller: HTMLElement, top: number): void {
  scroller.scrollTo({ top: Math.min(scrollExtent(scroller), Math.max(0, top)), behavior: 'instant' });
}

// A minimum wait permits delayed mounts; the quiet window and maximum wait
// tolerate rendering that never becomes idle, such as a streaming answer.
function settled(scroller: HTMLElement, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const started = performance.now();
    let last = started;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new MutationObserver(() => { last = performance.now(); });
    const check = () => {
      const now = performance.now();
      if (now - started >= 480 || (now - started >= 165 && now - last >= 70)) finish();
      else timer = setTimeout(check, 35);
    };
    const finish = () => {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    observer.observe(scroller === document.scrollingElement ? document.body : scroller,
      { childList: true, subtree: true, attributes: true, attributeFilter: ['data-turn-key', 'data-accepted-prompt-id', 'data-chatgpt-selection-message-id'] });
    timer = setTimeout(check, 165);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

async function visit(session: ScrollSession, top: number): Promise<boolean> {
  if (session.signal.aborted || !session.current()) return false;
  scrollTo(session.scroller, top);
  await settled(session.scroller, session.signal);
  if (session.signal.aborted || !session.current()) return false;
  session.sample();
  return true;
}

async function walk(
  session: ScrollSession, limit: number, deadline: number,
  inspect: (top: number, extent: number) => boolean,
): Promise<TraversalResult> {
  const scroller = session.scroller;
  let next = 0;
  let previousTop = -1;
  let previousExtent = -1;
  let stalled = 0;
  let atEnd = 0;
  for (let step = 0; step < limit && performance.now() < deadline; step += 1) {
    if (!await visit(session, next)) return 'cancelled';
    const top = scroller.scrollTop;
    const extent = scrollExtent(scroller);
    if (inspect(top, extent)) return 'found';
    const viewport = scroller.clientHeight;
    if (viewport < 1) return 'partial';

    // If the host moves the viewport beyond the covered span, retry the same
    // requested step before treating continuity as unknown.
    if (top > next + viewport * 0.25 || (step === 0 && top > EDGE && extent > EDGE)) {
      if (++stalled >= 3) return 'partial';
      continue;
    }
    const unchanged = Math.abs(top - previousTop) <= EDGE && Math.abs(extent - previousExtent) <= EDGE;
    if (top >= extent - EDGE) {
      atEnd = unchanged ? atEnd + 1 : 1;
      if (atEnd >= 3) return 'end';
    } else {
      atEnd = 0;
      stalled = unchanged ? stalled + 1 : 0;
      if (stalled >= 3) return 'partial';
    }

    previousTop = top;
    previousExtent = extent;
    next = Math.min(extent, top + Math.max(1, viewport * OVERLAP_STEP));
  }
  return 'partial';
}

export function scanConversation(session: ScrollSession, progress: (fraction: number) => void): Promise<TraversalResult> {
  return walk(session, TRAVERSAL_STEPS, performance.now() + TRAVERSAL_MS, (top, extent) => {
    progress(extent > EDGE ? Math.min(1, top / extent) : 1);
    return false;
  });
}

export async function seekConversation(
  session: ScrollSession, hint: ScrollHint | undefined, resolve: () => boolean,
): Promise<TraversalResult> {
  const deadline = performance.now() + SEARCH_MS;
  const { scroller } = session;
  // Recheck the present window before moving, including on a freshly reactivated tab.
  if (!await visit(session, scroller.scrollTop)) return 'cancelled';
  if (resolve()) return 'found';
  if (hint) {
    const extent = scrollExtent(scroller);
    const step = Math.max(1, scroller.clientHeight * OVERLAP_STEP);
    const relative = hint.extent > 0 ? hint.top * extent / hint.extent : hint.top;
    const probes = [hint.top, relative, relative - step, relative + step, relative - 2 * step, relative + 2 * step];
    const tried: number[] = [];
    for (const probe of probes) {
      const top = Math.min(scrollExtent(scroller), Math.max(0, probe));
      if (tried.some((other) => Math.abs(top - other) < EDGE)) continue;
      tried.push(top);
      if (!await visit(session, top)) return 'cancelled';
      if (resolve()) return 'found';
    }
  } else if (scrollExtent(scroller) - scroller.scrollTop > scroller.clientHeight) {
    if (!await visit(session, scrollExtent(scroller))) return 'cancelled';
    if (resolve()) return 'found';
  }
  return walk(session, SEARCH_STEPS, deadline, resolve);
}

export async function restoreReadingPosition(
  scroller: HTMLElement, top: number, current: () => boolean,
  exactTop: () => number | undefined, hintTop: () => number | undefined,
): Promise<void> {
  if (!current()) return;
  const mountedTop = exactTop();
  const hint = hintTop();
  scrollTo(scroller, mountedTop ?? hint ?? top);
  if (mountedTop !== undefined) return;
  await settled(scroller);
  if (!current()) return;
  const corrected = exactTop();
  if (corrected !== undefined) scrollTo(scroller, corrected);
  else if (hint !== undefined) scrollTo(scroller, top);
}

