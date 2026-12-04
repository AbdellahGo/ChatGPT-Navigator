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
const ANCHOR = 'https://chatgpt.com/c/synthetic-anchors';
const COMPAT = 'https://chatgpt.com/c/synthetic-compat';
const EMPTY = 'https://chatgpt.com/c/synthetic-empty';
const OUTSIDE = 'https://example.invalid/';
const fixture = (name) => readFileSync(new URL('fixtures/' + name + '.html', import.meta.url), 'utf8');
const fixtureA = fixture('conversation-a');
const fixtureB = fixture('conversation-b');
const modernView = (position) => 'https://chatgpt.com/c/synthetic-modern?window=' + position;
const modernPositions = ['top', 'middle', 'bottom'];
const VIRTUAL = 'https://chatgpt.com/c/synthetic-virtual';
const VIRTUAL_NEXT = 'https://chatgpt.com/c/synthetic-next-virtual';
const fixtures = new Map([
  [A, fixtureA], [B, fixtureB], [EMPTY, '<!doctype html><title>Empty synthetic route</title><p>No main element</p>'],
  [OUTSIDE, fixtureA],
  [ANCHOR, fixture('anchor-conversation')],
  [COMPAT, fixture('chatgpt-compat')],
  ...modernPositions.map((position) => [modernView(position), fixture('modern-' + position + '-synthetic')]),
  [VIRTUAL, fixture('modern-virtual-synthetic')],
  [VIRTUAL_NEXT, fixture('modern-virtual-synthetic')],
]);

