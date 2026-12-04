import { isIdentifier } from '../security/validation';

interface GeometryApi { getEntryGeometry(key: string): unknown }
interface Fiber {
  return?: Fiber;
  alternate?: Fiber;
  child?: Fiber;
  sibling?: Fiber;
  tag?: number;
  stateNode?: unknown;
  memoizedProps?: { conversationId?: unknown; turnListApi?: unknown };
  memoizedState?: Hook;
  ref?: { current?: unknown };
}
interface Hook { memoizedState?: unknown; next?: Hook }

export function timeline(chatId: string): { transcript: HTMLElement; scroller: HTMLElement } | undefined {
  if (!isIdentifier(chatId)) return;
  const matches = [...document.querySelectorAll<HTMLElement>('[data-chatgpt-conversation-selection-target]')].filter(el =>
    el.getAttribute('data-chatgpt-conversation-selection-target') === chatId &&
    el.closest('[data-app-action-timeline-scroll][role="region"], .thread-scroll-container[role="region"]'));
  if (matches.length !== 1) return;
  const transcript = matches[0]!;
  const scroller = transcript.closest<HTMLElement>('[data-app-action-timeline-scroll][role="region"], .thread-scroll-container[role="region"]');
  if (scroller) return { transcript, scroller };
}

function isApi(value: unknown): value is GeometryApi {
  return !!value && typeof (value as GeometryApi).getEntryGeometry === 'function';
}

function read(api: GeometryApi, key: string): { startPx: number; endPx: number } | undefined {
  try {
    const value = api.getEntryGeometry(key) as { startPx?: number; endPx?: number } | undefined;
    if (typeof value?.startPx === 'number' && typeof value.endPx === 'number' &&
        Number.isFinite(value.startPx) && Number.isFinite(value.endPx) &&
        value.startPx >= 0 && value.endPx > value.startPx && value.endPx < 1e9) {
      return { startPx: value.startPx, endPx: value.endPx };
    }
  } catch { /* The host may discard a handle while changing layouts. */ }
}

function discover(scroller: HTMLElement, chatId: string): Set<GeometryApi> {
  const attachment = Object.getOwnPropertyNames(scroller).find(key => key.startsWith('__reactFiber$'));
  const attached = attachment && (scroller as unknown as Record<string, Fiber>)[attachment];
  const candidates = new Set<GeometryApi>();
  if (!attached) return candidates;
  // Resolve the committed owner path before searching nearby siblings.
  const path = [attached];
  while (path.at(-1)?.return && path.length < 160) path.push(path.at(-1)!.return!);
  let fiber = (path.pop()?.stateNode as { current?: Fiber } | undefined)?.current;
  if (!fiber) return candidates;
  const committed = [fiber];
  for (const step of path.reverse()) {
    let child: Fiber | undefined = fiber.child;
    for (let i = 0; child && child !== step && child !== step.alternate && i < 4096; i++) child = child.sibling;
    if (!child || (child !== step && child !== step.alternate)) return candidates;
    fiber = child;
    committed.push(fiber);
  }
  if (committed.some(node => typeof node.memoizedProps?.conversationId === 'string' &&
      node.memoizedProps.conversationId !== chatId)) return candidates;
  const pending = [committed[Math.max(0, committed.length - 26)]!];
  const seen = new Set<Fiber>();
  let visitedHooks = 0;
  const collect = (value: unknown) => { if (isApi(value)) candidates.add(value); };
  while (pending.length) {
    const node = pending.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    if (node.tag === 4 || (typeof node.memoizedProps?.conversationId === 'string' &&
        node.memoizedProps.conversationId !== chatId)) continue;
    const host = node.stateNode;
    if (host instanceof Element && !scroller.contains(host) && !host.contains(scroller)) continue;
    collect(node.memoizedProps?.turnListApi);
    collect(node.ref?.current);
    for (let hook = node.memoizedState, i = 0; hook && 'memoizedState' in hook && i < 400; hook = hook.next, i++) {
      if (++visitedHooks > 50_000) return new Set();
      collect(hook.memoizedState);
      collect((hook.memoizedState as { current?: unknown } | undefined)?.current);
    }
    for (let child = node.child, i = 0; child && i < 4096; child = child.sibling, i++) pending.push(child);
    if (seen.size >= 20_000 || candidates.size > 32 || pending.length > 20_000) return new Set();
  }
  return candidates;
}

export function turnGeometry(chatId: string, key: string): number | undefined {
  const surface = timeline(chatId);
  if (!surface || !isIdentifier(key)) return;
  const { transcript, scroller } = surface;
  const controls = [...transcript.querySelectorAll<HTMLElement>('[data-turn-key]')].flatMap(turn => {
    const id = turn.getAttribute('data-turn-key');
    const box = (turn.querySelector('[data-user-message-bubble]') ?? turn).getBoundingClientRect();
    return isIdentifier(id) && id !== key && box.height > 0 ? [{ id, box }] : [];
  }).slice(0, 3);
  if (!controls.length) return;
  const origin = scroller.getBoundingClientRect().top + scroller.clientTop;
  const results: number[] = [];
  for (const api of discover(scroller, chatId)) {
    if (!controls.some(({ id, box }) => {
      const point = scroller.scrollTop + box.top - origin;
      const range = read(api, id);
      return range && range.endPx > point && range.startPx < point + box.height;
    })) continue;
    const target = read(api, key);
    if (target && !read(api, crypto.randomUUID())) results.push(target.startPx);
  }
  if (results.length === 1) return results[0];
}
