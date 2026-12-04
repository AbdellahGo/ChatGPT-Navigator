import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./native-turn-probe.js', import.meta.url), 'utf8');
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [chat, key, id, neighbor] = [1, 2, 3, 4].map(uuid);

// Only the DOM operations used by this snippet. The browser test separately
// exercises real layout; here the fiber graph and the native handles are controlled.
class Element {
  constructor(attrs, parent) {
    this.attrs = attrs;
    this.parent = parent;
    this.children = [];
    parent?.children.push(this);
  }
  hasAttribute(name) { return Object.hasOwn(this.attrs, name); }
  getAttribute(name) { return this.attrs[name]; }
  matches(selector) {
    if (selector === 'main') return false;
    const [, name, value] = /^\[([^="\]]+)(?:="([^"]+)")?\]$/.exec(selector);
    return this.hasAttribute(name) && (value === undefined || this.attrs[name] === value);
  }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  contains(child) {
    for (let node = child; node; node = node.parent) if (node === this) return true;
    return false;
  }
  getBoundingClientRect() { return { top: 0, bottom: 40, height: 40, left: 0, right: 200 }; }
}

function fixture() {
  const scroller = new Element({ 'data-app-action-timeline-scroll': '' });
  scroller.scrollTop = scroller.clientTop = 0;
  const thread = new Element({ 'data-chatgpt-conversation-selection-target': chat }, scroller);
  let bubble;
  function mount(turnKey) {
    thread.children = [];
    const row = new Element({ 'data-turn-key': turnKey }, thread);
    const unit = new Element({ 'data-accepted-prompt-id': turnKey === key ? id : turnKey }, row);
    bubble = new Element({ 'data-user-message-bubble': '' }, unit);
    return bubble;
  }
  const location = new URL('https://chatgpt.com/c/' + chat);
  const window = new EventTarget();
  const context = vm.createContext({ location, Element, window, self: window, top: window, crypto: globalThis.crypto,
    performance, AbortController, setTimeout, clearTimeout, requestAnimationFrame: f => setTimeout(f, 2),
    cancelAnimationFrame: clearTimeout, innerWidth: 800, innerHeight: 600,
    document: { querySelectorAll: () => [thread], elementFromPoint: () => bubble } });
  vm.runInContext(source, context);
  const trial = context.prepareNativeTurnDiagnostic(location.href, mount(key));
  mount(neighbor);
  const root = { stateNode: {} }, owner = {}, seed = {}, sibling = {};
  root.stateNode.current = root;
  root.child = owner; owner.return = root;
  owner.child = seed; seed.return = owner; seed.stateNode = scroller;
  seed.sibling = sibling; sibling.return = owner;
  scroller.__reactFiber$test = seed;
  const entries = [{ turnKey: key, turn: { messageIds: [id] } }];
  const geometry = turn => turn === key ? { startPx: 900, endPx: 1000 } :
    turn === neighbor ? { startPx: 0, endPx: 70 } : undefined;
  return { trial, scroller, thread, seed, sibling, owner, root, entries, geometry, mount, location };
}

test('diagnosis distinguishes missing fiber, uncommitted attachment, owner, identity and API', () => {
  const f = fixture();
  delete f.scroller.__reactFiber$test;
  assert.equal(f.trial.diagnose().status, 'react-fiber-unavailable');
  f.scroller.__reactFiber$test = {};
  assert.equal(f.trial.diagnose().status, 'committed-owner-unavailable');
  f.scroller.__reactFiber$test = f.seed;
  assert.equal(f.trial.diagnose().status, 'matching-owner-unavailable');
  f.owner.memoizedProps = { conversationId: uuid(7) };
  assert.equal(f.trial.diagnose().status, 'conversation-identity-mismatch');
  f.owner.memoizedProps = { conversationId: chat };
  assert.equal(f.trial.diagnose().status, 'native-list-api-unavailable');
});

test('exact ID, turn key and unique owner are separate requirements for keyed navigation', async () => {
  const f = fixture();
  let calls = 0;
  const api = { scrollToKey(turn, select, options) {
    calls++;
    assert.equal(turn, key);
    assert.equal(options.align, 'top');
    const bubble = f.mount(turn);
    assert.equal(select(bubble.closest('[data-turn-key]')), bubble);
  } };
  const props = f.owner.memoizedProps = { conversationId: chat, turnListApi: api };
  for (const [entries, status] of [[undefined, 'entry-list-unavailable'], [[], 'target-entry-unavailable'],
    [[{ turnKey: neighbor, turn: { messageIds: [id] } }], 'turn-key-mismatch'],
    [[...f.entries, ...f.entries], 'ambiguous-candidates'],
    [[...f.entries, { turnKey: key, turn: { messageIds: [neighbor] } }], 'ambiguous-candidates']]) {
    props.entries = entries;
    assert.equal((await f.trial.jump()).status, status);
    assert.equal(calls, 0);
  }
  props.entries = f.entries;
  const result = await f.trial.jump('scrollToKey');
  assert.equal(result.exactVisible, true);
  assert.equal(calls, 1);
});

test('scroller sibling hook ref can answer geometry with no props or entry array', async () => {
  const f = fixture();
  const keys = [], writes = [];
  const api = { getEntryGeometry(k) { keys.push(k); return f.geometry(k); } };
  f.sibling.memoizedState = { memoizedState: { current: api } };
  f.scroller.scrollTo = ({ top, behavior }) => { writes.push(top); assert.equal(behavior, 'instant'); f.mount(key); };
  const report = f.trial.diagnose();
  assert.equal(report.capabilities.getEntryGeometry, 'ready');
  assert.deepEqual([...report.candidates[0].sources], ['hook-ref']);
  assert.equal(report.counts.geometryReads, 3);
  assert.equal(keys.includes(neighbor), true);
  assert.deepEqual(writes, []);
  const json = JSON.stringify(report);
  for (const value of [chat, id, key, neighbor, 'Synthetic question']) assert.equal(json.includes(value), false);
  const result = await f.trial.jump();
  assert.equal(result.method, 'getEntryGeometry');
  assert.equal(result.exactVisible, true);
  assert.deepEqual(writes, [900]);
  assert.equal(result.nativeCalls, 0);
});

test('ambiguous and unverifiable geometry never move the page', async () => {
  const f = fixture();
  const hook = f.seed.memoizedState = { memoizedState: { getEntryGeometry: f.geometry } };
  f.sibling.memoizedState = { memoizedState: { getEntryGeometry: f.geometry } };
  assert.equal((await f.trial.jump()).status, 'ambiguous-candidates');
  delete f.sibling.memoizedState;
  for (const fn of [() => ({}), () => ({ startPx: 0, endPx: 20 }), () => { throw Error('private error'); },
    k => k === neighbor ? { startPx: 800, endPx: 840 } : f.geometry(k)]) {
    hook.memoizedState.getEntryGeometry = fn;
    const result = await f.trial.jump('getEntryGeometry');
    assert.equal(result.status, 'geometry-unverified');
    assert.equal(result.viewportWrites, 0);
    assert.equal(JSON.stringify(result).includes('private error'), false);
  }
});

test('a route-bound ref can navigate by message ID; an unrelated handle cannot borrow its entries', async () => {
  const f = fixture();
  let calls = 0;
  f.seed.ref = { current: { scrollToMessage(value) { assert.equal(value, id); calls++; f.mount(key); } } };
  f.sibling.memoizedProps = { conversationId: chat, entries: f.entries };
  assert.equal((await f.trial.jump('scrollToMessage')).status, 'matching-owner-unavailable');
  assert.equal(calls, 0);
  f.owner.memoizedProps = { conversationId: chat, entries: f.entries };
  assert.equal((await f.trial.jump('scrollToMessage')).exactVisible, true);
  assert.equal(calls, 1);
});

test('stale alternate on the DOM attachment resolves to committed children only', () => {
  const f = fixture();
  const stale = { alternate: f.seed, return: { alternate: f.owner, return: { stateNode: f.root.stateNode } },
    memoizedState: { memoizedState: { getEntryGeometry() { throw Error('stale'); } } } };
  f.scroller.__reactFiber$test = stale;
  f.seed.memoizedState = { memoizedState: { getEntryGeometry: f.geometry } };
  assert.equal(f.trial.diagnose().capabilities.getEntryGeometry, 'ready');
});

test('conversation, entry list and handle can be on separate levels of the same owner chain', async () => {
  const f = fixture();
  f.root.memoizedProps = { conversationId: chat };
  f.owner.memoizedProps = { entries: f.entries };
  f.seed.memoizedState = { memoizedState: { scrollToMessage() { f.mount(key); } } };
  const result = await f.trial.run();
  assert.equal(result.atCapture.status, 'react-fiber-unavailable');
  assert.equal(result.discovery.capabilities.scrollToMessage, 'ready');
  assert.equal(result.discovery.attachments.scroller, 'committed');
  assert.equal(result.exactVisible, true);
});

test('route switch, foreign hooks and inspection limits fail closed', async () => {
  const f = fixture();
  let reads = 0;
  f.sibling.memoizedProps = { conversationId: uuid(5) };
  f.sibling.memoizedState = { memoizedState: { getEntryGeometry() { reads++; } } };
  f.trial.diagnose();
  assert.equal(reads, 0);
  f.seed.memoizedState = { memoizedState: { getEntryGeometry() { reads++; } } };
  f.seed.memoizedState.next = f.seed.memoizedState;
  assert.equal((await f.trial.jump()).status, 'discovery-limit');
  assert.equal(reads, 0);
  f.location.pathname = '/c/' + neighbor;
  assert.equal((await f.trial.jump()).status, 'route-or-timeline-changed');
});
