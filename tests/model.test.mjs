import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { conversation, isChatPage, messageKey, preview } = require('../.build/compiled/security/validation.js');
const { CHANNEL, isEligibleSender, parseRequest } = require('../.build/compiled/security/protocol.js');
const { emptyState, applyMutation, parseState, STORAGE_KEY } = require('../.build/compiled/storage/model.js');
const { Repository } = require('../.build/compiled/storage/repository.js');
const { MessageIndex, resolveSaved } = require('../.build/compiled/content/message-index.js');
const { searchKey, findMatches } = require('../.build/compiled/content/search.js');

const url = 'https://chatgpt.com/c/synthetic-a';
const other = 'https://chatgpt.com/c/synthetic-b';
const entry = { url, locator: { kind: 'message', id: 'm1' }, preview: 'Synthetic preview' };
const key = messageKey('synthetic-a', entry.locator);
const favorite = { action: 'favorite', key, value: true, entry };
const live = (text, messageId, turnId, element = {}) => ({ text, messageId, turnId, element });

test('conversation routes are canonicalized and unsafe navigation is rejected', () => {
  assert.deepEqual(conversation(url + '/?x=private#fragment'), { id: 'synthetic-a', url });
  const gpt = 'https://chatgpt.com/g/g-9-local/c/synthetic-a';
  assert.equal(conversation(gpt)?.url, gpt);
  for (const unsafe of [
    'https://evil.example/c/synthetic-a', 'https://chatgpt.com.evil.example/c/synthetic-a',
    'https://chatgpt.com@evil.example/c/synthetic-a', 'https://user@chatgpt.com/c/synthetic-a',
    'https://chatgpt.com:444/c/synthetic-a', 'http://chatgpt.com/c/a',
    'javascript:alert(1)', 'data:text/html,test', 'blob:https://chatgpt.com/c/a',
    '//chatgpt.com/c/a', 'https://chatgpt.com/share/synthetic-a', 'https://chatgpt.com/c/a%2Fb',
  ]) {
    assert.equal(conversation(unsafe), undefined, unsafe);
    assert.equal(isChatPage(unsafe), false, unsafe);
  }
  assert.equal(isChatPage('https://chatgpt.com/'), true);
});

test('protocol validates senders, frame, origin, channel and payload', () => {
  const sender = { id: 'navigator', tab: { id: 1 }, frameId: 0, url, origin: 'https://chatgpt.com', documentId: 'document-a' };
  assert.equal(isEligibleSender(sender, 'navigator'), true);
  for (const change of [{ frameId: 1 }, { id: 'other' }, { origin: 'null' }, { documentId: undefined },
    { url: 'https://other.invalid' }, { tab: undefined }, { documentLifecycle: 'cached' }]) {
    assert.equal(isEligibleSender({ ...sender, ...change }, 'navigator'), false);
  }
  assert.deepEqual(parseRequest({ channel: CHANNEL, ...favorite }), favorite);
  assert.equal(parseRequest({ ...favorite }), undefined);
  assert.equal(parseRequest({ channel: CHANNEL, action: 'open', key: 'javascript:bad' }), undefined);
  assert.equal(parseRequest({ channel: CHANNEL, ...favorite, entry: { ...entry, preview: 'x'.repeat(181) } }), undefined);
  assert.equal(parseRequest({ channel: CHANNEL, ...favorite, entry: { ...entry, url: url + '?query=secret' } }), undefined);
  assert.equal(parseRequest({ channel: CHANNEL, action: 'preferences', width: Infinity }), undefined);
  assert.equal(parseRequest({ channel: CHANNEL, action: 'create', name: 'a\nb' }), undefined);
});

test('index uses DOM order, deduplicates stable IDs, and keeps distinct repeated messages', () => {
  const index = new MessageIndex();
  const messages = index.build([
    live('Repeated', 'm1', 'turn-a'), live('Duplicate DOM representation', 'm1'),
    live('Repeated', 'm2', 'turn-b'), live('Turn mirror', undefined, 'turn-b'),
    live('Unknown repeat'), live('Unknown repeat'),
  ], 'synthetic-a');
  assert.deepEqual(messages.map((item) => item.ordinal), [1, 2, 3, 4]);
  assert.deepEqual(messages.map((item) => item.text), ['Repeated', 'Repeated', 'Unknown repeat', 'Unknown repeat']);
  assert.ok(messages[0].locator && messages[1].locator);
  assert.equal(messages[2].locator, undefined);
  assert.notEqual(messages[2].key, messages[3].key);
});

test('resolution handles edits, replacement and ambiguous fallbacks without crossing chats', () => {
  const index = new MessageIndex();
  const saved = applyMutation(emptyState(), favorite, url).saved[0];
  const changed = index.build([live('Edited', 'm1'), live('Synthetic preview', 'new-branch')], 'synthetic-a');
  assert.equal(resolveSaved(saved, 'synthetic-a', changed)?.text, 'Edited');
  assert.equal(resolveSaved(saved, 'synthetic-b', changed), undefined);
  assert.equal(resolveSaved(saved, 'synthetic-a', changed.slice(1)), undefined);

  const fallback = index.build([live('Unique question')], 'synthetic-a')[0];
  const fallbackEntry = { ...saved, locator: fallback.locator, preview: fallback.text };
  assert.equal(resolveSaved(fallbackEntry, 'synthetic-a', [fallback]), fallback);
  assert.equal(resolveSaved(fallbackEntry, 'synthetic-a',
    index.build([live('Unique question'), live('Unique question')], 'synthetic-a')), undefined);
  const oldTurn = { ...saved, locator: { kind: 'turn', id: 't1' } };
  const migrated = index.build([live('Still the same turn', 'new-id', 't1')], 'synthetic-a');
  assert.equal(resolveSaved(oldTurn, 'synthetic-a', migrated), migrated[0]);
});

