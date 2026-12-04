// DevTools Snippet for a user-designated synthetic chat. Loading it performs no action.
// Capture the original user bubble in Elements ($0) before scrolling it out of the DOM.
var prepareNativeTurnDiagnostic = (expectedUrl, selected) => {
  // Read only the active timeline's React attachment, owner links, named API slots
  // and entry IDs. Only the plain report leaves the diagnostic interface.
  function inspectTurnCapabilities(thread, chat, key, id) {
    const methods = ['getEntryGeometry', 'scrollToKey', 'scrollToMessage'];
    const scroller = thread.closest('[data-app-action-timeline-scroll]');
    const mountedTurns = [...thread.querySelectorAll('[data-turn-key]')];
    const turnCounts = new Map();
    for (const row of mountedTurns) {
      const value = row.getAttribute('data-turn-key');
      turnCounts.set(value, (turnCounts.get(value) ?? 0) + 1);
    }
    const control = mountedTurns.find(row => {
      const value = row.getAttribute('data-turn-key');
      return value && value !== key && turnCounts.get(value) === 1 && row.querySelector('[data-user-message-bubble]');
    });
    const report = { status: 'unavailable', capabilities: {}, candidates: [], attachments: {},
      counts: { mountedTurns: mountedTurns.length, mountedQuestions: thread.querySelectorAll('[data-user-message-bubble]').length,
        attachments: 0, committedSeeds: 0, fibers: 0, hooks: 0, owners: 0, foreignOwners: 0,
        entryLists: 0, geometryReads: 0 }, limited: false };
    const counts = report.counts;
    const paths = [];
    // React can leave the host expando pointing to the alternate. Follow the
    // committed root down the matching child links before inspecting any props.
    for (const [label, element] of Object.entries({ scroller, thread, bubble: thread.querySelector('[data-user-message-bubble]') })) {
      report.attachments[label] = 'element-unavailable';
      if (!element) continue;
      report.attachments[label] = 'no-fiber';
      for (const prop of Object.getOwnPropertyNames(element).filter(k => k.startsWith('__reactFiber$'))) {
        counts.attachments++;
        if (report.attachments[label] !== 'committed') report.attachments[label] = 'commit-unresolved';
        const path = [];
        let fiber = element[prop];
        while (fiber && path.length < 160) { path.push(fiber); fiber = fiber.return; }
        if (fiber) { report.limited = true; continue; }
        let live = path.pop()?.stateNode?.current;
        if (!live) continue;
        const committed = [live];
        for (const old of path.reverse()) {
          let child = live.child;
          let skipped = 0;
          while (child && child !== old && child !== old.alternate && skipped++ < 4096) child = child.sibling;
          if (skipped > 4096) report.limited = true;
          if (!child || skipped > 4096) break;
          committed.push(child);
          live = child;
        }
        if (committed.length === path.length + 1) {
          report.attachments[label] = 'committed';
          counts.committedSeeds++;
          paths.push(committed);
        }
      }
    }
    const handles = new Map(), bindings = new Map(), inspected = new Set();
    function record(object, source, owner) {
      if (!object || !methods.some(m => typeof object[m] === 'function')) return;
      if (!handles.has(object)) handles.set(object, { sources: new Set(), owners: new Set() });
      const handle = handles.get(object);
      handle.sources.add(source);
      if (owner) handle.owners.add(owner);
    }
    // A branch carrying a different conversation identity is ineligible, even
    // if it happens to contain a method with the same name.
    function inspect(fiber, inherited) {
      const props = fiber.memoizedProps;
      if (typeof props?.conversationId === 'string' && props.conversationId !== chat) {
        if (!inspected.has(fiber)) counts.foreignOwners++;
        inspected.add(fiber);
        return false;
      }
      let owner = inherited;
      if (props?.conversationId === chat || inherited) {
        if (!inherited || Array.isArray(props?.entries)) owner = props;
      }
      if (inspected.has(fiber)) return owner;
      inspected.add(fiber);
      counts.fibers++;
      if (props?.conversationId === chat) counts.owners++;
      if (owner && Array.isArray(owner.entries)) bindings.set(owner.entries, owner);
      record(props?.turnListApi, 'props', owner);
      record(fiber.ref?.current, 'fiber-ref', owner);
      record(props?.ref?.current, 'props-ref', owner);
      let hook = fiber.memoizedState;
      for (let i = 0; hook && typeof hook === 'object' && 'memoizedState' in hook; i++) {
        if (i >= 256 || counts.hooks >= 40000) { report.limited = true; break; }
        counts.hooks++;
        const value = hook.memoizedState;
        record(value, 'hook-state', owner);
        record(value?.current, 'hook-ref', owner);
        hook = hook.next;
      }
      return owner;
    }
    // Look beside as well as above the scroller. Bound the subtree to its nearby
    // owner chain and prune unrelated DOM hosts, other timelines and portals.
    const expanded = new Set();
    const main = scroller.closest('main');
    for (const path of paths) {
      let owner;
      const boundary = Math.max(0, path.length - 26, main ? path.findIndex(f => f.stateNode === main) : -1);
      for (const [index, fiber] of path.entries()) {
        const inherited = owner;
        owner = inspect(fiber, inherited);
        if (owner === false) break;
        if (index !== boundary) continue;
        const pending = [[fiber, inherited]];
        while (pending.length && !report.limited) {
          const [node, parent] = pending.pop();
          if (expanded.has(node)) continue;
          expanded.add(node);
          if (expanded.size > 20000 || handles.size > 32) { report.limited = true; break; }
          const host = node.stateNode;
          if (node.tag === 4 || (host instanceof Element && !scroller.contains(host) && !host.contains(scroller)) ||
              (host instanceof Element && host !== thread && host.hasAttribute('data-chatgpt-conversation-selection-target'))) continue;
          const binding = inspect(node, parent);
          if (binding === false) continue;
          for (let child = node.child, width = 0; child; child = child.sibling) {
            if (++width > 4096 || pending.length >= 20000) { report.limited = true; break; }
            pending.push([child, binding]);
          }
        }
      }
    }
    counts.entryLists = bindings.size;
    const verified = {};
    const diagnostics = new Map();
    function entryStatus(entries) {
      if (diagnostics.has(entries)) return diagnostics.get(entries);
      if (entries.length > 20000) return 'entry-limit';
      const matches = entries.filter(entry => Array.isArray(entry?.turn?.messageIds) && entry.turn.messageIds.includes(id));
      let status = 'ready';
      if (!matches.length) status = 'target-entry-unavailable';
      else if (matches.length > 1 || entries.filter(entry => entry?.turnKey === key).length > 1) status = 'ambiguous-candidates';
      else if (matches[0].turnKey !== key) status = 'turn-key-mismatch';
      diagnostics.set(entries, status);
      return status;
    }
    // Geometry is tested independently of entries and navigation. Check the
    // control row and an absent random key to reject generic/default ranges.
    const unusedKey = typeof crypto.randomUUID === 'function' ? crypto.randomUUID()
      : 'absent-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
    function geometry(api, targetKey) {
      counts.geometryReads++;
      try {
        const g = api.getEntryGeometry(targetKey);
        if (g == null) return { status: 'absent' };
        return Number.isFinite(g.startPx) && Number.isFinite(g.endPx) && g.startPx >= 0 && g.endPx > g.startPx
          ? { status: 'valid', start: g.startPx, end: g.endPx } : { status: 'invalid' };
      } catch { return { status: 'threw' }; }
    }
    const candidates = [...handles].map(([api, info]) => {
      const slots = methods.filter(m => typeof api[m] === 'function');
      const details = { sources: [...info.sources], methods: slots };
      const lists = new Set([...info.owners].map(o => o.entries).filter(Array.isArray));
      details.binding = lists.size > 1 ? 'ambiguous-candidates' : lists.size ? entryStatus([...lists][0])
        : info.owners.size ? 'entry-list-unavailable' : 'matching-owner-unavailable';
      let top;
      if (slots.includes('getEntryGeometry') && !report.limited) {
        const target = geometry(api, key);
        const known = control ? geometry(api, control.getAttribute('data-turn-key')) : { status: 'no-control' };
        const negative = geometry(api, unusedKey);
        details.geometry = { target: target.status, mountedControl: known.status, unknownControl: negative.status };
        const shellRect = control?.getBoundingClientRect();
        const rect = shellRect?.height ? shellRect : control?.querySelector('[data-user-message-bubble]').getBoundingClientRect();
        const observed = rect && scroller.scrollTop + rect.top - scroller.getBoundingClientRect().top - scroller.clientTop;
        const consistent = known.status === 'valid' && rect?.height > 0 && Number.isFinite(observed) &&
          known.end > observed && known.start < observed + rect.height;
        details.geometry.coordinateCheck = Boolean(consistent);
        if (target.status === 'valid' && consistent && negative.status === 'absent' &&
            (target.start !== known.start || target.end !== known.end)) top = target.start;
      }
      report.candidates.push(details);
      return { api, details, top };
    });
    const general = report.limited ? 'discovery-limit' : !counts.attachments ? 'react-fiber-unavailable'
      : !counts.committedSeeds ? 'committed-owner-unavailable'
      : !counts.owners && counts.foreignOwners && !handles.size ? 'conversation-identity-mismatch'
      : !counts.owners && !handles.size ? 'matching-owner-unavailable' : 'native-list-api-unavailable';
    for (const method of methods) {
      const available = candidates.filter(c => c.details.methods.includes(method));
      const eligible = available.filter(c => method === 'getEntryGeometry' ? c.top !== undefined : c.details.binding === 'ready');
      let status;
      if (report.limited || !available.length) status = general;
      else if (eligible.length > 1 || (method !== 'getEntryGeometry' &&
        available.some(c => c.details.binding === 'ambiguous-candidates'))) status = 'ambiguous-candidates';
      else if (eligible.length === 1) { status = 'ready'; verified[method] = eligible[0]; }
      else if (method === 'getEntryGeometry') status = 'geometry-unverified';
      else status = [...new Set(available.map(c => c.details.binding))].join('/');
      report.capabilities[method] = status;
    }
    const reasons = new Set(methods.filter(m => candidates.some(c => c.details.methods.includes(m)))
      .map(m => report.capabilities[m]));
    report.status = methods.some(m => verified[m]) ? 'ready'
      : reasons.size === 1 ? [...reasons][0] : reasons.size ? 'multiple-discovery-failures' : general;
    return { report, verified };
  }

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

  function discover() {
    const thread = scope();
    if (!thread) return { report: { status: 'route-or-timeline-changed' }, verified: {} };
    try { return inspectTurnCapabilities(thread, chat, key, id); }
    catch { return { report: { status: 'discovery-read-failed' }, verified: {} }; }
  }

  let active;
  async function jump(method = 'auto') {
    if (active) return { status: 'busy' };
    const started = performance.now();
    const before = state().status;
    if (before !== 'unmounted') return { status: before, nativeCalls: 0 };
    const { report, verified } = discover();
    if (method === 'auto') method = ['getEntryGeometry', 'scrollToKey', 'scrollToMessage'].find(m => verified[m]);
    const candidate = Object.hasOwn(verified, method) ? verified[method] : null;
    if (!candidate || state().status !== 'unmounted') return {
      status: candidate ? 'target-or-route-changed' : report.capabilities?.[method] ?? report.status,
      initiallyUnmounted: true, nativeCalls: 0, viewportWrites: 0, discovery: report,
    };
    const { api } = candidate;
    const counts = { method, nativeCalls: method === 'getEntryGeometry' ? 0 : 1,
      viewportWrites: method === 'getEntryGeometry' ? 1 : 0 };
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
      let pending;
      if (method === 'getEntryGeometry') {
        scope().closest('[data-app-action-timeline-scroll]').scrollTo({ top: candidate.top, behavior: 'instant' });
      } else if (method === 'scrollToMessage') {
        pending = api.scrollToMessage(id);
      } else {
        pending = api.scrollToKey(key, row => {
          if (controller.signal.aborted || !scope()?.contains(row)) return row;
          const unit = row.matches(promptSelector) ? row : row.querySelector(promptSelector);
          return unit?.querySelector(bubble) ?? row;
        }, { align: 'top', signal: controller.signal });
      }
      Promise.resolve(pending).catch(() => {
        if (!controller.signal.aborted) stop('native-call-rejected');
      });
      const result = await verified;
      return { status: result, initiallyUnmounted: true, exactVisible: result === 'visible',
        ...counts, discovery: report, elapsedMs: Math.round(performance.now() - started) };
    } catch {
      return { status: 'command-threw', ...counts, discovery: report };
    } finally {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      controller.abort();
      active = undefined;
    }
  }
  const atCapture = discover().report;
  return { state, diagnose: () => discover().report, jump,
    async run() { return { atCapture, ...(await jump()) }; },
    cancel() { active?.(); } };
};
