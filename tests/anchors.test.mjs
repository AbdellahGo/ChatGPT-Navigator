import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { parseAnchorLocator, parseAnchorInput, anchorDetails, isAnchorKey } = require('../.build/compiled/security/anchors.js');
const { emptyState, parseState, STORAGE_KEY } = require('../.build/compiled/storage/model.js');
const { Repository } = require('../.build/compiled/storage/repository.js');
const { parseRequest, CHANNEL, isEligibleSender } = require('../.build/compiled/security/protocol.js');

const url = 'https://chatgpt.com/c/anchor-fixture';
const other = 'https://chatgpt.com/c/elsewhere';
const messageKey = 'anchor-fixture:message:fixture-prompt';
const anchor = {
  url, name: 'הערה: Schéma', description: 'سطر أول\nDeuxième ligne',
  locator: { version: 1, owner: { role: 'assistant', messageId: 'response-one', turnId: 'turn-one' }, type: 'diagram', digest: '023456789abcdef0' },
};
const make = { action: 'create-anchor', anchor, collectionIds: ['school'] };
const legacy = {
  version: 1,
  saved: [
    { key: messageKey, url, conversationId: 'anchor-fixture', preview: 'A synthetic prompt', favorite: true, createdAt: 1,
      locator: { kind: 'message', id: 'fixture-prompt' } },
    { key: 'anchor-fixture:turn:collected', url, conversationId: 'anchor-fixture', preview: 'A collected prompt', favorite: false,
      createdAt: 2, locator: { kind: 'turn', id: 'collected' } },
  ],
  collections: [{ id: 'school', name: 'School', keys: [messageKey, 'anchor-fixture:turn:collected'] }],
  preferences: { width: 410, collapsed: true },
};
const mem = (state) => {
  const values = { [STORAGE_KEY]: structuredClone(state) };
  return {
    values,
    get: async (key) => ({ [key]: structuredClone(values[key]) }),
    set: async (change) => Object.assign(values, structuredClone(change)),
    remove: async (key) => { delete values[key]; },
  };
};

test('V1 storage migration is idempotent and preserves bookmarks, collection order and preferences', async () => {
  const area = mem(legacy);
  const repo = new Repository(area);
  const state = await repo.read();
  assert.equal(area.values[STORAGE_KEY].version, 1);
  assert.deepEqual(state, { ...legacy, version: 2, anchors: [] });
  assert.deepEqual(parseState(state), state);
  const next = await repo.write(make, url);
  assert.equal(area.values[STORAGE_KEY].version, 2);
  assert.deepEqual(next.saved, legacy.saved);
  assert.deepEqual(next.preferences, legacy.preferences);
  assert.deepEqual(next.collections[0].keys, [...legacy.collections[0].keys, next.anchors[0].key]);
  assert.deepEqual(await new Repository(area).read(), next);
});

test('anchor locators accept only bounded identifiers, semantic types, digests and range offsets', () => {
  assert.deepEqual(parseAnchorInput(anchor), anchor);
  assert.deepEqual(parseAnchorLocator({ ...anchor.locator, selector: 'body *' }), anchor.locator);
  const range = { start: 5, end: 23, digest: 'abcdef0134567890' };
  const ranged = { ...anchor.locator, type: 'paragraph', range };
  assert.deepEqual(parseAnchorLocator(ranged), ranged);
  for (const invalid of [
    { version: 99 }, { type: 'body *' }, { digest: 'raw conversation content' },
    { owner: { role: 'tool', messageId: 'response' } }, { owner: { role: 'assistant' } },
    { owner: { role: 'assistant', messageId: '"] body' } }, { range },
    { type: 'paragraph', range: { ...range, start: -1 } },
    { type: 'paragraph', range: { ...range, end: 10000000 } },
    { type: 'paragraph', range: { ...range, end: 4 } },
  ]) assert.equal(parseAnchorLocator({ ...anchor.locator, ...invalid }), undefined);
  for (const invalid of [url + '?tracking=one', url + '#x', 'javascript:alert(1)', 'https://chatgpt.com.example/c/anchor-fixture']) {
    assert.equal(parseAnchorInput({ ...anchor, url: invalid }), undefined);
  }
  assert.equal(parseAnchorInput({ ...anchor, name: 'a'.repeat(81) }), undefined);
  assert.equal(parseAnchorInput({ ...anchor, description: 'a'.repeat(401) }), undefined);
  assert.equal(anchorDetails({ name: '  ', description: 'test' }), undefined);
  assert.equal(anchorDetails({ name: 'a\nb', description: '' }), undefined);
  assert.equal(anchorDetails({ name: 'Test', description: 'hidden\u0000control' }), undefined);
});

