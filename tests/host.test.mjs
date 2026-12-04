import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { parsePage, mergePage, HistoryPages } = require('../.build/compiled/page/history.js');
const { MessageIndex } = require('../.build/compiled/content/message-index.js');
const bundle = readFileSync(new URL('../dist/page.js', import.meta.url), 'utf8');
const route = 'https://chatgpt.com/c/thread';
const prompt = (id, text) => ({ id, author: { role: 'user' }, content: { parts: [text, { asset_pointer: 'private-file' }] } });

test('active branch, hidden users and assistant messages are filtered before buffering', () => {
  const tree = { mapping: {
    root: { message: prompt('first', 'First') },
    alt: { parent: 'root', message: prompt('alt', 'Inactive branch') },
    answer: { parent: 'root', message: { ...prompt('answer', 'Private assistant'), author: { role: 'assistant' } } },
    last: { parent: 'answer', message: prompt('last', 'Last') },
  }, current_node: 'last' };
  assert.deepEqual(parsePage(tree)?.prompts, [{ id: 'first', text: 'First' }, { id: 'last', text: 'Last' }]);
  assert.deepEqual(parsePage({ messages: [{ ...prompt('hidden', 'Hidden'), metadata: { is_visually_hidden_from_conversation: true } }] })?.prompts, []);
  tree.mapping.root.parent = 'last';
  assert.equal(parsePage(tree), undefined);
  const page = parsePage({ messages: [prompt('first', 'First'), prompt('last', 'Last')], page_info: { has_previous_page: false } });
  assert.deepEqual(mergePage({ prompts: [{ id: 'last', text: 'Last' }], complete: false }, page, false).prompts, page.prompts);
});

test('production observer opens no connection of its own and passes through non-current and third-party requests', async () => {
  const document = new EventTarget();
  document.querySelectorAll = () => [];
  const window = new EventTarget();
  Object.assign(window, { top: window });
  const location = new URL(route);
  const calls = [];
  let releases;
  const nativeFetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    calls.push({ url: url.href, init });
    if (url.pathname.endsWith('/slow')) await new Promise(resolve => { releases = resolve; });
    return Response.json({ messages: [prompt(url.pathname.includes('other') ? 'other' : 'shown', 'Example')],
      page_info: { has_previous_page: false } });
  };
  window.fetch = nativeFetch;
  vm.runInNewContext(bundle, { window, document, location, CustomEvent, URL, Request, TextDecoder, Intl });
  function send(command, url = route) {
    let reply;
    const receive = event => { reply = event.detail.result; };
    document.addEventListener('cgn:v2:reply', receive, { once: true });
    document.dispatchEvent(new CustomEvent('cgn:v2:request', { detail: { command, url, nonce: 'one' } }));
    document.removeEventListener('cgn:v2:reply', receive);
    return reply;
  }
  assert.equal(send('arm', 'https://chatgpt.com/c/other'), undefined);
  assert.equal(send('arm'), true);
  assert.equal(send('history').prompts.length, 0);
  assert.deepEqual(calls, []);
  const older = '/backend-api/conversations/thread/messages?before=cursor&num_turns=5';
  const offsite = 'https://foreign.invalid/backend-api/conversations/thread/messages?num_turns=5';
  await window.fetch(offsite);
  await window.fetch('/backend-api/conversations/other/messages?num_turns=5');
  await window.fetch(older, { method: 'POST' });
  await window.fetch('/api/auth/session');
  await delay(20);
  assert.equal(send('history').prompts.length, 0);
  assert.equal(calls[0].url, offsite);
  assert.equal(new URL(calls[1].url).searchParams.get('num_turns'), '5');
  assert.equal(new URL(calls[2].url).searchParams.get('num_turns'), '5');
  assert.equal(new URL(calls[3].url).pathname, '/api/auth/session');
  const original = await window.fetch(older);
  assert.equal((await original.json()).messages[0].id, 'shown');
  await delay(30);
  assert.equal(send('history').prompts[0].id, 'shown');
  assert.equal(send('history').actualComplete, false);
  assert.equal(new URL(calls[4].url).searchParams.get('num_turns'), '100');
  send('disarm');
  await window.fetch(older);
  assert.equal(new URL(calls[5].url).searchParams.get('num_turns'), '5');
  await window.fetch('/backend-api/conversations/thread');
  await delay(20);
  assert.equal(send('history').actualComplete, true);
  location.pathname = '/c/slow';
  const pending = window.fetch('/backend-api/conversations/slow');
  location.pathname = '/c/other';
  assert.equal(send('history', location.href).prompts.length, 0);
  releases();
  await pending;
  await delay(20);
  assert.equal(send('history', location.href).prompts.length, 0);
  assert.equal(calls.length, 8);
});

