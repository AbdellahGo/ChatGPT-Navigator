import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export async function until(fn, description, ms = 5000) {
  const end = Date.now() + ms;
  let error;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (failure) {
      error = failure;
    }
    await delay(55);
  }
  throw new Error('Timed out waiting for ' + description, { cause: error });
}

export class Browser extends EventEmitter {
  #pending = new Map();
  #next = 0;
  #tail = Buffer.alloc(0);
  #closed = false;
  #stream;
  #child;
  #log = '';

  constructor(profile) {
    super();
    const windows = process.platform === 'win32';
    const paths = windows ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
    const executable = process.env.NAVIGATOR_TEST_CHROME || paths.find((path) => existsSync(path));
    if (!executable) throw new Error('Chrome executable not found. Set NAVIGATOR_TEST_CHROME.');
    const args = ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
      '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--disable-component-update', '--disable-sync', '--metrics-recording-only', '--disable-default-apps',
      '--disable-crashpad-for-testing',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--window-size=1280,950', 'about:blank'];
    if (process.env.NAVIGATOR_TEST_NO_SANDBOX === '1') args.splice(-1, 0, '--no-sandbox');
    if (windows) {
      const bridge = fileURLToPath(new URL('windows-chrome-pipe.py', import.meta.url));
      this.#child = spawn(process.env.NAVIGATOR_TEST_PYTHON || 'python', [bridge, executable, ...args],
        { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } else {
      this.#child = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    }
    this.#stream = windows ? this.#child.stdin : this.#child.stdio[3];
    const output = windows ? this.#child.stdout : this.#child.stdio[4];
    output.on('data', (data) => this.#receive(data));
    this.#stream.on('error', (error) => this.#stop(error));
    this.#child.stderr.on('data', (data) => { this.#log = (this.#log + data.toString()).slice(-3200); });
    this.#child.on('error', (error) => this.#stop(error));
    this.#child.on('exit', (code) => this.#stop(new Error('Chrome closed (' + code + ')\n' + this.#log)));
  }

  send(method, params = {}, sessionId) {
    if (this.#closed) return Promise.reject(new Error('Chrome is closed\n' + this.#log));
    const id = ++this.#next;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('CDP timed out: ' + method + '\n' + this.#log));
      }, 8000);
      this.#pending.set(id, { resolve, reject, timeout, method });
      this.#stream.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  async close() {
    if (this.#closed) return;
    const exited = once(this.#child, 'exit').catch(() => undefined);
    await this.send('Browser.close').catch(() => undefined);
    this.#stream.end();
    await Promise.race([exited, delay(2500, undefined, { ref: false })]);
    if (!this.#closed) this.#child.kill();
  }

  #receive(data) {
    let buffer = Buffer.concat([this.#tail, data]);
    let index;
    while ((index = buffer.indexOf(0)) !== -1) {
      const message = JSON.parse(buffer.subarray(0, index).toString());
      buffer = buffer.subarray(index + 1);
      const waiter = this.#pending.get(message.id);
      if (waiter) {
        this.#pending.delete(message.id);
        clearTimeout(waiter.timeout);
        if (message.error) waiter.reject(new Error(waiter.method + ': ' + JSON.stringify(message.error)));
        else waiter.resolve(message.result);
      } else if (message.method) this.emit(message.method, message.params, message.sessionId);
    }
    this.#tail = buffer;
  }

  #stop(error) {
    this.#closed = true;
    for (const waiter of this.#pending.values()) {
      clearTimeout(waiter.timeout);
      waiter.reject(error);
    }
    this.#pending.clear();
  }
}

export class Page {
  constructor(browser, targetId, sessionId) {
    this.browser = browser;
    this.targetId = targetId;
    this.sessionId = sessionId;
  }

  static async create(browser, fixtures, requests,
    policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'self'") {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(browser, targetId, sessionId);
    const serve = (event, sender) => {
      if (sender !== sessionId) return;
      const fixture = fixtures.get(event.request.url);
      const { requestId } = event;
      if (!fixture) requests.push(event.request.url);
      const response = fixture
        ? page.send('Fetch.fulfillRequest', { requestId, responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: new URL(event.request.url).pathname.startsWith('/backend-api/')
              ? 'application/json' : 'text/html; charset=utf-8' },
            { name: 'Content-Security-Policy', value: policy },
          ], body: Buffer.from(fixture).toString('base64') })
        : page.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      void response.catch(() => undefined);
    };
    browser.on('Fetch.requestPaused', serve);
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await page.send('Page.enable');
    await page.send('DOM.enable');
    return page;
  }

  send(method, params) {
    return this.browser.send(method, params, this.sessionId);
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await until(() => this.evaluate('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"'), url);
  }

  async evaluate(expression) {
    const answer = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description || answer.exceptionDetails.text);
    return answer.result.value;
  }

  async trigger(id) {
    const { targetInfos } = await this.browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const url = await this.evaluate('location.href');
    const tab = targetInfos.find((target) => target.url === url);
    await this.browser.send('Extensions.triggerAction', { id, targetId: tab?.targetId ?? this.targetId });
  }

  async surfaces() {
    const { root } = await this.send('DOM.getDocument', { depth: -1, pierce: true });
    const controls = [];
    let overlay;
    function visit(node, inPanel = false) {
      for (const shadow of node.shadowRoots ?? []) {
        if (shadow.shadowRootType === 'closed') {
          if (inPanel) controls.push(shadow.nodeId);
          else if (shadow.children?.some((child) => child.nodeName === 'IFRAME' && child.attributes?.includes('ChatGPT Navigator'))) {
            overlay = shadow.nodeId;
          }
        }
        visit(shadow, inPanel);
      }
      if (node.contentDocument && node.nodeName === 'IFRAME' && node.attributes?.includes('ChatGPT Navigator')) {
        visit(node.contentDocument, true);
      }
      for (const child of node.children ?? []) visit(child, inPanel);
    }
    visit(root);
    return { controls, overlay };
  }

  async roots() {
    return (await this.surfaces()).controls;
  }

  async shadow(body, ...args) {
    const root = (await this.roots())[0];
    return this.callRoot(root, body, args);
  }

  async surface(body, ...args) {
    return this.callRoot((await this.surfaces()).overlay, body, args);
  }

  async callRoot(root, body, args) {
    if (!root) return undefined;
    const { object } = await this.send('DOM.resolveNode', { nodeId: root });
    try {
      const answer = await this.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: body.toString(),
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      });
      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.text);
      return answer.result.value;
    } finally {
      await this.send('Runtime.releaseObject', { objectId: object.objectId }).catch(() => undefined);
    }
  }

  async click(selector, label = '', offset = 0) {
    const point = await until(() => this.shadow(function (selector, label, offset) {
      const item = [...this.querySelectorAll(selector)].filter((element) => !label ||
        (element.getAttribute('aria-label') || element.textContent.trim()) === label)[offset];
      if (!item || item.disabled || !item.checkVisibility()) return null;
      item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const rect = item.getBoundingClientRect();
      const frame = item.ownerDocument.defaultView.frameElement.getBoundingClientRect();
      return { x: frame.left + rect.x + rect.width / 2, y: frame.top + rect.y + rect.height / 2 };
    }, selector, label, offset), label || selector);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  }

  async text(selector) {
    return this.shadow(function (selector) { return this.querySelector(selector)?.textContent; }, selector);
  }

  async input(text) {
    await this.send('Input.insertText', { text });
  }
}