test('anchor mutations are route checked and collection deletion leaves saved entries intact', async () => {
  const area = mem(legacy);
  const repo = new Repository(area);
  await assert.rejects(() => repo.write(make, other), /conversation/u);
  await assert.rejects(() => repo.write({ ...make, collectionIds: ['missing'] }, url), /Collection/u);
  const first = await repo.write(make, url);
  const [saved] = first.anchors;
  assert.ok(isAnchorKey(saved.key));
  await repo.write({ action: 'create', name: 'Programming' }, url);
  const second = await repo.write({ ...make, anchor: { ...anchor, name: 'Another in this response' } }, url);
  assert.equal(second.anchors.length, 2);
  const id = second.collections[1].id;
  await repo.write({ action: 'membership', key: saved.key, id, value: true }, url);
  await repo.write({ action: 'edit-anchor', key: saved.key, name: 'Edited', description: '<img src=x>' }, other);
  let current = await repo.write({ action: 'delete', id: 'school' }, other);
  assert.equal(current.anchors.length, 2);
  assert.equal(current.saved.length, 1);
  assert.equal(current.saved[0].favorite, true);
  assert.deepEqual(current.collections[0].keys, [saved.key]);
  current = await repo.write({ action: 'membership', key: saved.key, id, value: false }, other);
  assert.deepEqual(current.collections[0].keys, []);
  current = await repo.write({ action: 'membership', key: saved.key, id, value: true }, other);
  current = await repo.write({ action: 'delete-anchor', key: saved.key }, other);
  assert.equal(current.anchors.length, 1);
  assert.deepEqual(current.collections[0].keys, []);
  assert.deepEqual(await repo.write({ action: 'reset' }, url), emptyState());
  assert.equal(STORAGE_KEY in area.values, false);
});

test('malformed stored anchors and unauthorized or malformed runtime requests are rejected', async () => {
  const repo = new Repository(mem(legacy));
  const result = await repo.write(make, url);
  const [saved] = result.anchors;
  const bad = { ...saved, key: 'anchor:00000000-0000-0000-0000-000000000001', locator: { ...anchor.locator, type: 'style' } };
  result.anchors.push(bad, { ...saved, description: 'duplicate' }, { ...bad, url: 'https://example.test/' });
  result.collections[0].keys.push(bad.key);
  assert.deepEqual(parseState(result).anchors, [saved]);
  assert.ok(!parseState(result).collections[0].keys.includes(bad.key));
  assert.deepEqual(parseRequest({ channel: CHANNEL, ...make }), make);
  assert.deepEqual(parseRequest({ channel: CHANNEL, action: 'open', key: saved.key }), { action: 'open', key: saved.key });
  for (const payload of [
    make, { ...make, channel: CHANNEL, collectionIds: ['"] body'] },
    { ...make, channel: CHANNEL, anchor: { ...anchor, transcript: 'text', locator: bad.locator } },
    { channel: CHANNEL, action: 'favorite', key: saved.key, value: true },
    { channel: CHANNEL, action: 'membership', key: saved.key, id: 'school', value: true, entry: {} },
    { channel: CHANNEL, action: 'open', key: 'anchor:javascript:alert(1)' },
  ]) assert.equal(parseRequest(payload), undefined);
  const sender = { id: 'test-extension', tab: { id: 1 }, frameId: 0, url, origin: 'https://chatgpt.com', documentId: 'fixture' };
  assert.equal(isEligibleSender(sender, 'test-extension'), true);
  assert.equal(isEligibleSender({ ...sender, frameId: 1 }, 'test-extension'), false);
  assert.equal(isEligibleSender({ ...sender, documentId: undefined }, 'test-extension'), false);
  assert.equal(isEligibleSender({ ...sender, origin: 'https://unrelated.test' }, 'test-extension'), false);
});

test('release versions match without permissions or dependencies changing', () => {
  const data = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const manifest = data('dist/manifest.json');
  assert.equal(manifest.version, '2.0.1');
  assert.equal(manifest.version_name, manifest.version + ' candidate');
  assert.equal(data('package-lock.json').version, manifest.version);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  assert.equal(data('package.json').version, manifest.version);
  assert.equal(data('package-lock.json').packages[''].version, manifest.version);
  assert.ok(!data('package.json').dependencies);
});

