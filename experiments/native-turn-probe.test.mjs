import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Browser } from '../tests/cdp.mjs';

// about:blank, a synthetic route binding and a fake host list. No ChatGPT or extension code.
test('one list request must mount and reveal the exact previously absent prompt', async () => {
  assert.notEqual(process.env.NAVIGATOR_TEST_NO_SANDBOX, '1');
  const source = await readFile(new URL('./native-turn-probe.js', import.meta.url), 'utf8');
  const profile = await mkdtemp(join(tmpdir(), 'navigator-native-trial-'));
  const browser = new Browser(profile);
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const execution = await browser.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
      expression: `(async () => {
        const [chat, wanted, neighbor] = [1, 2, 3].map(n => '00000000-0000-4000-8000-00000000000' + n);
        const location = new URL('https://chatgpt.com/c/' + chat);
        ${source}
        const region = document.createElement('main');
        region.setAttribute('role', 'region');
        region.setAttribute('data-app-action-timeline-scroll', '');
        document.body.append(region);
        const thread = region.appendChild(document.createElement('article'));
        thread.setAttribute('data-chatgpt-conversation-selection-target', chat);
        const owner = { memoizedProps: {} }, root = { stateNode: {} };
        root.stateNode.current = root;
        owner.return = root;
        function mount(id) {
          thread.replaceChildren();
          const row = thread.appendChild(document.createElement('section'));
          row.setAttribute('data-turn-key', id);
          const unit = row.appendChild(document.createElement('div'));
          unit.setAttribute('data-accepted-prompt-id', id);
          const bubble = unit.appendChild(document.createElement('p'));
          bubble.setAttribute('data-user-message-bubble', '');
          bubble.textContent = 'Synthetic question';
          bubble.__reactFiber$fixture = owner.child = { return: owner };
          root.child = owner;
          return bubble;
        }
        const trial = prepareNativeTurnDiagnostic(location.href, mount(wanted));
        const already = await trial.jump();
        mount(neighbor);
        const absent = trial.state();
        const missing = await trial.jump();
        let calls = 0, selected = false;
        const entries = [{ turnKey: wanted, turn: { messageIds: [wanted] } }];
        const api = { scrollToKey(key, pick, options) {
          calls++;
          if (key !== wanted || options.align !== 'top') throw Error('Wrong request');
          const timer = setTimeout(() => {
            const bubble = mount(key);
            selected = pick(bubble.closest('section')) === bubble;
          }, 70);
          options.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        }};
        owner.memoizedProps = { conversationId: chat, entries, turnListApi: api };
        entries.push(entries[0]);
        const duplicate = await trial.jump();
        entries.pop();
        const result = await trial.jump();
        mount(neighbor);
        const pending = trial.jump();
        trial.cancel();
        const cancelled = await pending;
        await new Promise(resolve => setTimeout(resolve, 120));
        const afterCancel = trial.state();
        location.pathname = '/c/' + neighbor;
        const switched = await trial.jump();
        return { already, absent, missing, duplicate, result, cancelled, afterCancel, switched, calls, selected };
      })()` }, sessionId);
    if (execution.exceptionDetails) throw Error(execution.exceptionDetails.exception?.description);
    const r = execution.result.value;
    assert.equal(r.already.status, 'visible');
    assert.equal(r.absent.status, 'unmounted');
    assert.equal(r.missing.status, 'matching-owner-unavailable');
    assert.equal(r.duplicate.discovery.capabilities.scrollToKey, 'ambiguous-candidates');
    assert.equal(r.missing.nativeCalls, 0);
    assert.equal(r.duplicate.nativeCalls, 0);
    assert.equal(r.result.exactVisible, true);
    assert.equal(r.result.nativeCalls, 1);
    assert.equal(r.selected, true);
    assert.equal(r.cancelled.status, 'cancelled');
    assert.equal(r.afterCancel.status, 'unmounted');
    assert.equal(r.switched.status, 'route-or-timeline-changed');
    assert.equal(r.calls, 2);
    console.log('Synthetic host only:', r.result);
  } finally {
    await browser.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 })
      .catch(() => console.warn('Chrome retained a temporary synthetic-profile file.'));
  }
});
