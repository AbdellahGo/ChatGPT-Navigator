import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Browser, Page, until } from './cdp.mjs';

const A = 'https://chatgpt.com/c/synthetic-a';
const B = 'https://chatgpt.com/c/synthetic-b';
const EMPTY = 'https://chatgpt.com/c/synthetic-empty';
const OUTSIDE = 'https://example.invalid/';
const fixture = (name) => readFileSync(new URL('fixtures/' + name + '.html', import.meta.url), 'utf8');
const fixtureA = fixture('conversation-a');
const fixtureB = fixture('conversation-b');
const fixtures = new Map([
  [A, fixtureA], [B, fixtureB], [EMPTY, '<!doctype html><title>Empty synthetic route</title><p>No main element</p>'],
  [OUTSIDE, fixtureA],
]);

async function load(browser) {
  const { id } = await browser.send('Extensions.loadUnpacked', { path: fileURLToPath(new URL('../dist', import.meta.url)) });
  await withWorker(browser, id, 'chrome.runtime.id');
  return id;
}

async function withWorker(browser, id, expression) {
  const target = await until(async () => (await browser.send('Target.getTargets')).targetInfos
    .find((item) => item.url === 'chrome-extension://' + id + '/background.js'), 'Navigator worker');
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  try {
    await browser.send('Runtime.enable', {}, sessionId);
    const { result, exceptionDetails } = await browser.send('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  } finally {
    await browser.send('Target.detachFromTarget', { sessionId }).catch(() => undefined);
  }
}

async function expectText(page, selector, expected) {
  let actual;
  await until(async () => {
    actual = await page.text(selector);
    return actual === expected;
  }, expected).catch(() => assert.equal(actual, expected));
}

async function expectIncludes(page, selector, phrase) {
  assert.ok(await until(async () => (await page.text(selector))?.includes(phrase), phrase));
}

async function waitForStorage(page) {
  await expectIncludes(page, '.activity', 'Only rendered');
}

async function createCollection(page, name) {
  await page.click('.tab', 'Collections');
  await page.click('button', 'New collection');
  await page.input(name);
  await page.click('button', 'Create collection');
  await expectIncludes(page, '.list', name);
}

test('unpacked Chrome extension on offline synthetic conversations', { timeout: 95000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  const verified = relative(temp, resolve(profile));
  assert.match(verified, /^navigator-test-[\da-z]+$/iu);
  let browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const version = await browser.send('Browser.getVersion');
  t.diagnostic(version.product);
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests);
  await page.navigate(A);

  await t.test('action-only initialization, strict origin, closed Shadow DOM and idempotent injection', async () => {
    assert.deepEqual(await page.roots(), []);
    await page.trigger(id);
    await expectText(page, '.count', '8 messages');
    assert.equal((await page.roots()).length, 1);
    assert.equal(await page.evaluate('Array.from(document.body.children).every((item) => item.shadowRoot === null)'), true);
    await page.trigger(id);
    await expectText(page, '.count', '8 messages');
    assert.equal((await page.roots()).length, 1);
    const outsider = await Page.create(browser, fixtures, requests);
    await outsider.navigate(OUTSIDE);
    await outsider.trigger(id);
    await delay(250);
    assert.deepEqual(await outsider.roots(), []);
    await browser.send('Target.closeTarget', { targetId: outsider.targetId });
  });

  await t.test('extracts only rendered prompts and reacts to edits, branches and new messages', async () => {
    const list = await page.text('.list');
    for (const excluded of ['ASSISTANT PRIVATE', 'SYSTEM PRIVATE', 'TOOL PRIVATE', 'ATTACHMENT PRIVATE',
      'UNSENT EDIT DRAFT', 'UNSENT COMPOSER DRAFT', 'HIDDEN BRANCH', 'UNRELATED SIDEBAR', 'Duplicate representation']) {
      assert.ok(!list.includes(excluded), excluded);
    }
    assert.equal(await page.shadow(function () {
      return [...this.querySelectorAll('.ordinal')].map((item) => item.textContent).join(',');
    }), '1,2,3,4,5,6,7,8');
    assert.equal(await page.shadow(function () {
      return [...this.querySelectorAll('.row .icon-button:disabled')].length;
    }), 4);
    await page.evaluate('document.querySelector(\'[data-message-id="msg-first"] .whitespace-pre-wrap\').firstChild.nodeValue = "Édité, cafés et السَّلَامُ 👨‍👩‍👦"');
    await expectIncludes(page, '.list', 'Édité');
    await page.evaluate('document.querySelector(\'[data-message-id="old-branch"]\').parentElement.hidden = false');
    await expectText(page, '.count', '9 messages');
    await page.evaluate('document.querySelector(\'[data-message-id="old-branch"]\').parentElement.hidden = true');
    await expectText(page, '.count', '8 messages');
    await page.evaluate('(function () { const row = document.createElement("article"); row.dataset.turn = "user"; row.dataset.turnId = "new-turn"; const content = document.createElement("div"); content.dataset.messageContent = ""; content.textContent = "New synthetic question"; row.append(content); thread.append(row); })()');
    await expectText(page, '.count', '9 messages');
    await expectIncludes(page, '.list', 'New synthetic question');
  });

  await t.test('live Unicode search, safe highlights, preview expansion and scroll container navigation', async () => {
    await page.click('.search input');
    await page.input('السلام');
    await expectText(page, '.count', '1 matching message · 9 total');
    assert.equal(await page.text('mark'), 'السَّلَامُ');
    await page.click('button', 'Clear search');
    await page.click('.search input');
    await page.input('CAFE');
    await expectText(page, '.count', '1 matching message · 9 total');
    assert.equal(await page.text('mark'), 'café');
    await page.click('button', 'Clear search');
    await page.click('.search input');
    await page.input('orbit boundary');
    await expectText(page, '.count', '1 matching message · 9 total');
    assert.equal(await page.text('mark'), 'orbit boundary');
    await page.click('button', 'Show full message');
    await expectIncludes(page, '.list', '<img src=x onerror=alert(1)>');
    assert.equal(await page.shadow(function () { return this.querySelectorAll('img, script').length; }), 0);
    await page.click('.jump');
    assert.ok(await until(async () => (await page.evaluate('scroller.scrollTop')) > 250, 'conversation scroll'));
    assert.ok(await until(() => page.evaluate('document.querySelector(\'[data-message-id="msg-attack"]\').getAnimations().length > 0'),
      'jump highlight'));
    await page.click('button', 'Scroll to top of conversation');
    assert.ok(await until(() => page.evaluate('scroller.scrollTop === 0'), 'scroll top'));
    await page.click('button', 'Clear search');
  });

  await t.test('favorites, collections and local data work across independently activated tabs', async () => {
    await page.shadow(function () { this.querySelector('button[aria-label="Add favorite"]').click(); return true; });
    await delay(120);
    const initial = await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")');
    assert.deepEqual(initial['navigator.v1']?.saved ?? [], []);
    await page.click('button', 'Add favorite');
    await expectIncludes(page, '.list', 'Édité');
    await createCollection(page, 'Programming');
    await createCollection(page, 'School');
    await page.click('.tab', 'All messages');
    await page.click('button', 'Organize in collections');
    await page.click('.membership-choice', 'Programming');
    await page.click('.membership-choice', 'School');
    await page.click('button', 'Close dialog');
    await page.click('.tab', 'Collections');
    await page.click('button', 'Rename School');
    await page.input('École');
    await page.click('button', 'Save name');
    await expectIncludes(page, '.list', 'École');
    await page.click('button', 'Delete École');
    await page.click('button', 'Cancel');
    await expectIncludes(page, '.list', 'École');
    await page.click('button', 'Delete École');
    await page.click('.dialog button', 'Delete collection');
    assert.ok(await until(async () => !(await page.text('.list')).includes('École'), 'confirmed deletion'));
    await page.click('button', 'Programming');
    await expectIncludes(page, '.list', 'Édité');
    await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")').then((items) => {
      const { saved, collections } = items['navigator.v1'];
      assert.equal(saved.length, 1);
      assert.equal(saved[0].favorite, true);
      assert.equal(saved[0].locator.id, 'msg-first');
      assert.deepEqual(collections[0].keys, [saved[0].key]);
      assert.doesNotMatch(JSON.stringify(items), /New synthetic question|ASSISTANT PRIVATE|UNSENT|orbit boundary/u);
    });
    const second = await Page.create(browser, fixtures, requests);
    await second.navigate(B);
    assert.deepEqual(await second.roots(), []);
    await second.trigger(id);
    await expectText(second, '.count', '2 messages');
    assert.equal(await second.shadow(function () { return this.querySelector('.shell').dataset.theme; }), 'dark');
    await second.click('.tab', 'Favorites');
    await expectIncludes(second, '.list', 'Other conversations');
    await second.click('button', 'Current conversation only');
    await expectText(second, '.count', '0 favorites');
    await second.click('button', 'Current conversation only');
    await second.click('.jump');
    assert.ok(await until(() => second.evaluate('location.href === ' + JSON.stringify(A) + ' && document.readyState === "complete"'),
      'saved conversation navigation'));
    assert.deepEqual(await second.roots(), []);
    await second.trigger(id);
    await expectText(second, '.count', '8 messages');
    assert.ok(await until(() => second.evaluate('document.querySelector(\'[data-message-id="msg-first"]\').getAnimations().length > 0'),
      'saved jump in reactivated document'));
    await browser.send('Target.closeTarget', { targetId: second.targetId });
  });

  await t.test('SPA switching quarantines outgoing messages and permits saving in the new chat', async () => {
    await page.click('.tab', 'All messages');
    await page.evaluate('history.pushState({}, "", ' + JSON.stringify(B) + ')');
    await expectText(page, '.count', '0 messages');
    await page.evaluate('document.getElementById("thread").replaceChildren(...new DOMParser().parseFromString(' +
      JSON.stringify(fixtureB) + ', "text/html").getElementById("thread").childNodes)');
    await expectText(page, '.count', '2 messages');
    await expectIncludes(page, '.list', 'Another conversation uses the same ID');
    await page.click('button', 'Add favorite');
    await until(async () => await page.shadow(function () {
      return this.querySelector('button[aria-label="Remove favorite"]') !== null;
    }), 'saved favorite on the new SPA route').catch(async (error) => {
      throw new Error(await page.text('.activity'), { cause: error });
    });
    const items = await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")');
    assert.equal(items['navigator.v1'].saved.length, 2);
    assert.deepEqual(items['navigator.v1'].saved.map((item) => item.conversationId).sort(), ['synthetic-a', 'synthetic-b']);
  });

  await t.test('saved prompts on a missing branch report that they are unavailable', async () => {
    await page.evaluate('document.querySelector(\'[data-message-id="msg-first"]\').parentElement.remove()');
    await expectText(page, '.count', '1 message');
    await page.click('.tab', 'Favorites');
    await expectIncludes(page, '.list', 'Not currently visible');
    await page.click('.jump');
    await expectIncludes(page, '.activity', 'Looking for the saved message');
    await until(async () => (await page.text('.activity'))?.includes('Saved message unavailable'), 'unavailable prompt', 6500);
    await page.click('.tab', 'All messages');
  });

  await t.test('resize, collapse, close, refresh and missing DOM handling', async () => {
    await page.click('.resize');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    assert.ok(await until(() => page.shadow(function () {
      return this.querySelector('.resize').getAttribute('aria-valuenow') === '450';
    }), 'keyboard resize'));
    await page.click('button', 'Collapse navigator');
    assert.ok(await until(() => page.shadow(function () { return !this.querySelector('.launcher').hidden; }), 'collapsed control'));
    await page.click('button', 'Expand ChatGPT Navigator');
    await page.click('button', 'Close navigator');
    assert.deepEqual(await page.roots(), []);
    await page.evaluate('document.querySelector("main").remove()');
    await delay(180);
    assert.deepEqual(await page.roots(), []);
    await page.trigger(id);
    await expectText(page, '.count', '0 messages');
    await expectIncludes(page, '.list', 'No messages to show');
    await page.click('button', 'Refresh message index');
    await expectText(page, '.count', '0 messages');
    await page.navigate(EMPTY);
    assert.deepEqual(await page.roots(), []);
    await page.trigger(id);
    await expectText(page, '.count', '0 messages');
  });

  await t.test('favorites persist across Chrome restart and reset is confirmed', async () => {
    await browser.close();
    browser = new Browser(profile);
    await browser.send('Browser.getVersion');
    const restartedId = await load(browser);
    assert.equal(restartedId, id);
    const reopened = await Page.create(browser, fixtures, requests);
    await reopened.navigate(B);
    await reopened.trigger(id);
    await expectText(reopened, '.count', '2 messages');
    await waitForStorage(reopened);
    await reopened.click('.tab', 'Favorites');
    await expectText(reopened, '.count', '2 favorites');
    await reopened.click('button', 'Local data settings');
    await reopened.click('.dialog button', 'Delete all saved data');
    await reopened.click('button', 'Cancel');
    await expectText(reopened, '.count', '2 favorites');
    await reopened.click('button', 'Local data settings');
    await reopened.click('.dialog button', 'Delete all saved data');
    await reopened.click('.dialog button', 'Delete all saved data');
    await expectText(reopened, '.count', '0 favorites');
    await expectIncludes(reopened, '.activity', 'All Navigator data was deleted');
    const local = await withWorker(browser, id, 'chrome.storage.local.get(null)');
    assert.deepEqual(local, {});
  });
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