async function load(browser) {
  const { id } = await browser.send('Extensions.loadUnpacked', { path: fileURLToPath(new URL('../dist', import.meta.url)) });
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
    await expectIncludes(page, '.activity', 'Locating the original in ChatGPT');
    await until(async () => (await page.text('.activity'))?.includes('Saved message unavailable'), 'unavailable prompt', 6500);
    await page.click('.tab', 'All messages');
  });

  await t.test('resize, collapse, close, refresh and missing DOM handling', async () => {
    await page.click('.resize');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    assert.ok(await until(() => page.shadow(function () {
      return this.querySelector('.resize').getAttribute('aria-valuenow') === '550';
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

test('Phase 1 modern DOM compatibility in unpacked Chrome', { timeout: 50000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  const browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await browser.send('Browser.getVersion');
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests);
  const rail = '#fixture-mounted-turns';

  await t.test('each sanitized capture indexes its mounted prompts in chronological order', async () => {
    const expected = { top: 9, middle: 2, bottom: 3 };
    for (const position of modernPositions) {
      await page.navigate(modernView(position));
      await page.trigger(id);
      await expectText(page, '.count', expected[position] + ' messages');
      const actual = await page.shadow(function () {
        return [...this.querySelectorAll('.jump .excerpt')].map((element) => element.textContent.trim());
      });
      assert.deepEqual(actual, Array.from({ length: expected[position] }, (_, index) =>
        'Synthetic ' + position + ' prompt ' + (index + 1) + (position === 'middle' && index === 0 ? ' with a link' : '')));
      assert.doesNotMatch(await page.text('.list'), /assistant response|heading|draft outside/iu);
    }
  });

  await t.test('discovery responds to mounted turns, identity changes, duplicates and removal', async () => {
    const serialized = (callback, ...args) => '(' + callback.toString() + ')(' + args.map((arg) => JSON.stringify(arg)).join(',') + ')';
    await page.evaluate(serialized((rail) => {
      const list = document.querySelector(rail);
      const original = list.firstElementChild;
      const duplicate = original.cloneNode(true);
      duplicate.id = 'fixture-duplicate';
      list.append(duplicate);
      const hidden = original.cloneNode(true);
      hidden.hidden = true;
      hidden.querySelector('[data-turn-key]').dataset.turnKey = 'fixture-hidden';
      hidden.querySelector('[data-accepted-prompt-id]').dataset.acceptedPromptId = 'fixture-hidden';
      list.append(hidden);
      const added = original.cloneNode(true);
      added.id = 'fixture-newly-mounted';
      added.querySelector('[data-turn-key]').dataset.turnKey = 'fixture-new-turn';
      const prompt = added.querySelector('[data-accepted-prompt-id]');
      prompt.removeAttribute('data-accepted-prompt-id');
      added.querySelector('.whitespace-pre-wrap').textContent = 'Newly mounted synthetic prompt';
      list.prepend(added);
      const forged = original.cloneNode(true);
      const assistant = original.querySelector('[data-chatgpt-assistant-response]');
      assistant.append(forged);
      const legacyMarker = document.createElement('p');
      legacyMarker.dataset.messageAuthorRole = 'user';
      legacyMarker.dataset.messageId = 'fixture-forged-legacy';
      legacyMarker.textContent = 'Forged assistant text';
      assistant.append(legacyMarker);
    }, rail));
    await expectText(page, '.count', '3 messages');
    await page.evaluate('document.querySelector("#fixture-newly-mounted .prompt-slot > div").setAttribute("data-accepted-prompt-id", "fixture-new-prompt")');
    await expectText(page, '.count', '4 messages');
    await expectText(page, '.jump .excerpt', 'Newly mounted synthetic prompt');
    await page.evaluate('document.querySelector("#fixture-newly-mounted .whitespace-pre-wrap").firstChild.data = "Edited mounted prompt"');
    await expectText(page, '.jump .excerpt', 'Edited mounted prompt');
    assert.doesNotMatch(await page.text('.list'), /forged assistant text|Synthetic assistant response/u);
    await page.evaluate('document.querySelector("#fixture-newly-mounted").remove()');
    await expectText(page, '.count', '4 messages');
    await expectIncludes(page, '.list', 'Not currently mounted');
    await page.evaluate('document.querySelector("#fixture-duplicate").remove()');
    await page.navigate(modernView('bottom'));
    await page.trigger(id);
    await expectText(page, '.count', '3 messages');
  });

  await t.test('mounted prompts are searchable, jump to their bubble, and save by validated IDs', async () => {
    await page.click('.search input');
    await page.input('bottom prompt 2');
    await expectText(page, '.count', '1 matching message · 3 total');
    await page.click('.jump');
    assert.ok(await until(() => page.evaluate(
      'document.querySelector(\'[data-accepted-prompt-id="fixture-prompt-13"] [data-user-message-bubble]\').getAnimations().length > 0 && ' +
      'document.querySelector("#fixture-timeline").scrollTop > 100'), 'modern prompt jump'));
    await page.click('button', 'Clear search');
    await page.click('button', 'Add favorite', 1);
    await createCollection(page, 'Mounted prompts');
    await page.click('.tab', 'All messages');
    await page.click('button', 'Organize in collections', 1);
    await page.click('.membership-choice', 'Mounted prompts');
    await page.click('button', 'Close dialog');
    await page.click('.tab', 'Collections');
    await page.click('button', 'Mounted prompts');
    await expectText(page, '.count', '1 message');
    await expectText(page, '.jump .excerpt', 'Synthetic bottom prompt 2');
    const local = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'];
    assert.equal(local.saved.length, 1);
    assert.deepEqual(local.saved[0].locator, { kind: 'message', id: 'fixture-prompt-13' });
    assert.equal(local.saved[0].favorite, true);
    assert.deepEqual(local.collections[0].keys, [local.saved[0].key]);
    assert.doesNotMatch(JSON.stringify(local), /fixture-response|fixture-search|synthetic draft/iu);
    await page.click('.tab', 'All messages');
    await page.evaluate('(' + (function () {
      const prompt = document.querySelector('[data-accepted-prompt-id="fixture-prompt-14"]');
      prompt.dataset.acceptedPromptId = 'invalid:prompt';
      prompt.querySelector('.whitespace-pre-wrap').textContent = 'Synthetic prompt with validated turn fallback';
    }).toString() + ')()');
    await expectIncludes(page, '.list', 'validated turn fallback');
    await page.click('button', 'Add favorite', 1);
    await until(async () => {
      const records = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'].saved;
      return records.some((item) => item.locator.kind === 'turn' && item.locator.id === 'fixture-prompt-14');
    }, 'validated turn fallback persisted');
  });

  await t.test('recycled DOM cannot send a stale sidebar row to a different prompt', async () => {
    const point = await page.shadow(function () {
      const row = this.querySelector('.jump');
      const rect = row.getBoundingClientRect();
      const frame = row.ownerDocument.defaultView.frameElement.getBoundingClientRect();
      return { x: frame.left + rect.x + rect.width / 2, y: frame.top + rect.y + rect.height / 2 };
    });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await page.evaluate('(' + (function () {
      const prompt = document.querySelector('[data-accepted-prompt-id="fixture-prompt-12"]');
      prompt.closest('[data-turn-key]').dataset.turnKey = 'fixture-recycled-turn';
      prompt.dataset.acceptedPromptId = 'fixture-recycled-prompt';
      prompt.querySelector('.whitespace-pre-wrap').textContent = 'Synthetic replacement';
    }).toString() + ')()');
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    await expectIncludes(page, '.activity', 'not currently mounted');
    await expectIncludes(page, '.list', 'Synthetic replacement');
    assert.equal(await page.evaluate(
      'document.querySelector(\'[data-accepted-prompt-id="fixture-recycled-prompt"] [data-user-message-bubble]\').getAnimations().length'), 0);
  });
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

async function clickPage(page, selector, hoverOnly = false, inset = false) {
  const point = await page.evaluate('(function (selector, inset) { const item = document.querySelector(selector); ' +
    'item.scrollIntoView({ block: "center", behavior: "instant" }); const rect = item.getBoundingClientRect(); ' +
    'return { x: rect.x + rect.width / 2, y: rect.y + (inset ? 5 : rect.height / 2) }; })(' +
    JSON.stringify(selector) + ', ' + inset + ')');
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  if (hoverOnly) return;
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}

async function saveAnchor(page, selector, label, name, description = '', collection) {
  await page.click('button', 'Select anchor');
  await clickPage(page, selector, false, label === 'Writing block');
  await expectText(page, '.anchor-kind', label);
  await page.input(name);
  if (description) {
    await page.click('.dialog textarea');
    await page.input(description);
  }
  if (collection) await page.click('.anchor-collections .membership-choice', collection);
  await page.click('.dialog button', 'Save anchor');
  await expectIncludes(page, '.list', name);
}

async function anchorJump(page, name) {
  await page.evaluate('scroller.scrollTop = 0');
  const index = await page.shadow(function (name) {
    return [...this.querySelectorAll('.anchor-row .jump')].findIndex((jump) => jump.querySelector('strong').textContent === name);
  }, name);
  assert.ok(index >= 0, name);
  await page.click('.anchor-row .jump', '', index);
}

async function expectJump(page, selector, shouldScroll = true) {
  const target = 'document.querySelector(' + JSON.stringify(selector) + ')';
  await until(() => page.evaluate(`(() => {
    const element = ${target};
    if (!element?.getAnimations().length) return false;
    const root = element.closest('[data-app-action-timeline-scroll], .thread-scroll-container') ??
      document.getElementById('scroller');
    const box = element.getBoundingClientRect();
    const viewport = root?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
    const top = Math.max(box.top, viewport.top, 0), bottom = Math.min(box.bottom, viewport.bottom, innerHeight);
    const left = Math.max(box.left, viewport.left, 0), right = Math.min(box.right, viewport.right, innerWidth);
    return bottom > top && right > left && element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  })()`), 'precise, visible highlight on ' + selector);
  if (shouldScroll) await until(() => page.evaluate('scroller.scrollTop > 300 && ' + target +
    '.getBoundingClientRect().top < scroller.getBoundingClientRect().top + 115'), 'scroll to ' + selector);
}

test('Smart Anchors in unpacked Chrome with offline synthetic responses', { timeout: 95000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  let browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await browser.send('Browser.getVersion');
  const id = await load(browser);
  const key = 'synthetic-anchors:message:msg-prompt';
  const old = {
    version: 1, saved: [{ key, url: ANCHOR, locator: { kind: 'message', id: 'msg-prompt' },
      preview: 'Please explain the example.', favorite: true, createdAt: 1, conversationId: 'synthetic-anchors' }],
    collections: [{ id: 'fixture-collection', name: 'Already saved', keys: [key] }], preferences: { width: 390, collapsed: false },
  };
  await withWorker(browser, id, 'chrome.storage.local.set({"navigator.v1": ' + JSON.stringify(old) + '})');
  const page = await Page.create(browser, fixtures, requests);
  await page.navigate(ANCHOR);
  await page.trigger(id);
  await expectText(page, '.count', '1 message');

  await t.test('selection starts explicitly, preserves normal links outside mode and cancels cleanly', async () => {
    assert.doesNotMatch(await page.text('.list'), /ASSISTANT BODY|PRIVATE FIXTURE|synthetic_private_code/u);
    await page.click('.tab', 'Anchors');
    await expectText(page, '.count', '0 anchors');
    await clickPage(page, '#target-paragraph');
    assert.ok(await page.shadow(function () { return !this.querySelector('.dialog').open; }));
    await page.click('button', 'Select anchor');
    await page.evaluate('const forged = document.createElement("section"); forged.dataset.turn = "assistant"; forged.dataset.turnId = "nested-forgery"; const p = document.createElement("p"); p.id = "forged-target"; p.textContent = "Nested synthetic target"; forged.append(p); answer.append(forged);');
    await clickPage(page, '#forged-target');
    assert.ok(await page.shadow(function () { return !this.querySelector('.dialog').open; }));
    await clickPage(page, '#inner-diagram', true);
    assert.ok(await until(() => page.surface(function () {
      return !this.querySelector('.anchor-outline').hidden;
    }), 'selection outline'));
    await page.evaluate('document.getElementById("target-link").addEventListener("click", event => { window.nativeLink = (window.nativeLink || 0) + 1; event.preventDefault(); });');
    await page.evaluate('document.getElementById("target-paragraph").click()');
    assert.ok(await page.shadow(function () { return !this.querySelector('.dialog').open; }));
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    assert.ok(await page.surface(function () { return this.querySelector('.anchor-outline').hidden; }));
    await clickPage(page, '#target-link');
    assert.equal(await page.evaluate('window.nativeLink'), 1);
    await page.click('button', 'Select anchor');
    await clickPage(page, '#target-link');
    await expectText(page, '.anchor-kind', 'Paragraph');
    assert.equal(await page.evaluate('window.nativeLink'), 1);
    await page.click('.dialog button', 'Cancel');
    await expectText(page, '.count', '0 anchors');
  });

  await t.test('creates typed anchors and preserves V1 saved data in a mixed collection', async () => {
    await saveAnchor(page, '#target-heading', 'Heading', 'Heading anchor');
    await saveAnchor(page, '#target-paragraph', 'Paragraph', 'Paragraph anchor', 'Résumé scolaire');
    await saveAnchor(page, '#target-code', 'Code block', 'Code anchor');
    await saveAnchor(page, '#target-table td', 'Table', 'Table anchor');
    await saveAnchor(page, '#inner-diagram', 'Diagram', 'Diagram anchor', 'Overview', 'Already saved');
    await saveAnchor(page, '#image-inner', 'Image', 'Image anchor');
    await saveAnchor(page, '#target-chart canvas', 'Chart', 'Chart anchor');
    await expectText(page, '.count', '7 anchors');
    const stored = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'];
    assert.equal(stored.version, 2);
    assert.deepEqual(stored.saved, old.saved);
    assert.deepEqual(stored.preferences, old.preferences);
    const diagram = stored.anchors.find((item) => item.locator.type === 'diagram');
    assert.deepEqual(stored.collections[0].keys, [key, diagram.key]);
    assert.deepEqual(diagram.locator.owner, { role: 'assistant', messageId: 'anchor-response', turnId: 'anchor-turn' });
    assert.doesNotMatch(JSON.stringify(stored), /ASSISTANT BODY|synthetic_private_code|A flows to B|FRAME PRIVATE|Illustrated fixture|Overview<\/p>/u);
    await page.click('.tab', 'Collections');
    await page.click('button', 'Already saved');
    await expectText(page, '.count', '2 items');
    await expectIncludes(page, '.list', 'Message');
    await expectIncludes(page, '.list', 'Diagram');
    await page.click('.tab', 'Anchors');
  });

  await t.test('handles selected text and keyboard-driven container selection', async () => {
    await saveAnchor(page, '#prompt', 'Content block', 'Prompt anchor');
    await saveAnchor(page, '#target-writing', 'Writing block', 'Writing anchor');
    const current = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'];
    assert.equal(current.anchors.find((item) => item.name === 'Prompt anchor').locator.owner.role, 'user');
    await page.click('button', 'Delete anchor Prompt anchor');
    await page.click('.dialog button', 'Delete anchor');
    await page.click('button', 'Delete anchor Writing anchor');
    await page.click('.dialog button', 'Delete anchor');
    await expectText(page, '.count', '7 anchors');
    await page.click('button', 'Select anchor');
    await page.evaluate('(function () { const e = document.getElementById("range-text"); e.scrollIntoView({block:"center"}); ' +
      'getSelection().setBaseAndExtent(e.firstChild, 0, e.firstChild, e.firstChild.length); })()');
    await page.click('button', 'Use selected text');
    await expectText(page, '.anchor-kind', 'Paragraph · Text range');
    await page.input('Selected phrase');
    await page.click('.dialog button', 'Save anchor');
    await expectText(page, '.count', '8 anchors');
    await anchorJump(page, 'Selected phrase');
    assert.ok(await until(() => page.surface(function () { return !this.querySelector('.range-outline').hidden; }), 'range highlight'));
    await until(() => page.evaluate('scroller.scrollTop > 400'), 'scroll to the text range');
    await page.click('button', 'Select anchor');
    for (let count = 0; count < 22; count += 1) {
      await page.click('button', 'Next target');
      const onFrame = await page.surface(function () {
        const outline = this.querySelector('.anchor-outline');
        const frame = document.getElementById('target-frame');
        return !outline.hidden && Math.abs(outline.getBoundingClientRect().top - frame.getBoundingClientRect().top) < 2;
      });
      if (onFrame) break;
    }
    await page.click('button', 'Use highlighted target');
    await expectText(page, '.anchor-kind', 'Embedded content');
    await page.input('Frame container');
    await page.click('.dialog button', 'Save anchor');
    await expectText(page, '.count', '9 anchors');
  });

  await t.test('searches and edits metadata safely, removes memberships and deletes anchors', async () => {
    await page.click('.search input');
    await page.input('resume scolaire');
    await expectText(page, '.count', '1 matching anchor · 9 total');
    await page.click('button', 'Clear search');
    await page.click('button', 'Edit anchor Heading anchor');
    await page.input('<img src=x>');
    await page.click('.dialog textarea');
    await page.input('<script>synthetic payload</script>');
    await page.click('.dialog button', 'Save changes');
    await expectIncludes(page, '.list', '<script>synthetic payload</script>');
    assert.equal(await page.shadow(function () { return this.querySelectorAll('img,script').length; }), 0);
    await page.click('button', 'Organize anchor Image anchor');
    await page.click('.membership-choice', 'Already saved');
    await page.click('button', 'Close dialog');
    await page.click('.tab', 'Collections');
    await page.click('button', 'Already saved');
    await expectText(page, '.count', '3 items');
    await page.click('button', 'Remove anchor from this collection', 1);
    await expectText(page, '.count', '2 items');
    await page.click('.tab', 'Anchors');
    await expectText(page, '.count', '9 anchors');
    await page.click('button', 'Delete anchor Code anchor');
    await page.click('.dialog button', 'Delete anchor');
    await expectText(page, '.count', '8 anchors');
    assert.ok(await page.evaluate('!!document.querySelector("#target-code")'));
  });

  await t.test('resolves after reload and layout changes and refuses ambiguous or changed targets', async () => {
    await page.navigate(ANCHOR);
    assert.deepEqual(await page.roots(), []);
    await page.trigger(id);
    await expectText(page, '.count', '1 message');
    await page.click('.tab', 'Anchors');
    await expectText(page, '.count', '8 anchors');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 930, height: 690, deviceScaleFactor: 1, mobile: false });
    await page.evaluate('document.querySelector("#answer .spacer").style.height = "770px";');
    await page.evaluate('(function () { const article = document.getElementById("answer").closest("article"); ' +
      'const mirror = article.cloneNode(true); mirror.id = "hidden-response-copy"; mirror.style.display = "none"; article.after(mirror); })()');
    await anchorJump(page, 'Diagram anchor');
    await expectJump(page, '#target-diagram');
    await page.evaluate('document.getElementById("hidden-response-copy").remove()');
    assert.equal(await page.evaluate('document.querySelector("#inner-diagram").getAnimations().length'), 0);
    await page.evaluate('window.delayedFigure = document.getElementById("target-diagram"); window.delayedFigure.remove();');
    await anchorJump(page, 'Diagram anchor');
    await expectIncludes(page, '.activity', 'Looking for the saved anchor');
    await page.evaluate('window.setTimeout(() => document.getElementById("target-image").before(window.delayedFigure), 420);');
    await expectJump(page, '#target-diagram');
    await page.click('button', 'Select anchor');
    await clickPage(page, '#duplicate-one');
    await expectIncludes(page, '.activity', 'Several elements');
    await page.click('button', 'Cancel selection');
    await page.evaluate('document.getElementById("target-diagram").after(document.getElementById("target-diagram").cloneNode(true));');
    await anchorJump(page, 'Diagram anchor');
    await until(async () => (await page.text('.activity'))?.includes('several elements match'), 'ambiguous anchor', 6600);
    await page.evaluate('document.querySelectorAll("#target-diagram")[1].remove(); document.querySelector("#target-paragraph").textContent = "Modified in a different branch.";');
    await anchorJump(page, 'Paragraph anchor');
    await until(async () => (await page.text('.activity'))?.includes('Anchor unavailable'), 'changed anchor unavailable', 6600);
  });

  await t.test('cleans up on SPA transitions and reactivates for a cross-conversation anchor jump', async () => {
    await page.click('button', 'Select anchor');
    await clickPage(page, '#target-heading', true);
    await page.evaluate('history.pushState({}, "", ' + JSON.stringify(B) + ')');
    assert.ok(await until(() => page.surface(function () { return this.querySelector('.anchor-outline').hidden; }), 'mode cleanup on SPA change'));
    await page.navigate(B);
    await page.trigger(id);
    await expectText(page, '.count', '2 messages');
    await page.click('.tab', 'Anchors');
    await expectIncludes(page, '.list', 'Other conversations');
    await page.click('button', 'Current conversation only');
    await expectText(page, '.count', '0 anchors');
    await page.click('button', 'Current conversation only');
    await anchorJump(page, 'Diagram anchor');
    await until(() => page.evaluate('location.href === ' + JSON.stringify(ANCHOR) + ' && document.readyState === "complete"'), 'open anchor origin');
    assert.deepEqual(await page.roots(), []);
    await page.trigger(id);
    await expectJump(page, '#target-diagram');
  });

  await t.test('persists anchors across restart and resets both saved entry types on confirmation', async () => {
    await browser.close();
    browser = new Browser(profile);
    await browser.send('Browser.getVersion');
    const reopenedId = await load(browser);
    assert.equal(reopenedId, id);
    const reopened = await Page.create(browser, fixtures, requests);
    await reopened.navigate(ANCHOR);
    await reopened.trigger(id);
    await expectText(reopened, '.count', '1 message');
    await reopened.click('.tab', 'Anchors');
    await expectText(reopened, '.count', '8 anchors');
    await withWorker(browser, id, 'chrome.storage.session.set({"pending:707": { url: ' + JSON.stringify(ANCHOR) + ' }})');
    await reopened.click('button', 'Local data settings');
    await reopened.click('.dialog button', 'Delete all saved data');
    await reopened.click('.dialog button', 'Delete all saved data');
    await expectText(reopened, '.count', '0 anchors');
    await reopened.click('.tab', 'Favorites');
    await expectText(reopened, '.count', '0 favorites');
    assert.deepEqual(await withWorker(browser, id, 'chrome.storage.local.get(null)'), {});
    assert.deepEqual(await withWorker(browser, id, 'chrome.storage.session.get("pending:707")'), {});
  });
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

async function keyPress(page, key, keyCode, options = {}) {
  const { text, commands, modifiers = 0 } = options;
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, text, modifiers, commands,
  });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: keyCode, modifiers });
}

const virtualKey = (number) => 'fixture-prompt-' + (((number - 1) * 7) % 17);
const virtualTurn = number => 'native-' + virtualKey(number);
const promptLabel = (number) => 'Fixture prompt ' + String(number).padStart(2, '0');
const virtualTarget = (number, selector = '[data-user-message-bubble]') =>
  '[data-turn-key="' + virtualTurn(number) + '"] ' + selector;
const virtualPolicy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'";
const virtualApi = 'https://chatgpt.com/backend-api/conversations/synthetic-virtual';
const historyFixture = (first, last, older, previousCursor = 'fixture-cursor') => JSON.stringify({
  messages: Array.from({ length: last - first + 1 }, (_, i) => ({
    id: virtualKey(first + i), author: { role: 'user' }, content: { parts: [promptLabel(first + i)] },
  })),
  page_info: { has_previous_page: older, ...(older ? { previous_cursor: previousCursor } : {}) },
});
fixtures.set(virtualApi, historyFixture(13, 14, true));
fixtures.set(virtualApi + '/messages?before=fixture-cursor&num_turns=100', historyFixture(1, 12, false));
fixtures.set(virtualApi + '/messages?before=fixture-cursor&num_turns=3', historyFixture(1, 12, false));
for (const limit of [3, 100]) {
  fixtures.set(virtualApi + '/messages?before=fixture-cursor&num_turns=' + limit + '&fixture=lazy',
    historyFixture(5, 12, true, 'fixture-older'));
  fixtures.set(virtualApi + '/messages?before=fixture-older&num_turns=' + limit + '&fixture=lazy', historyFixture(1, 4, false));
}

async function installVirtualizer(page, initial = 1, lazyReload = false) {
  await page.evaluate('(' + (function (initial, lazyReload) {
    const root = document.querySelector('[data-rail-chat-transcript]');
    const scroller = document.getElementById('scroller');
    root.setAttribute('data-chatgpt-conversation-selection-target', location.pathname.split('/').at(-1));
    scroller.setAttribute('role', 'region');
    const template = document.getElementById('fixture-turn-template').content.firstElementChild;
    const mounted = new Map();
    const pool = [];
    const state = { recycled: 0, visited: [], removed: 0, geometryReads: 0, paging: 0, scrollWrites: [],
      blockMount: false, growOnJump: false, rendererMissing: false, inflated: false };
    const heights = Array.from({ length: 14 }, (_, index) => 460 + index % 4 * 39);
    const ids = heights.map((_, index) => 'fixture-prompt-' + (index * 7 % 17));
    const text = (index) => 'Fixture prompt ' + String(index + 1).padStart(2, '0');
    let loadedFrom = lazyReload ? 12 : 0;
    const offset = (index) => heights.slice(loadedFrom, index).reduce((sum, height) => sum + height, 0);
    const virtualizer = {
      getEntryGeometry(key) {
        state.geometryReads++;
        const index = ids.indexOf(key.replace(prefix ? /^native-other-/ : /^native-/, ''));
        if (state.rendererMissing && index === 0) return;
        if (index >= loadedFrom) return { startPx: offset(index), endPx: offset(index + 1) };
      },
    };
    const reactRoot = { stateNode: {} };
    const owner = { return: reactRoot, memoizedProps: {} };
    const scrollerFiber = { return: owner, stateNode: scroller };
    const ownerSibling = { return: owner, memoizedState: { memoizedState: { current: virtualizer } } };
    reactRoot.child = owner;
    owner.child = scrollerFiber;
    scrollerFiber.sibling = ownerSibling;
    scroller.__reactFiber$synthetic = scrollerFiber;
    const threadApi = '/backend-api/conversations/synthetic-virtual';
    let loading = false;
    let historySent = false;
    scroller.addEventListener('wheel', async event => {
      if (event.isTrusted || loading || historySent || location.pathname !== '/c/synthetic-virtual') return;
      loading = true;
      state.paging++;
      try {
        if (!lazyReload) await fetch(threadApi);
        await new Promise(resolve => setTimeout(resolve, 750));
        if (location.pathname !== '/c/synthetic-virtual') return;
        const cursor = lazyReload && loadedFrom === 4 ? 'fixture-older' : 'fixture-cursor';
        const response = await fetch(threadApi + '/messages?before=' + cursor + '&num_turns=3' +
          (lazyReload ? '&fixture=lazy' : ''));
        if (response.ok && lazyReload) {
          loadedFrom = loadedFrom === 12 ? 4 : 0;
          render();
        }
        historySent = response.ok && loadedFrom === 0;
      } finally { loading = false; }
    });
    let timer;
    let expanded = false;
    let branch = -1;
    let prefix = '';
    const edits = new Map();
    function render() {
      owner.memoizedProps.entries = ids.map((id, index) => {
        const scoped = (prefix ? 'other-' : '') + id;
        return { turnKey: 'native-' + scoped, turn: { messageIds: [scoped + (index === branch ? '-branch' : '')] } };
      }).slice(loadedFrom);
      const start = scroller.scrollTop - 140;
      const end = scroller.scrollTop + scroller.clientHeight + 140;
      if (!expanded && scroller.scrollTop > 800 && scroller.scrollTop < 2300) {
        expanded = true;
        heights[5] += 260;
      }
      root.style.height = offset(heights.length) + 'px';
      const visible = heights.flatMap((height, index) => {
        const top = offset(index);
        return index >= loadedFrom && top < end && top + height > start ? [index] : [];
      });
      for (const [index, node] of mounted) {
        if (visible.includes(index)) continue;
        node.remove();
        mounted.delete(index);
        state.removed += 1;
        pool.push(node);
      }
      for (const index of visible) {
        let node = mounted.get(index);
        if (!node) {
          node = pool.pop();
          if (node) state.recycled += 1;
          else node = template.cloneNode(true);
          mounted.set(index, node);
        }
        node.style.top = offset(index) + 'px';
        node.style.height = heights[index] + 'px';
        const key = (prefix ? 'other-' : '') + ids[index];
        const response = 'answer-' + key + (index === branch ? '-branch' : '');
        node.querySelector('[data-turn-key]').dataset.turnKey = 'native-' + key;
        node.querySelector('[data-content-search-turn-key]').dataset.contentSearchTurnKey = 'search-' + key;
        node.querySelector('[data-accepted-prompt-id]').dataset.acceptedPromptId = key + (index === branch ? '-branch' : '');
        const prompt = node.querySelector('.whitespace-pre-wrap');
        const expected = prefix + (index === branch ? 'Replacement branch prompt' : edits.get(index) ?? text(index));
        if (prompt.textContent !== expected) prompt.textContent = expected;
        node.querySelector('[data-chatgpt-assistant-response]').dataset.chatgptSearchMessageIds = 'alternative-' + key + ' ' + response;
        node.querySelector('[data-chatgpt-selection-message-id]').dataset.chatgptSelectionMessageId = response;
        node.querySelector('[data-dil-message-id]').dataset.dilMessageId = response;
        if (!state.visited.includes(index)) state.visited.push(index);
      }
      for (const index of visible) {
        const node = mounted.get(index);
        const next = root.children[visible.indexOf(index)];
        if (next !== node) root.insertBefore(node, next ?? null);
      }
    }
    function schedule() {
      clearTimeout(timer);
      if (!state.blockMount) timer = setTimeout(render, 75);
    }
    scroller.addEventListener('scroll', () => {
      state.scrollWrites.push(scroller.scrollTop);
      if (state.growOnJump && !state.inflated) {
        state.inflated = true;
        heights[0] += 1600;
        root.style.height = offset(heights.length) + 'px';
      }
      schedule();
    }, { passive: true });
    window.fixtureVirtual = {
      state,
      incomplete: async () => { historySent = false; await fetch(threadApi); },
      go: (number) => { scroller.scrollTop = offset(number - 1) + 35; schedule(); },
      branch: (number) => { branch = number - 1; render(); },
      edit: (number, value) => { edits.set(number - 1, value); render(); },
      append: () => { heights.push(499); ids.push('fixture-prompt-' + ((ids.length * 7) % 17)); render(); },
      next: (url, label = 'Other ') => {
        history.pushState({}, '', url);
        root.setAttribute('data-chatgpt-conversation-selection-target', location.pathname.split('/').at(-1));
        setTimeout(() => { prefix = label; scroller.scrollTop = 0; render(); }, 110);
      },
    };
    root.style.height = offset(heights.length) + 'px';
    window.fixtureVirtual.go(initial);
    if (lazyReload) void fetch(threadApi).then(() => { state.initialHistory = true; });
  }).toString() + ')(' + initial + ', ' + lazyReload + ')');
}

async function goVirtual(page, number) {
  await page.evaluate('window.fixtureVirtual.go(' + number + ')');
  await until(() => page.evaluate('!!document.querySelector(' + JSON.stringify(virtualTarget(number)) + ')'),
    'mount virtual prompt ' + number);
}

test('Phases 2 and 3 with a recycling ChatGPT timeline', { timeout: 95000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  let browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await browser.send('Browser.getVersion');
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests, virtualPolicy);
  await page.navigate(VIRTUAL);
  await installVirtualizer(page, 14);
  await goVirtual(page, 14);
  await page.trigger(id);
  const mountedPrompts = (view = page) => view.evaluate('document.querySelectorAll("[data-user-message-bubble]").length');
  const rows = (view = page) => view.shadow(function () {
    return [...this.querySelectorAll('.jump .excerpt')].map((element) => element.textContent.trim());
  });

  await t.test('bottom-first manual scroll retains earlier observations without crawling', async () => {
    await expectIncludes(page, '.list', promptLabel(14));
    const origin = await page.evaluate('scroller.scrollTop');
    await delay(240);
    assert.equal(await page.evaluate('scroller.scrollTop'), origin);
    await goVirtual(page, 7);
    await expectIncludes(page, '.list', promptLabel(7));
    assert.ok((await rows()).includes(promptLabel(14)));
    assert.ok((await rows()).indexOf(promptLabel(7)) < (await rows()).indexOf(promptLabel(14)));
    assert.ok((await rows()).length > await mountedPrompts());
    await expectIncludes(page, '.list', 'Not currently mounted');
    assert.ok(await page.evaluate('fixtureVirtual.state.recycled > 0 && fixtureVirtual.state.removed > 0'));
    const discovered = (await rows()).length;
    await page.evaluate('window.fixtureDetached = [...document.querySelector("[data-rail-chat-transcript]").children]; document.querySelector("[data-rail-chat-transcript]").replaceChildren();');
    await expectIncludes(page, '.activity', '0 mounted');
    assert.equal((await rows()).length, discovered);
    await page.evaluate('document.querySelector("[data-rail-chat-transcript]").append(...fixtureDetached)');
    await until(async () => !(await page.text('.activity')).includes('0 mounted'), 'virtualized shell remount');
  });

  await t.test('cancel retains partial coverage, a full scan discovers all prompts and restores position', async () => {
    const readingOffset = () => page.evaluate('document.querySelector(' + JSON.stringify(virtualTarget(7)) +
      ').getBoundingClientRect().top - scroller.getBoundingClientRect().top');
    const origin = await readingOffset();
    await page.click('button', 'Load all questions');
    await expectIncludes(page, '.activity', 'Loading conversation');
    await page.click('button', 'Cancel scan');
    await expectIncludes(page, '.activity', 'Load cancelled');
    assert.ok(Math.abs((await readingOffset()) - origin) < 6);
    await expectIncludes(page, '.list', promptLabel(14));
    await page.click('button', 'Load all questions');
    await until(async () => (await page.text('.activity'))?.includes('reported the beginning'), 'confirmed history pagination', 14000);
    await expectText(page, '.count', '14 messages');
    assert.deepEqual(await rows(), Array.from({ length: 14 }, (_, index) => promptLabel(index + 1)));
    assert.ok(await page.evaluate('fixtureVirtual.state.visited.length < 14'));
    assert.ok(Math.abs((await readingOffset()) - origin) < 6);
    assert.deepEqual(await withWorker(browser, id, 'chrome.storage.local.get(null)'), {});
  });

  await t.test('a single packaged action verifies the unmounted original after renderer geometry shifts', async () => {
    await goVirtual(page, 1);
    await page.click('.search input');
    await page.input(promptLabel(14));
    const target = virtualTarget(14);
    assert.equal(await page.evaluate('!!document.querySelector(' + JSON.stringify(target) + ')'), false);
    await delay(150);
    await page.evaluate('fixtureVirtual.state.growOnJump = true; fixtureVirtual.state.scrollWrites.length = 0');
    const unexpectedBefore = requests.length;
    const started = performance.now();
    await page.click('.jump');
    await expectJump(page, target, false);
    await expectIncludes(page, '.activity', 'Original visible');
    const writes = await page.evaluate('fixtureVirtual.state.scrollWrites.length');
    assert.ok(writes >= 2 && writes <= 4, 'bounded viewport movements: ' + writes);
    assert.ok(await page.evaluate('fixtureVirtual.state.inflated'));
    assert.deepEqual(requests.slice(unexpectedBefore), []);
    assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(target) +
      ').closest("[data-accepted-prompt-id]").getAttribute("data-accepted-prompt-id")'), virtualKey(14));
    t.diagnostic('Synthetic changing-layout jump: ' + Math.round(performance.now() - started) + ' ms, ' + writes + ' viewport movements');
    await page.click('button', 'Clear search');
  });

  await t.test('blocked mounts and cancellation never report an original as visible', async () => {
    await goVirtual(page, 1);
    await page.click('.search input');
    await page.input(promptLabel(14));
    await page.evaluate('fixtureVirtual.state.blockMount = true; fixtureVirtual.state.scrollWrites.length = 0');
    const target = virtualTarget(14);
    await page.click('.jump');
    await expectIncludes(page, '.activity', 'Original unavailable');
    assert.equal(await page.evaluate('!!document.querySelector(' + JSON.stringify(target) + ')'), false);
    assert.ok(await page.evaluate('fixtureVirtual.state.scrollWrites.length <= 2'));
    await page.click('.jump');
    await page.click('button', 'Cancel jump');
    await expectIncludes(page, '.activity', 'Jump cancelled');
    const writes = await page.evaluate('fixtureVirtual.state.scrollWrites.length');
    await delay(500);
    assert.equal(await page.evaluate('fixtureVirtual.state.scrollWrites.length'), writes);
    await page.evaluate('fixtureVirtual.state.blockMount = false');
    await page.click('button', 'Clear search');
  });

  await t.test('search and bookmarks include unmounted prompts and jumps verify remounted identity', async () => {
    await goVirtual(page, 14);
    await page.click('.search input');
    await page.input(promptLabel(1));
    await expectText(page, '.count', '1 matching message · 14 total');
    await expectIncludes(page, '.list', 'Not currently mounted');
    await page.click('.jump');
    await expectJump(page, virtualTarget(1), false);
    assert.ok(await page.evaluate('scroller.scrollTop < 200'));
    await page.click('button', 'Clear search');
    await createCollection(page, 'Virtual work');
    await page.click('.tab', 'All messages');
    await page.click('.search input');
    await page.input(promptLabel(14));
    await expectText(page, '.count', '1 matching message · 14 total');
    await page.click('button', 'Add favorite');
    await page.click('button', 'Organize in collections');
    await page.click('.membership-choice', 'Virtual work');
    await page.click('button', 'Close dialog');
    await page.click('button', 'Clear search');
    const state = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'];
    assert.equal(state.saved.length, 1);
    assert.equal(state.saved[0].locator.id, virtualKey(14));
    assert.equal(state.saved[0].favorite, true);
    assert.deepEqual(state.collections[0].keys, [state.saved[0].key]);
  });

  await t.test('modern DIL ownership, hover targets and range selection survive the editor iframe', async () => {
    await goVirtual(page, 8);
    await page.click('.tab', 'Anchors');
    const heading = virtualTarget(8, '[data-d-component="title"]');
    await page.click('button', 'Select anchor');
    await clickPage(page, heading, true);
    await until(() => page.surface(function () {
      const outline = this.querySelector('.anchor-outline');
      return !outline.hidden && outline.getBoundingClientRect().height > 10;
    }), 'modern hover outline');
    await clickPage(page, heading);
    await expectText(page, '.anchor-kind', 'Heading');
    await page.input('Modern heading');
    await page.click('.dialog button', 'Save anchor');
    await expectIncludes(page, '.list', 'Modern heading');
    await saveAnchor(page, virtualTarget(8, '[data-d-component="text"] code'), 'Paragraph', 'Modern DIL paragraph');
    await saveAnchor(page, virtualTarget(8, 'td'), 'Table', 'Modern DIL table');
    await saveAnchor(page, virtualTarget(8, '[data-d-component="svg"] rect'), 'Diagram', 'Modern DIL diagram');
    await saveAnchor(page, virtualTarget(8, '[data-d-component="card"] div'), 'Content block', 'Modern DIL card', '', 'Virtual work');
    await saveAnchor(page, virtualTarget(8, 'pre'), 'Code block', 'Modern block code');
    await page.click('button', 'Select anchor');
    const strong = virtualTarget(8, '[data-d-component="text"] strong');
    const points = await page.evaluate('(' + (function (selector) {
      const item = document.querySelector(selector);
      item.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = item.getBoundingClientRect();
      return { from: rect.left + 0.1, to: rect.right - 0.1, y: rect.top + rect.height / 2 };
    }).toString() + ')(' + JSON.stringify(strong) + ')');
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: points.from, y: points.y, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points.to, y: points.y, button: 'left', buttons: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: points.to, y: points.y, button: 'left', clickCount: 1 });
    await until(() => page.evaluate('getSelection().toString().includes("exact")'), 'real text selection');
    await page.click('button', 'Use selected text');
    await expectText(page, '.anchor-kind', 'Paragraph · Text range');
    await page.input('Modern exact range');
    await page.click('.dialog button', 'Save anchor');
    await expectText(page, '.count', '7 anchors');
    await page.click('.tab', 'Collections');
    await page.click('button', 'Virtual work');
    await expectText(page, '.count', '2 items');
    const state = (await withWorker(browser, id, 'chrome.storage.local.get("navigator.v1")'))['navigator.v1'];
    assert.equal(state.anchors.length, 7);
    assert.ok(state.anchors.every((anchor) => anchor.locator.owner.messageId === 'answer-' + virtualKey(8)));
    assert.ok(state.anchors.every((anchor) => anchor.locator.owner.turnId === virtualTurn(8)));
    assert.doesNotMatch(JSON.stringify(state), /alternative-|fixture table cell|an exact phrase/u);
  });

  await t.test('remounted target highlights exactly, then a proven branch replacement and SPA switch isolate data', async () => {
    await goVirtual(page, 1);
    const table = virtualTarget(8, '[data-d-component="table"]');
    assert.equal(await page.evaluate('!!document.querySelector(' + JSON.stringify(table) + ')'), false);
    await page.click('.tab', 'Anchors');
    await anchorJump(page, 'Modern DIL table');
    await expectJump(page, table, false);
    await goVirtual(page, 1);
    await page.click('.tab', 'All messages');
    await page.evaluate('fixtureVirtual.branch(2)');
    await expectIncludes(page, '.list', 'Replacement branch prompt');
    assert.ok(!(await rows()).includes(promptLabel(2)));
    await expectText(page, '.count', '14 messages');
    await page.evaluate('fixtureVirtual.incomplete()');
    await page.click('button', 'Load all questions');
    await expectIncludes(page, '.activity', 'Loading conversation');
    await page.evaluate('fixtureVirtual.next(' + JSON.stringify(VIRTUAL_NEXT) + ')');
    await expectIncludes(page, '.list', 'Other Fixture prompt');
    assert.ok((await rows()).every((row) => row.startsWith('Other ')));
    assert.ok((await rows()).length <= await mountedPrompts());
    await page.evaluate('fixtureVirtual.go(8)');
    await expectIncludes(page, '.list', 'Other Fixture prompt 08');
    const beforeClose = await page.evaluate('scroller.scrollTop');
    await page.click('button', 'Load all questions');
    await expectIncludes(page, '.activity', 'Loading conversation');
    await page.click('button', 'Close navigator');
    assert.deepEqual(await page.roots(), []);
    await delay(240);
    assert.ok(Math.abs((await page.evaluate('scroller.scrollTop')) - beforeClose) < 6);
  });

  await t.test('saved prompts and precise modern anchors remount after a Chrome restart', async () => {
    await browser.close();
    browser = new Browser(profile);
    await browser.send('Browser.getVersion');
    assert.equal(await load(browser), id);
    const reopened = await Page.create(browser, fixtures, requests, virtualPolicy);
    await reopened.navigate(VIRTUAL);
    await installVirtualizer(reopened);
    await goVirtual(reopened, 1);
    await reopened.trigger(id);
    await expectIncludes(reopened, '.list', promptLabel(1));
    assert.ok(!(await rows(reopened)).includes(promptLabel(14)));
    await reopened.click('.tab', 'Favorites');
    await expectText(reopened, '.count', '1 favorite');
    await reopened.click('.jump');
    await expectJump(reopened, virtualTarget(14), false);
    await goVirtual(reopened, 1);
    await reopened.click('.tab', 'Anchors');
    await expectText(reopened, '.count', '7 anchors');
    await anchorJump(reopened, 'Modern exact range');
    await until(() => reopened.surface(function () {
      return !this.querySelector('.range-outline').hidden;
    }), 'restored modern text-range highlight', 9500);
    assert.ok(await reopened.evaluate('!!document.querySelector(' + JSON.stringify(virtualTarget(8)) + ')'));
  });
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