test('pagination follows cursors when initial and older responses finish out of order', () => {
  const store = new HistoryPages();
  const initial = store.begin(true);
  const old = store.begin(false, 'old');
  const middle = store.begin(false, 'middle');
  store.finish(old, { prompts: [{ id: 'one', text: '1' }], older: false, replaces: false });
  assert.equal(store.snapshot().complete, false);
  store.finish(initial, { prompts: [{ id: 'three', text: '3' }], older: true, previousCursor: 'middle', replaces: false });
  assert.equal(store.snapshot().complete, false);
  store.finish(middle, { prompts: [{ id: 'two', text: '2' }], older: true, previousCursor: 'old', replaces: false });
  assert.equal(store.snapshot().complete, true);
  assert.deepEqual(store.snapshot().prompts.map(p => p.id), ['one', 'two', 'three']);
  const retry = store.begin(false, 'old');
  store.finish(retry);
  assert.equal(store.snapshot().complete, false);
  assert.equal(store.finish(old, { prompts: [], older: false, replaces: false }), false);
  const replacement = store.begin(true);
  store.finish(replacement, { prompts: [{ id: 'branch', text: 'new branch' }], older: false, replaces: true });
  assert.deepEqual(store.snapshot().prompts.map(p => p.id), ['branch']);
  assert.equal(store.finish(middle, { prompts: [], older: false, replaces: false }), false);
});

test('partial pages keep earlier prompts; authoritative history removes stale rows and replaces edited text', () => {
  const index = new MessageIndex();
  index.mergeHistory({ prompts: [{ id: 'one', text: 'old text', turnId: 'native-one' }, { id: 'older', text: 'older' }],
    complete: false }, 'thread');
  index.mergeHistory({ prompts: [{ id: 'one', text: 'edited' }], complete: false }, 'thread');
  assert.equal(index.snapshot().length, 2);
  assert.equal(index.snapshot().find(row => row.messageId === 'one').turnId, 'native-one');
  const old = index.snapshot();
  index.mergeHistory({ prompts: [{ id: 'one', text: 'edited' }], complete: true, authoritative: true }, 'thread');
  index.restore(old, 'thread');
  assert.deepEqual(index.snapshot().map(row => row.text), ['edited']);
});

test('the production query finds and revalidates a sibling hook without a committed root pointer', async () => {
  const document = new EventTarget();
  const window = new EventTarget();
  window.top = window;
  window.fetch = () => { throw Error('A geometry request must not fetch'); };
  class Element {
    contains(other) { return other === this; }
    getBoundingClientRect() { return { top: 0, height: 75 }; }
  }
  const scroller = new Element();
  scroller.scrollTop = scroller.clientTop = 0;
  const transcript = new Element();
  transcript.getAttribute = () => 'thread';
  transcript.closest = () => scroller;
  const row = new Element();
  row.getAttribute = () => 'mounted';
  row.querySelector = () => null;
  transcript.querySelectorAll = () => [row];
  document.querySelectorAll = () => [transcript];
  const root = { stateNode: {} };
  const owner = { return: root, memoizedProps: { conversationId: 'thread', entries: [
    { turnKey: 'unmounted', turn: { messageIds: ['prompt-id'] } },
  ] } };
  root.child = owner;
  owner.child = { return: owner, stateNode: scroller };
  scroller.__reactFiber$test = owner.child;
  const handle = { getEntryGeometry(key) {
    if (key === 'mounted') return { startPx: 0, endPx: 80 };
    if (key === 'unmounted') return { startPx: 900, endPx: 1100 };
  } };
  const sibling = { return: owner, memoizedState: { memoizedState: { current: handle } } };
  owner.child.sibling = sibling;
  vm.runInNewContext(bundle, { window, document, location: new URL(route), Element, crypto, URL, CustomEvent, Intl, performance, setTimeout });
  const get = (detail = { promptId: 'prompt-id' }) => new Promise(resolve => {
    document.addEventListener('cgn:v2:reply', e => resolve(e.detail.result), { once: true });
    document.dispatchEvent(new CustomEvent('cgn:v2:request', {
      detail: { command: 'geometry', url: route, nonce: 'one', ...detail },
    }));
  });
  assert.equal((await get())?.startPx, 900);
  assert.equal(await get({ promptId: 'unmounted' }), undefined);
  assert.equal(await get({ promptId: 'prompt-id', key: 'conflict' }), undefined);
  sibling.memoizedState.memoizedState.current = undefined;
  assert.equal(await get(), undefined);
  sibling.memoizedState.memoizedState.current = handle;
  sibling.memoizedProps = { conversationId: 'other' };
  assert.equal(await get(), undefined);
  delete sibling.memoizedProps;
  sibling.sibling = { return: owner, memoizedState: { memoizedState: { ...handle } } };
  assert.equal(await get(), undefined);
});
