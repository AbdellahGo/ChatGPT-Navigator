import { conversation, isChatPage, type Conversation } from '../security/validation';
import type { SavedAnchor } from '../security/anchors';
import { type Mutation, type SavedMessage } from '../storage/model';
import { Sidebar } from '../components/sidebar';
import { changeSaved, openConversation, pendingMessage, savedState } from './client';
import {
  anchorProblem, conversationArea, conversationLoading, hasRenderedMessageMarker, readConversation, theme, type RenderedMessage,
} from './dom-adapter';
import { MessageIndex, resolveSaved, type IndexedMessage } from './message-index';
import { Navigation } from './navigation';
import { observeConversation } from './observer';
import { resolveAnchor } from './anchors/locator';
import { AnchorSelection } from './anchors/selection';

interface Instance {
  reveal(): void;
}
const slot = globalThis as typeof globalThis & { __chatGptNavigatorInstance?: Instance };

function sameIndex(a: IndexedMessage[], b: IndexedMessage[]): boolean {
  return a.length === b.length && a.every((message, index) => {
    const other = b[index];
    return message.element === other?.element && message.key === other.key && message.text === other.text &&
      message.turnId === other.turnId && message.messageId === other.messageId;
  });
}

function start(): void {
  if (window !== window.top || !isChatPage(location.href)) return;
  if (slot.__chatGptNavigatorInstance) {
    slot.__chatGptNavigatorInstance.reveal();
    return;
  }
  const life = new AbortController();
  const index = new MessageIndex();
  let currentUrl = '';
  let chat: Conversation | undefined;
  let messages: IndexedMessage[] = [];
  let lastRendered: RenderedMessage[] = [];
  let outgoing = new WeakMap<HTMLElement, RenderedMessage>();
  let outgoingBlocked = false;
  let selected: SavedMessage | SavedAnchor | undefined;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;
  let routeVersion = 0;
  let notice = '';
  const navigator = new Navigation((key) => panel.setActive(key), (rect) => panel.drawAnchorOutline(rect, true));
  const panel = new Sidebar({
    close: () => life.abort(),
    refresh: () => {
      clearNotice();
      if (selected) waitFor(selected);
      else scan();
      void refreshState();
    },
    top: () => {
      if (!navigator.top(conversationArea(document))) setNotice('The conversation scroll area is unavailable.');
    },
    jump: (message) => {
      selection.stop();
      clearSelection();
      clearNotice();
      const expectedConversation = chat?.url;
      scan();
      // Re-resolve the row before jumping. A virtualized view can reuse a
      // connected element for a different prompt before its observer fires.
      const target = expectedConversation === chat?.url && messages.find((item) => item.key === message.key);
      if (!target || !navigator.jump(target)) {
        setNotice('That message is not currently mounted. Scroll until it appears, then select it again.');
      }
    },
    open: (item) => {
      selection.stop();
      clearSelection();
      const here = 'favorite' in item ? item.conversationId === chat?.id : item.url === chat?.url;
      if (here) {
        waitFor(item);
      } else {
        setNotice('Opening conversation. Click the extension icon again after it loads to jump to the saved message.');
        void openConversation(item.key).catch(() => {
          if (!life.signal.aborted) setNotice('Could not open the saved conversation.');
        });
      }
    },
    startAnchors: () => {
      const area = anchorArea();
      if (!area) {
        setNotice(!conversationArea(document) ? 'No conversation root was detected.' :
          outgoingBlocked ? 'The conversation is switching. Try again when the new response is rendered.' :
            'Open a saved conversation before selecting an anchor.');
        return;
      }
      clearSelection();
      clearNotice();
      navigator.clearHighlight();
      selection.start();
      if (!hasRenderedMessageMarker(area)) setNotice(anchorProblem(area));
    },
    stopAnchors: () => selection.stop(),
    stepAnchor: (direction) => selection.step(direction),
    useAnchorTarget: () => selection.useHighlighted(),
    useAnchorText: () => selection.useText(),
    write: async (mutation: Mutation) => {
      if (life.signal.aborted) return false;
      const current = ++revision;
      try {
        const state = await changeSaved(mutation);
        if (!life.signal.aborted && current === revision) {
          panel.updateState(state);
          if (mutation.action === 'reset') {
            selection.stop();
            clearSelection();
            navigator.clearHighlight();
            setNotice('All Navigator data was deleted.');
          } else if (mutation.action === 'delete-anchor' && selected?.key === mutation.key) {
            clearSelection();
            clearNotice();
          }
        }
        return true;
      } catch {
        if (!life.signal.aborted) {
          setNotice('Could not save this change. Refresh the navigator state and try again.');
          void refreshState();
        }
        return false;
      }
    },
  }, life.signal);
  const selection = new AnchorSelection({
    area: anchorArea,
    sidebar: panel.host,
    outline: (rect) => panel.drawAnchorOutline(rect),
    mode: (active) => {
      panel.setAnchorMode(active);
      if (!active) clearNotice();
    },
    reveal: (element) => { navigator.reveal(element); },
    selected: (target, bounds) => {
      if (chat && anchorArea()) panel.createAnchor(chat.url, target, bounds);
    },
    notice: setNotice,
  });

  const handle: Instance = {
    reveal: () => {
      panel.reveal();
    },
  };
  slot.__chatGptNavigatorInstance = handle;

  function setNotice(message: string): void {
    notice = message;
    panel.setStatus(message);
  }

  function clearNotice(): void {
    if (notice) setNotice('');
  }

  function clearSelection(): void {
    selected = undefined;
    if (pendingTimer !== undefined) clearTimeout(pendingTimer);
    pendingTimer = undefined;
  }

  function anchorArea(): HTMLElement | null {
    return !life.signal.aborted && !outgoingBlocked && chat && conversation(location.href)?.url === chat.url
      ? conversationArea(document) : null;
  }

  function waitFor(message: SavedMessage | SavedAnchor): void {
    clearSelection();
    if ('favorite' in message) scan();
    if (life.signal.aborted) return;
    selected = message;
    if (!('favorite' in message)) {
      setNotice('Looking for the saved anchor in this conversation.');
      retryAnchor(message, 0);
      return;
    }
    if (trySelection()) return;
    setNotice('Looking for the saved message in this conversation…');
    pendingTimer = setTimeout(() => {
      pendingTimer = undefined;
      if (selected) setNotice('Saved message unavailable in the rendered chat. It may have been removed or be on another branch. Scroll or refresh to try again.');
    }, 5000);
    scan();
  }

  function trySelection(): boolean {
    if (!selected || !('favorite' in selected)) return false;
    const target = resolveSaved(selected, chat?.id, messages);
    if (!target || !navigator.jump(target)) return false;
    clearSelection();
    clearNotice();
    return true;
  }

  function retryAnchor(anchor: SavedAnchor, attempt: number): void {
    if (life.signal.aborted || selected?.key !== anchor.key) return;
    const target = resolveAnchor(anchorArea(), chat, anchor);
    if (typeof target === 'object' && navigator.jumpTo(target.element, target.range)) {
      clearSelection();
      clearNotice();
      return;
    }
    const delay = [180, 400, 800, 1400, 2200][attempt];
    if (delay === undefined) {
      pendingTimer = undefined;
      setNotice(target === 'ambiguous'
        ? 'Anchor unavailable: several elements match its saved location.'
        : 'Anchor unavailable in the rendered conversation. Scroll to load the response, or check the branch and refresh.');
      return;
    }
    pendingTimer = setTimeout(() => retryAnchor(anchor, attempt + 1), delay);
  }

  function syncRoute(): boolean {
    if (location.href === currentUrl) return false;
    currentUrl = location.href;
    if (!isChatPage(currentUrl)) {
      life.abort();
      return true;
    }
    const next = conversation(currentUrl);
    if (next?.url === chat?.url && routeVersion > 0) return false;
    routeVersion += 1;
    selection.stop();
    if (chat?.id && next?.id !== chat.id) {
      for (const message of lastRendered) outgoing.set(message.element, message);
    }
    chat = next;
    outgoingBlocked = true;
    clearSelection();
    clearNotice();
    navigator.close();
    messages = [];
    lastRendered = [];
    panel.updateIndex(chat, messages, true);
    return true;
  }

  function scan(): void {
    syncRoute();
    if (life.signal.aborted) return;
    const area = conversationArea(document);
    outgoingBlocked = false;
    const rendered = readConversation(area).filter((message) => {
      const before = outgoing.get(message.element);
      if (!before) return true;
      if (before.messageId === message.messageId && before.turnId === message.turnId && before.text === message.text) {
        outgoingBlocked = true;
        return false;
      }
      outgoing.delete(message.element);
      return true;
    });
    lastRendered = rendered;
    const updated = index.build(rendered, chat?.id ?? 'unsaved');
    panel.setContext(updated.length ? '' : !area ? 'No conversation root was detected.' :
      conversationLoading(document) ? 'The conversation is still loading. Wait for the messages, then refresh if needed.' : '');
    panel.refreshLayout();
    if (!sameIndex(messages, updated)) {
      messages = updated;
      panel.updateIndex(chat, messages, true);
    }
    navigator.update(messages, area);
    trySelection();
  }

  async function refreshState(checkPending = false): Promise<void> {
    const version = revision;
    const route = routeVersion;
    try {
      const state = await savedState();
      if (life.signal.aborted || version !== revision) return;
      panel.updateState(state);
      if (!checkPending || route !== routeVersion) return;
      const key = await pendingMessage();
      if (life.signal.aborted || route !== routeVersion || version !== revision) return;
      const message = state.saved.find((item) => item.key === key) ?? state.anchors.find((item) => item.key === key);
      if (key === 'unavailable') setNotice('The saved conversation did not open. It may have been removed or access may have changed.');
      if (message) waitFor(message);
    } catch {
      if (!life.signal.aborted) setNotice('Navigator storage is unavailable. Close and activate the extension again.');
    }
  }

  life.signal.addEventListener('abort', () => {
    selection.stop();
    navigator.close();
    clearSelection();
    messages = [];
    lastRendered = [];
    outgoing = new WeakMap();
    if (slot.__chatGptNavigatorInstance === handle) delete slot.__chatGptNavigatorInstance;
  }, { once: true });
  const appearance = () => panel.setTheme(theme(document));
  appearance();
  observeConversation(document, scan, () => {
    if (syncRoute() && !life.signal.aborted) scan();
  }, appearance, life.signal);
  window.addEventListener('focus', () => void refreshState(), { signal: life.signal });
  scan();
  void refreshState(true);
}

start();