test('one click lazily hydrates cached originals after refresh and stops paging on cancellation', { timeout: 55000 }, async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'navigator-test-'));
  const browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests, virtualPolicy);
  await page.navigate(VIRTUAL);
  await installVirtualizer(page, 8);
  await goVirtual(page, 8);
  await page.trigger(id);
  await page.click('button', 'Load all questions');
  await expectText(page, '.count', '14 messages');
  await expectIncludes(page, '.cache-status', '14 prompts');
  await page.click('.search input');
  await page.input(promptLabel(8));
  await page.click('button', 'Add favorite');
  await page.click('button', 'Clear search');
  await page.click('.tab', 'Anchors');
  const heading = virtualTarget(8, '[data-d-component="title"]');
  await saveAnchor(page, heading, 'Heading', 'Saved middle heading');

  const refreshWithPartialHistory = async () => {
    await page.send('Page.reload');
    await until(() => page.evaluate('document.readyState === "complete" && !window.fixtureVirtual'), 'reloaded document');
    await installVirtualizer(page, 14, true);
    await goVirtual(page, 14);
    await until(() => page.evaluate('fixtureVirtual.state.initialHistory === true'), 'initial first-party response');
    await page.trigger(id);
    await expectIncludes(page, '.cache-status', 'Restored session cache');
    await expectText(page, '.count', '14 messages');
    assert.equal(await page.evaluate('!!document.querySelector(' + JSON.stringify(virtualTarget(8)) + ')'), false);
  };
  const chooseQuestion = async () => {
    await page.click('.search input');
    await page.input(promptLabel(8));
    await expectIncludes(page, '.list', 'Not currently mounted');
    await page.click('.jump');
  };

  await refreshWithPartialHistory();
  await chooseQuestion();
  await expectIncludes(page, '.activity', 'Loading older ChatGPT history');
  await page.click('button', 'Cancel jump');
  await expectIncludes(page, '.activity', 'Jump cancelled');
  await delay(1100);
  assert.ok(await page.evaluate('fixtureVirtual.state.paging <= 1'));
  await expectIncludes(page, '.activity', 'Jump cancelled');

  await refreshWithPartialHistory();
  await chooseQuestion();
  await expectJump(page, virtualTarget(8), false);
  assert.equal(await page.evaluate('fixtureVirtual.state.paging'), 1);
  await goVirtual(page, 14);
  await page.click('button', 'Clear search');
  await page.click('.tab', 'Favorites');
  await page.click('.jump');
  await expectJump(page, virtualTarget(8), false);
  assert.equal(await page.evaluate('fixtureVirtual.state.paging'), 1);

  await refreshWithPartialHistory();
  await page.click('.tab', 'Anchors');
  await page.click('.anchor-row .jump');
  await expectJump(page, heading, false);
  assert.equal(await page.evaluate('fixtureVirtual.state.paging'), 1);
  assert.deepEqual(requests.filter(url => new URL(url).pathname !== '/favicon.ico'), []);
});