test('Unicode case folding and highlights preserve source graphemes', () => {
  const sample = 'CAFE\u0301, Straße, السَّلَامُ 👨‍👩‍👦 and ＪＳ';
  for (const [needle, expected] of [['café', 'CAFE\u0301'], ['STRASSE', 'Straße'], ['السلام', 'السَّلَامُ'],
    ['👩', '👨‍👩‍👦'], ['js', 'ＪＳ']]) {
    const matches = findMatches(sample, searchKey(needle));
    assert.deepEqual(matches.map(([from, to]) => sample.slice(from, to)), [expected]);
  }
  assert.deepEqual(findMatches('A & a', searchKey('a')), [[0, 1], [4, 5]]);
  assert.deepEqual(findMatches('Nothing', searchKey('missing')), []);
  const shortened = preview('a'.repeat(178) + '😀Z');
  assert.equal(shortened, 'a'.repeat(178) + '…');
  assert.ok(shortened.length <= 180);
});

test('favorites persist across repository instances, concurrent writes and removal', async () => {
  const data = {};
  const area = {
    get: async (name) => structuredClone({ [name]: data[name] }),
    set: async (items) => Object.assign(data, structuredClone(items)),
    remove: async (name) => { delete data[name]; },
  };
  const repository = new Repository(area);
  await Promise.all([repository.write(favorite, url), repository.write({ action: 'preferences', width: 410 }, other)]);
  const fresh = new Repository(area);
  assert.equal((await fresh.read()).saved[0].favorite, true);
  assert.equal((await fresh.read()).preferences.width, 410);
  assert.equal((await fresh.read()).saved[0].preview, 'Synthetic preview');
  assert.deepEqual(Object.keys(data), [STORAGE_KEY]);
  await assert.rejects(() => fresh.write({ ...favorite, key: 'synthetic-b:message:m1' }, other));
  await fresh.write({ action: 'favorite', key, value: false }, other);
  assert.equal((await fresh.read()).saved.length, 0);
  await fresh.write({ action: 'reset' }, url);
  assert.equal(STORAGE_KEY in data, false);
});

test('collections support concurrent membership, renaming and safe deletion', () => {
  let state = emptyState();
  const run = (mutation) => { state = applyMutation(state, mutation, url); };
  run({ action: 'create', name: 'Programming' });
  run({ action: 'create', name: 'School' });
  const [first, second] = state.collections;
  run({ action: 'membership', key, id: first.id, value: true, entry });
  run({ action: 'membership', key, id: second.id, value: true, entry });
  run({ action: 'membership', key, id: second.id, value: true, entry });
  assert.equal(state.saved.length, 1);
  assert.deepEqual(second.keys, [key]);
  run({ action: 'rename', id: first.id, name: 'Développement' });
  assert.equal(first.name, 'Développement');
  run(favorite);
  run({ action: 'delete', id: first.id });
  run({ action: 'membership', key, id: second.id, value: false });
  assert.equal(state.saved[0].favorite, true);
  assert.equal(state.collections.length, 1);
  run({ action: 'favorite', key, value: false });
  assert.equal(state.saved.length, 0);
});

test('invalid saved data cannot restore unsafe URLs, dangling entries or invalid preferences', () => {
  const state = applyMutation(emptyState(), favorite, url);
  state.saved.push({ ...state.saved[0], url: 'https://chatgpt.com.evil.example/c/a' },
    { ...state.saved[0], createdAt: NaN }, { ...state.saved[0] });
  state.collections.push({ id: 'valid-folder', name: '<img src=x>', keys: [key, 'no:such:record', key] });
  state.preferences = { width: 999, collapsed: 'yes' };
  const parsed = parseState(state);
  assert.equal(parsed.saved.length, 1);
  assert.deepEqual(parsed.collections[0].keys, [key]);
  assert.equal(parsed.collections[0].name, '<img src=x>');
  assert.deepEqual(parsed.preferences, { width: 400, collapsed: false });
  assert.deepEqual(parseState({ version: 400 }), emptyState());
});

test('production uses the expected Manifest V3 permissions and bundled assets only', () => {
  const dist = new URL('../dist/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', dist)));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  for (const forbidden of ['host_permissions', 'optional_host_permissions', 'externally_connectable',
    'web_accessible_resources', 'update_url']) assert.ok(!(forbidden in manifest));
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/u);
  assert.deepEqual(manifest.content_scripts, [
    { matches: ['https://chatgpt.com/*'], js: ['page.js'], world: 'MAIN', run_at: 'document_start' },
  ]);
  assert.deepEqual(readdirSync(dist).sort(), ['THIRD_PARTY_NOTICES.txt', 'background.js', 'content.js', 'icons', 'manifest.json', 'page.js']);
  for (const [size, path] of Object.entries(manifest.icons)) {
    const png = readFileSync(new URL(path, dist));
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), Number(size));
    assert.equal(png.readUInt32BE(20), Number(size));
  }
  for (const path of ['background.js', 'content.js']) {
    const bundle = readFileSync(new URL(path, dist), 'utf8');
    assert.doesNotMatch(bundle, /\b(?:fetch|eval|sendBeacon|XMLHttpRequest|WebSocket|Function)\s*\(|\b(?:localStorage|sessionStorage|innerHTML|outerHTML|document\.cookie)\b/u);
    assert.doesNotMatch(bundle, /https?:\/\/(?!chatgpt\.com|www\.w3\.org\/2000\/svg)/u);
  }
});

