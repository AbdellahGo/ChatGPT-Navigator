// DevTools Snippet for a user-designated synthetic chat. Loading it performs no action.
// Capture the original user bubble in Elements ($0) before scrolling it out of the DOM.
const prepareTurnTrial = (expectedUrl, selected) => {
  const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  const chat = location.pathname.split('/')[2];
  if (self !== top || !uuid.test(chat) || expectedUrl !== location.href ||
      expectedUrl !== 'https://chatgpt.com/c/' + chat) throw Error('Wrong test route');
  const scope = () => {
    if (location.href !== expectedUrl) return null;
    const roots = document.querySelectorAll(
      '[data-app-action-timeline-scroll][role="region"] [data-chatgpt-conversation-selection-target="' + chat + '"]');
    return roots.length === 1 ? roots[0] : null;
  };
  const bubble = '[data-user-message-bubble]';
  const turn = '[data-turn-key]';
  const prompt = '[data-accepted-prompt-id]';
  const selectedBubble = selected?.closest(bubble);
  if (!selectedBubble || !scope()?.contains(selectedBubble)) throw Error('Select an original user bubble');
  const key = selectedBubble.closest(turn)?.getAttribute('data-turn-key');
  const id = selectedBubble.closest(prompt)?.getAttribute('data-accepted-prompt-id');
  if (!uuid.test(id) || !uuid.test(key)) throw Error('Unsupported target identity');
  const turnSelector = '[data-turn-key="' + key + '"]';
  const promptSelector = '[data-accepted-prompt-id="' + id + '"]';
  function state() {
    const root = scope();
    if (!root) return { status: 'route-or-timeline-changed' };
    const shells = root.querySelectorAll(turnSelector);
    const units = root.querySelectorAll(promptSelector);
    if (!shells.length && !units.length) return { status: 'unmounted' };
    const matches = units.length === 1 ? units[0].querySelectorAll(bubble) : [];
    if (shells.length !== 1 || matches.length !== 1 || matches[0].closest(turn) !== shells[0])
      return { status: 'incomplete-or-ambiguous' };
    const element = matches[0];
    const area = root.closest('[data-app-action-timeline-scroll]').getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, area.left, rect.left), right = Math.min(innerWidth, area.right, rect.right);
    const upper = Math.max(0, area.top, rect.top), lower = Math.min(innerHeight, area.bottom, rect.bottom);
    const visible = right > left && lower > upper && element.contains(
      document.elementFromPoint((left + right) / 2, (upper + lower) / 2));
    return { status: visible ? 'visible' : 'mounted' };
  }
  if (state().status !== 'visible') throw Error('Capture a unique visible original prompt');

  // Start at a currently mounted row. Inspect its owner chain only. The root's
  // current pointer distinguishes committed React props from a stale alternate.
  function list() {
    const row = scope()?.querySelector(bubble);
    if (!row) return null;
    const property = Object.getOwnPropertyNames(row).find(name => name.startsWith('__reactFiber$'));
    if (!property) return null;
    const matches = new Set();
    for (const seed of [row[property], row[property]?.alternate]) {
      const candidates = [];
      let node = seed;
      for (let depth = 0; node && depth < 128; depth++, node = node.return) {
        const props = node.memoizedProps;
        if (props?.conversationId === chat && typeof props.turnListApi?.scrollToKey === 'function' &&
            Array.isArray(props.entries)) candidates.push(props);
        if (!node.return && node.stateNode?.current === node)
          for (const candidate of candidates) matches.add(candidate);
      }
    }
    if (matches.size !== 1) return null;
    const [props] = matches;
    if (props.entries.length > 20000) return null;
    const entries = props.entries.filter(entry => Array.isArray(entry?.turn?.messageIds) &&
      entry.turn.messageIds.includes(id));
    return entries.length === 1 && entries[0].turnKey === key ? props.turnListApi : null;
  }

  let active;
  async function jump() {
    if (active) return { status: 'busy' };
    const started = performance.now();
    const before = state().status;
    if (before !== 'unmounted') return { status: before, nativeCalls: 0 };
    const api = list();
    if (!api) return { status: 'list-or-entry-unavailable', nativeCalls: 0 };
    const controller = new AbortController();
    let status = 'timeout';
    const stop = reason => { status = reason; controller.abort(); };
    active = () => stop('cancelled');
    const timeout = setTimeout(() => stop('timeout'), 3500);
    const keydown = event => { if (event.key === 'Escape') stop('cancelled'); };
    const options = { capture: true, signal: controller.signal };
    window.addEventListener('keydown', keydown, options);
    window.addEventListener('pagehide', () => stop('route-or-timeline-changed'), options);
    window.addEventListener('wheel', () => stop('cancelled'), { ...options, passive: true });
    let frame;
    try {
      const verified = new Promise(resolve => {
        let visibleFrames = 0;
        const check = () => {
          const current = state().status;
          if (current === 'route-or-timeline-changed') return stop(current);
          visibleFrames = current === 'visible' ? visibleFrames + 1 : 0;
          if (visibleFrames >= 2) return resolve('visible');
          frame = requestAnimationFrame(check);
        };
        controller.signal.addEventListener('abort', () => resolve(status), { once: true });
        frame = requestAnimationFrame(check);
      });
      Promise.resolve(api.scrollToKey(key, row => {
        if (controller.signal.aborted || !scope()?.contains(row)) return row;
        const unit = row.matches(promptSelector) ? row : row.querySelector(promptSelector);
        return unit?.querySelector(bubble) ?? row;
      }, { align: 'top', signal: controller.signal })).catch(() => {
        if (!controller.signal.aborted) stop('native-call-rejected');
      });
      const result = await verified;
      return { status: result, initiallyUnmounted: true, exactVisible: result === 'visible',
        nativeCalls: 1, elapsedMs: Math.round(performance.now() - started) };
    } catch {
      return { status: 'native-call-threw', nativeCalls: 1 };
    } finally {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      controller.abort();
      active = undefined;
    }
  }
  return { state, jump, cancel() { active?.(); } };
};