test('session cache survives Close and refresh, stays tab and conversation scoped, and clears independently', { timeout: 65000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  const browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await browser.send('Browser.getVersion');
  const id = await load(browser);
  const sameConversation = VIRTUAL + '?other-tab=1';
  const snapshots = new Map([...fixtures, [sameConversation, fixtures.get(VIRTUAL)]]);
  const page = await Page.create(browser, snapshots, requests, virtualPolicy);
  const caches = () => withWorker(browser, id, `chrome.storage.session.get(null).then(items =>
    Object.values(items).filter(value => value && value.data && value.data.snapshot))`);
  const activateVirtual = async (view, url) => {
    await view.navigate(url);
    await installVirtualizer(view);
    await goVirtual(view, 1);
    await view.trigger(id);
  };
  await activateVirtual(page, VIRTUAL);
  await page.click('button', 'Load all questions');
  await until(async () => (await page.text('.cache-status'))?.includes('traversal reached the end'), 'cached full traversal', 14000);
  await expectText(page, '.count', '14 messages');
  const firstPosition = await page.evaluate('scroller.scrollTop');
  await page.evaluate('fixtureVirtual.incomplete()');
  await page.click('button', 'Load all questions');
  await expectIncludes(page, '.activity', 'Loading conversation');
  await page.click('button', 'Cancel scan');
  await expectIncludes(page, '.activity', 'Load cancelled');
  assert.ok(Math.abs((await page.evaluate('scroller.scrollTop')) - firstPosition) < 6);

  await page.evaluate('fixtureVirtual.edit(1, "Updated synthetic first prompt")');
  await expectIncludes(page, '.list', 'Updated synthetic first prompt');
  await page.click('button', 'Close navigator');
  await until(async () => (await page.roots()).length === 0, 'sidebar closes after a pending cache update');
  assert.equal((await caches())[0].data.snapshot.rows[0].text, 'Updated synthetic first prompt');
  await page.trigger(id);
  await expectText(page, '.count', '14 messages');
  await expectIncludes(page, '.cache-status', 'Restored session cache');
  await expectIncludes(page, '.cache-status', 'partial coverage');
  await expectIncludes(page, '.list', 'Updated synthetic first prompt');

  await page.send('Page.reload');
  await until(() => page.evaluate('document.readyState === "complete" && !window.fixtureVirtual'), 'new page document');
  assert.deepEqual(await page.roots(), []);
  await installVirtualizer(page);
  await goVirtual(page, 1);
  await page.trigger(id);
  await expectIncludes(page, '.cache-status', 'Restored session cache');
  await expectText(page, '.count', '14 messages');
  assert.equal(await page.evaluate('!!document.querySelector(' + JSON.stringify(virtualTarget(14)) + ')'), false);
  await page.click('.search input');
  await page.input(promptLabel(14));
  await expectIncludes(page, '.list', 'Not currently mounted');
  await page.click('.jump');
  await expectJump(page, virtualTarget(14), false);
  await page.click('button', 'Add favorite');
  await page.click('button', 'Clear search');
  await createCollection(page, 'Cache test collection');
  await page.click('.tab', 'Anchors');
  await saveAnchor(page, virtualTarget(14, '[data-d-component="title"]'), 'Heading', 'Cache test anchor');
  await page.click('.tab', 'All messages');
  await page.evaluate('fixtureVirtual.append()');
  await goVirtual(page, 15);
  await expectText(page, '.count', '15 messages');
  await expectIncludes(page, '.cache-status', '15 prompts');
  await goVirtual(page, 14);
  await goVirtual(page, 15);
  await expectText(page, '.count', '15 messages');

  const other = await Page.create(browser, snapshots, requests, virtualPolicy);
  await activateVirtual(other, sameConversation);
  await expectIncludes(other, '.list', promptLabel(1));
  assert.ok(!(await other.text('.list')).includes(promptLabel(14)));
  await expectIncludes(other, '.cache-status', 'Session cache');
  const records = await caches();
  assert.equal(records.length, 2);
  assert.notEqual(records[0].tabId, records[1].tabId);
  for (const entry of records) assert.equal(entry.conversationId, 'synthetic-virtual');
  await browser.send('Target.closeTarget', { targetId: other.targetId });
  await until(async () => (await caches()).length === 1, 'closed tab cache removal');

  await page.click('.tab', 'All messages');
  await page.evaluate('fixtureVirtual.next(' + JSON.stringify(VIRTUAL_NEXT) + ')');
  await expectIncludes(page, '.list', 'Other Fixture prompt');
  assert.ok(!(await page.text('.list')).includes(promptLabel(14)));
  await expectIncludes(page, '.cache-status', 'Session cache');
  assert.equal((await caches()).length, 2);
  await page.evaluate('fixtureVirtual.next(' + JSON.stringify(VIRTUAL) + ', "")');
  await expectIncludes(page, '.cache-status', 'Restored session cache');
  await expectText(page, '.count', '15 messages');
  assert.doesNotMatch(await page.text('.list'), /Other Fixture/u);
  const saved = () => withWorker(browser, id, 'chrome.storage.local.get("navigator.v1").then(items => items["navigator.v1"])');
  const before = await saved();
  assert.equal(before.saved.length, 1);
  assert.equal(before.anchors.length, 1);
  assert.equal(before.collections.length, 1);
  await page.click('button', 'Local data settings');
  await page.click('button', 'Clear conversation cache');
  await page.click('.dialog button', 'Clear conversation cache');
  await expectIncludes(page, '.cache-status', 'cleared for this conversation');
  assert.equal((await caches())[0].conversationId, 'synthetic-next-virtual');
  assert.deepEqual(await saved(), before);
  await page.click('button', 'Local data settings');
  await page.click('button', 'Delete all saved data');
  await page.click('.dialog button', 'Delete all saved data');
  await expectIncludes(page, '.activity', 'All Navigator data was deleted');
  assert.deepEqual(await caches(), []);
  assert.deepEqual(await withWorker(browser, id, 'chrome.storage.local.get(null)'), {});
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

test('Chrome sandbox warnings distinguish a blank Navigator frame from a blocked script attempt', { timeout: 26000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  const browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const version = await browser.send('Browser.getVersion');
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests,
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'");
  const warnings = [];
  browser.on('Log.entryAdded', ({ entry }, session) => {
    if (session === page.sessionId && /Blocked script execution.*sandboxed/u.test(entry.text)) warnings.push(entry.text);
  });
  await page.send('Log.enable');
  await page.navigate(A);
  await page.trigger(id);
  await expectIncludes(page, '.list', 'Repeated question');
  assert.deepEqual(await page.surface(function () {
    const frame = this.querySelector('iframe');
    return { sandbox: frame.getAttribute('sandbox'), url: frame.contentDocument.URL,
      source: frame.hasAttribute('src') || frame.hasAttribute('srcdoc'),
      scripts: frame.contentDocument.scripts.length };
  }), { sandbox: 'allow-same-origin allow-forms', url: 'about:blank', source: false, scripts: 0 });
  assert.deepEqual(warnings, [], 'clean Navigator activation');
  await page.evaluate(`(() => {
    const frame = document.createElement('iframe');
    frame.id = 'sandbox-control';
    frame.setAttribute('sandbox', 'allow-same-origin allow-forms');
    document.body.append(frame);
    const marker = frame.contentDocument.createElement('script');
    marker.textContent = 'document.body.dataset.sandboxProbe = "executed"';
    frame.contentDocument.body.append(marker);
  })()`);
  await until(() => warnings.some((warning) => warning.includes("'about:blank'") && warning.includes('allow-scripts')),
    'sandbox warning from the synthetic host script attempt');
  assert.equal(await page.evaluate('!!document.querySelector("#sandbox-control").contentDocument.body.dataset.sandboxProbe'), false);
  t.diagnostic(version.product + ': sandbox warning reproduced by a synthetic host script attempt, absent at clean activation');
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});

async function expectField(page, selector, expected) {
  let actual;
  await until(async () => {
    actual = await page.shadow(function (selector) { return this.querySelector(selector)?.value; }, selector);
    return actual === expected;
  }, 'isolated editable field').catch(() => assert.equal(actual, expected));
}

async function replaceField(page, selector, value) {
  await page.click(selector);
  await keyPress(page, 'a', 65, { modifiers: 2, commands: ['SelectAll'] });
  if (value) await page.input(value);
  else await keyPress(page, 'Backspace', 8);
  await expectField(page, selector, value);
}

test('V1.1.1 shell, native keyboard and layout regression tests', { timeout: 65000 }, async (t) => {
  const temp = resolve(tmpdir());
  const profile = await mkdtemp(join(temp, 'navigator-test-'));
  assert.match(relative(temp, resolve(profile)), /^navigator-test-[\da-z]+$/iu);
  const browser = new Browser(profile);
  const requests = [];
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await browser.send('Browser.getVersion');
  const id = await load(browser);
  const page = await Page.create(browser, fixtures, requests, "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'none'");
  await page.navigate(COMPAT);

  await t.test('loading shell is distinguished from hydrated message and anchor markup', async () => {
    await page.trigger(id);
    await expectText(page, '.count', '0 messages');
    await expectIncludes(page, '.activity', 'still loading');
    await page.click('.tab', 'Anchors');
    await page.click('button', 'Select anchor');
    await expectIncludes(page, '.activity', 'No eligible response');
    await keyPress(page, 'Escape', 27);
    assert.ok(await page.shadow(function () {
      return [...this.querySelectorAll('button')].some((button) => button.textContent === 'Select anchor');
    }));
    await page.click('.tab', 'All messages');
    await page.evaluate('document.getElementById("compat-thread").append(document.getElementById("compat-transcript").content.cloneNode(true));' +
      'document.getElementById("compat-skeleton").remove();');
    await expectText(page, '.count', '3 messages');
    const texts = await page.text('.list');
    for (const prompt of ['English French Arabic', 'A second rendered prompt.', 'Prompt with an in-turn editor outside its content.']) {
      assert.ok(texts.includes(prompt));
    }
    assert.doesNotMatch(texts, /HIDDEN|UNRELATED|SPOOFED|ASSISTANT|UNSENT|MISLABELED/u);
    await page.click('.jump', '', 1);
    assert.ok(await until(() => page.evaluate('document.querySelector(\'[data-message-id="compat-user-two"]\').getBoundingClientRect().top < 170'),
      'jump to a nested user wrapper'));
  });

  await t.test('native capture redirects a legacy shadow field but misses every Navigator editor', async () => {
    await page.evaluate(String.raw`
      (() => {
        const composer = document.getElementById('pending-conversation-input');
        window.hostKeys = 0;
        window.hostPaste = 0;
        window.addEventListener('keydown', (event) => {
          window.hostKeys += 1;
          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && event.target instanceof Element &&
              !event.target.matches('input,textarea,[contenteditable="true"]')) composer.focus();
        }, true);
        document.addEventListener('keydown', () => { window.hostKeys += 1; }, true);
        document.addEventListener('paste', () => { window.hostPaste += 1; }, true);
        const legacy = document.createElement('div');
        const root = legacy.attachShadow({ mode: 'closed' });
        const field = document.createElement('input');
        root.append(field);
        field.addEventListener('keydown', (event) => event.stopPropagation());
        document.body.append(legacy);
        window.legacyProbe = { field, legacy };
        field.focus();
      })()
    `);
    await keyPress(page, 'x', 88, { text: 'x' });
    assert.equal(await page.evaluate('legacyProbe.field.value'), '');
    assert.ok(await page.evaluate('window.hostKeys > 0'));
    assert.equal(await page.evaluate('document.activeElement.id'), 'pending-conversation-input');
    await page.evaluate('legacyProbe.legacy.remove(); window.hostKeys = 0; document.getElementById("pending-conversation-input").value = "HOST DRAFT";');

    await page.click('.search input');
    for (const char of 'abc') await keyPress(page, char, char.toUpperCase().charCodeAt(0), { text: char });
    await keyPress(page, 'Backspace', 8);
    await keyPress(page, 'ArrowLeft', 37);
    await expectField(page, '.search input', 'ab');
    assert.equal(await page.shadow(function () { return this.querySelector('.search input').selectionStart; }), 1);
    await replaceField(page, '.search input', 'Français العربية English');
    await keyPress(page, 'Escape', 27);
    await expectField(page, '.search input', '');

    await page.click('.tab', 'Collections');
    await page.click('button', 'New collection');
    await replaceField(page, '.dialog input.field', 'Café العربية English');
    await keyPress(page, 'Enter', 13);
    await expectIncludes(page, '.list', 'Café العربية English');
    await page.click('button', 'Rename Café العربية English');
    await replaceField(page, '.dialog input.field', 'Renommé');
    await keyPress(page, 'Enter', 13);
    await expectIncludes(page, '.list', 'Renommé');

    await page.click('.tab', 'Anchors');
    await page.click('button', 'Select anchor');
    await clickPage(page, '#compat-heading', true);
    assert.ok(await until(() => page.surface(function () {
      return !this.querySelector('.anchor-outline').hidden;
    }), 'heading hover highlight'));
    await clickPage(page, '#compat-heading');
    await expectText(page, '.anchor-kind', 'Heading');
    assert.ok(await page.surface(function () { return !this.querySelector('.anchor-outline').hidden; }));
    await replaceField(page, '.dialog input.field', 'Titre العربية');
    await keyPress(page, 'Tab', 9);
    assert.equal(await page.shadow(function () { return this.activeElement?.tagName; }), 'TEXTAREA');
    await page.input('Description Français العربية');
    await expectField(page, '.dialog textarea', 'Description Français العربية');
    await page.click('button', 'Save anchor');
    await expectIncludes(page, '.list', 'Titre العربية');
    await replaceField(page, '.search input', 'Français');
    await expectText(page, '.count', '1 matching anchor · 1 total');
    await keyPress(page, 'Escape', 27);
    await expectField(page, '.search input', '');
    await page.click('button', 'Edit anchor Titre العربية');
    await keyPress(page, 'Escape', 27);
    assert.ok(await page.shadow(function () { return !this.querySelector('.dialog').open; }));
    assert.equal(await page.evaluate('window.hostKeys'), 0);
    assert.equal(await page.evaluate('document.getElementById("pending-conversation-input").value'), 'HOST DRAFT');
    await page.click('.search input');
    await page.input('fixture-clipboard');
    await keyPress(page, 'a', 65, { modifiers: 2, commands: ['SelectAll'] });
    await keyPress(page, 'c', 67, { modifiers: 2, commands: ['Copy'] });
    await keyPress(page, 'Backspace', 8);
    await expectField(page, '.search input', '');
    await keyPress(page, 'v', 86, { modifiers: 2, commands: ['Paste'] });
    await expectField(page, '.search input', 'fixture-clipboard');
    assert.equal(await page.evaluate('window.hostPaste'), 0);
    assert.equal(await page.evaluate('window.hostKeys'), 0);
    await keyPress(page, 'Escape', 27);
  });

  await t.test('anchors resolve within nested assistant wrappers and scroll their actual timeline', async () => {
    await page.click('.tab', 'Anchors');
    await replaceField(page, '.search input', '');
    await saveAnchor(page, '#compat-paragraph', 'Paragraph', 'Nested paragraph');
    await saveAnchor(page, '#compat-code', 'Code block', 'Nested code');
    await saveAnchor(page, '#compat-table td', 'Table', 'Nested table');
    await saveAnchor(page, '#compat-diagram svg', 'Diagram', 'Nested diagram');
    await saveAnchor(page, '#compat-chart canvas', 'Chart', 'Nested chart');
    await saveAnchor(page, '#compat-image img', 'Image', 'Nested image');
    await expectText(page, '.count', '7 anchors');
    await page.evaluate('document.getElementById("compat-scroll").scrollTop = 0;');
    const row = await page.shadow(function () {
      return [...this.querySelectorAll('.anchor-row .jump')].findIndex((jump) => jump.querySelector('strong').textContent === 'Nested diagram');
    });
    await page.click('.anchor-row .jump', '', row);
    await expectJump(page, '#compat-diagram', false);
    await until(() => page.evaluate('document.getElementById("compat-scroll").scrollTop > 400'), 'timeline scroll');
    await page.click('button', 'Select anchor');
    await page.evaluate('document.querySelectorAll("#compat-thread [data-message-id],[data-turn-id]").forEach((el) => { el.removeAttribute("data-message-id"); el.removeAttribute("data-turn-id"); });');
    await clickPage(page, '#compat-heading');
    await expectIncludes(page, '.activity', 'No stable message or turn identifier');
    await page.click('button', 'Cancel selection');
  });

  await t.test('left dock avoids the native rail and composer, resizes rightward and restores the page', async () => {
    const geometry = () => page.surface(function () {
      const frame = this.querySelector('iframe').getBoundingClientRect();
      const rail = document.querySelector('aside').getBoundingClientRect();
      const composer = document.querySelector('[data-thread-composer-backdrop]').getBoundingClientRect();
      const timeline = document.getElementById('compat-scroll').getBoundingClientRect();
      return { x: frame.left, y: frame.top, width: frame.width, right: frame.right, bottom: frame.bottom,
        rail: rail.right, composerTop: composer.top, composerLeft: composer.left, timeline: timeline.left };
    });
    const desktop = await geometry();
    assert.equal(desktop.width, 400);
    assert.ok(desktop.x >= desktop.rail && desktop.right <= desktop.timeline);
    assert.ok(desktop.right <= desktop.composerLeft || desktop.bottom <= desktop.composerTop);
    const point = await page.shadow(function () {
      const grip = this.querySelector('.resize').getBoundingClientRect();
      const frame = this.querySelector('.resize').ownerDocument.defaultView.frameElement.getBoundingClientRect();
      return { x: frame.left + grip.left + grip.width / 2, y: frame.top + grip.top + grip.height / 2 };
    });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x + 36, y: point.y, button: 'left', buttons: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x + 36, y: point.y, button: 'left', clickCount: 1 });
    assert.ok(await until(async () => (await geometry()).width > 420, 'rightward pointer resize'));
    await keyPress(page, 'ArrowRight', 39);
    assert.ok(await until(async () => (await geometry()).width >= 445, 'rightward keyboard resize'));
    await page.click('button', 'Collapse navigator');
    assert.equal((await geometry()).width, 44);
    assert.ok((await geometry()).x < 260);
    assert.equal(await page.evaluate('document.querySelector("main").style.paddingLeft'), '12px');
    await page.click('button', 'Expand ChatGPT Navigator');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 620, height: 680, deviceScaleFactor: 1, mobile: false });
    await until(async () => { const bounds = await geometry(); return bounds.right <= 620 && bounds.bottom <= bounds.composerTop; },
      'responsive placement above the composer');
    await page.click('button', 'Close navigator');
    assert.deepEqual(await page.roots(), []);
    assert.equal(await page.evaluate('document.querySelector("main").style.paddingLeft'), '12px');
  });
  assert.deepEqual(requests.filter((url) => new URL(url).pathname !== '/favicon.ico'), []);
});
