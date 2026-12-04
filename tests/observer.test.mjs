import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { observeConversation } = require('../.build/compiled/content/observer.js');

test('observer debounces message changes and releases observers, timers and browser listeners on close', async (t) => {
  const mock = [];
  class ElementStub {
    matches() { return true; }
    querySelector() { return null; }
    closest() { return null; }
  }
  const nativeObserver = globalThis.MutationObserver;
  const nativeElement = globalThis.Element;
  globalThis.Element = ElementStub;
  globalThis.MutationObserver = class {
    disconnected = false;
    constructor(callback) { this.callback = callback; mock.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
  t.after(() => {
    if (nativeObserver) globalThis.MutationObserver = nativeObserver;
    else delete globalThis.MutationObserver;
    if (nativeElement) globalThis.Element = nativeElement;
    else delete globalThis.Element;
  });
  const window = new EventTarget();
  window.navigation = new EventTarget();
  const mode = new EventTarget();
  window.matchMedia = () => mode;
  const document = { body: new ElementStub(), documentElement: new ElementStub(),
    defaultView: window, querySelectorAll: () => [] };
  const controller = new AbortController();
  const calls = { scan: 0, route: 0, theme: 0 };
  observeConversation(document, () => { calls.scan += 1; }, () => { calls.route += 1; },
    () => { calls.theme += 1; }, controller.signal);
  const event = { type: 'childList', target: document.body, addedNodes: [new ElementStub()], removedNodes: [] };
  mock[0].callback([event]);
  mock[0].callback([event]);
  assert.equal(calls.scan, 0);
  await delay(155);
  assert.equal(calls.scan, 1);
  window.dispatchEvent(new Event('popstate'));
  window.navigation.dispatchEvent(new Event('currententrychange'));
  mode.dispatchEvent(new Event('change'));
  assert.deepEqual(calls, { scan: 1, route: 2, theme: 1 });
  mock[0].callback([event]);
  controller.abort();
  mode.dispatchEvent(new Event('change'));
  window.dispatchEvent(new Event('pageshow'));
  window.navigation.dispatchEvent(new Event('currententrychange'));
  await delay(155);
  assert.ok(mock.every((observer) => observer.disconnected));
  assert.deepEqual(calls, { scan: 1, route: 2, theme: 1 });
});

