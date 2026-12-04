import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionCache } from '../.build/compiled/storage/session-cache.js';
import { CACHE_TEXT_LIMIT, CACHE_TTL, parseCacheSnapshot } from '../.build/compiled/security/session-cache.js';
import { CHANNEL, parseRequest } from '../.build/compiled/security/protocol.js';

const route = { id: 'fixture', url: 'https://chatgpt.com/c/fixture' };
const other = { id: 'other', url: 'https://chatgpt.com/c/other' };
const key = 'conversation-cache:1:fixture';
const prompt = (id, order, chat = route) => ({
  key: chat.id + ':message:' + id, messageId: id, turnId: 'turn-' + id,
  order, text: 'Prompt ' + id, position: { top: order * 20, extent: 1000 },
});
const first = prompt('first', 1);
const second = prompt('second', 2);
const snapshot = (rows = [first, second], coverage = 'traversed') => ({ rows, coverage, virtualized: true });

function harness(initial = {}) {
  const contents = structuredClone(initial);
  let now = 1000000000;
  const area = {
    reject: false,
    async get(key) {
      return structuredClone(key === null ? contents : { [key]: contents[key] });
    },
    async set(items) {
      if (this.reject) throw new Error('QUOTA_BYTES');
      Object.assign(contents, structuredClone(items));
    },
    async remove(keys) { for (const key of [keys].flat()) delete contents[key]; },
  };
  const cache = new SessionCache(area, () => now);
  const access = (tab, action) => cache.serialize(() => cache.access(tab, action));
  const open = (tab = 1, chat = route) => access(tab, { action: 'cache-read', url: chat.url });
  const save = (lease, data, sequence = 1, tab = 1, chat = route) =>
    access(tab, { action: 'cache-write', url: chat.url, lease, sequence, snapshot: data });
  const clear = (tab = 1, chat = route) => access(tab, { action: 'cache-clear', url: chat.url });
  const remove = (tab) => cache.serialize(() => cache.remove(tab));
  return { area, contents, open, save, clear, remove, advance: (elapsed) => { now += elapsed; } };
}

test('session cache validates canonical routes, exact stable keys, ordering, and bounded text and geometry', () => {
  const valid = { action: 'cache-write', url: route.url, lease: 'lease-1', sequence: 1, snapshot: snapshot() };
  const parse = (payload) => parseRequest({ channel: CHANNEL, ...payload });
  assert.deepEqual(parse({ ...valid, tabId: 903 }), valid);
  assert.equal(parse({ ...valid, url: route.url + '?query=1' }), undefined);
  assert.equal(parse({ ...valid, url: 'https://unrelated.test/c/fixture' }), undefined);
  assert.equal(parse({ ...valid, sequence: Infinity }), undefined);
  for (const rows of [[second, first], [first, first], [prompt('first', 1, other)], [{ ...first, order: NaN }],
    [{ ...first, turnId: '<bad-id>' }], [{ ...first, text: 'x'.repeat(CACHE_TEXT_LIMIT + 1) }],
    [{ ...first, position: { top: -1, extent: 10 } }]]) {
    assert.equal(parseCacheSnapshot(snapshot(rows), route), undefined);
  }
  const raw = { ...first, element: '<p>Fixture node</p>', range: {}, assistant: 'Fixture response' };
  assert.deepEqual(parseCacheSnapshot(snapshot([raw]), route), snapshot([first]));
  const long = Array.from({ length: 10 }, (_, order) => ({
    ...prompt(String(order), order), text: '界'.repeat(CACHE_TEXT_LIMIT),
  }));
  assert.equal(parseCacheSnapshot(snapshot(long), route), undefined);
});

test('cache scopes reads and writes by tab and route and prunes expired records and closed tabs', async () => {
  const { open, save, remove, advance, contents } = harness();
  const one = await open();
  assert.equal((await save(one.lease, snapshot())).status, 'ok');
  const two = await open(2);
  assert.equal(two.data, undefined);
  assert.equal((await save(one.lease, snapshot(), 1, 2)).status, 'stale');
  assert.equal((await save(two.lease, snapshot(), 1, 2)).status, 'ok');
  const different = await open(1, other);
  assert.equal(different.data, undefined);
  assert.equal((await save(different.lease, snapshot([prompt('third', 3, other)]), 1, 1, other)).status, 'ok');
  await remove(2);
  assert.deepEqual(Object.keys(contents).sort(), [key, 'conversation-cache:1:other']);
  advance(CACHE_TTL - 1);
  const retained = await open();
  assert.deepEqual(retained.data.snapshot, snapshot());
  await save(retained.lease, snapshot()); // An identical write does not renew the lifetime.
  advance(1);
  assert.equal((await open()).data, undefined);
  assert.equal(contents[key].data, undefined);
  assert.equal(contents['conversation-cache:1:other'], undefined);
});

test('stale writer leases and sequences cannot replace newer records or recreate cleared data', async () => {
  const { open, save, clear, remove, contents } = harness();
  const earlier = await open();
  const active = await open();
  assert.notEqual(active.lease, earlier.lease);
  const newest = snapshot([first]);
  const responses = await Promise.all([save(active.lease, newest, 4), save(active.lease, snapshot(), 3),
    save(earlier.lease, snapshot(), 99)]);
  assert.deepEqual(responses.map(({ status }) => status), ['ok', 'stale', 'stale']);
  assert.deepEqual(contents[key].data.snapshot, newest);
  assert.equal((await clear()).status, 'ok');
  assert.equal((await save(active.lease, newest, 5)).status, 'stale');
  const fresh = await open();
  await save(fresh.lease, newest);
  await remove();
  assert.equal((await save(fresh.lease, newest, 2)).status, 'stale');
  assert.deepEqual(contents, {});
});

test('failed writes preserve the previous complete cache, and partial scans supplement useful discoveries', async () => {
  const { open, save, area, contents } = harness();
  const { lease } = await open();
  await save(lease, snapshot());
  area.reject = true;
  assert.deepEqual(await save(lease, snapshot([first]), 2), { status: 'quota' });
  assert.deepEqual(contents[key].data.snapshot, snapshot());
  const readOnly = await open();
  assert.equal(readOnly.status, 'quota');
  assert.deepEqual(readOnly.data.snapshot, snapshot());
  assert.equal(readOnly.lease, undefined);
  area.reject = false;
  assert.equal((await save(lease, snapshot([first], 'partial'), 3)).info.coverage, 'traversed');
  assert.deepEqual(contents[key].data.snapshot, snapshot());
  const third = prompt('third', 3);
  assert.equal((await save(lease, snapshot([first, third], 'partial'), 4)).info.coverage, 'partial');
  assert.deepEqual(contents[key].data.snapshot, snapshot([first, second, third], 'partial'));
  await save(lease, snapshot([first, third]), 5);
  assert.deepEqual(contents[key].data.snapshot, snapshot([first, third]));
});

test('byte limits reject an oversized cache update while retaining the other records', async () => {
  const { open, save, contents } = harness();
  for (let tab = 1; tab <= 4; tab += 1) {
    const { lease } = await open(tab);
    const rows = Array.from({ length: 5 }, (_, order) => ({
      ...prompt('chunk-' + order, order), text: '界'.repeat(CACHE_TEXT_LIMIT),
    }));
    const result = await save(lease, snapshot(rows), 1, tab);
    assert.equal(result.status, tab <= 3 ? 'ok' : 'limit');
  }
  assert.equal(Object.values(contents).filter(({ data }) => data).length, 3);
  assert.equal((await open(2)).data.snapshot.rows.length, 5);
});

test('invalid cache records are discarded without touching neighboring session keys', async () => {
  const initial = {
    [key]: { version: 1, tabId: 1, conversationId: route.id, url: route.url, openedAt: 1000000000,
      lease: 'old', sequence: 0, data: { updatedAt: 1000000000, expiresAt: 1000000000 + CACHE_TTL,
        snapshot: snapshot([{ ...first, messageId: 'invalid id' }]) } },
    'pending:1': { key: 'saved' },
  };
  const { open, contents } = harness(initial);
  const response = await open();
  assert.equal(response.data, undefined);
  assert.notEqual(response.lease, 'old');
  assert.deepEqual(contents['pending:1'], initial['pending:1']);
});
