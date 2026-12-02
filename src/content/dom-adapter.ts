import { isIdentifier } from '../security/validation';

const ROLE = '[data-message-author-role]';
const TURN = '[data-turn]';
const USER = '[data-message-author-role="user"], [data-turn="user"]';
const TEXT = ['[data-message-content]', '.user-message-bubble-color .whitespace-pre-wrap', '.whitespace-pre-wrap', '.user-message-bubble-color'];
const HIDDEN = '[hidden], [aria-hidden="true"], [inert]';
const ATTACHMENTS = '[data-attachment-id], [data-testid*="attachment"], [data-testid*="file-preview"]';
const EXCLUDED = [
  ROLE, TURN, HIDDEN, 'button', '[role="button"]', 'input', 'textarea', 'select', 'form',
  '[contenteditable]', 'script', 'style', 'template', 'svg', 'iframe', 'object',
  ATTACHMENTS, '.sr-only',
].join(', ');
const EDITOR = 'textarea, [contenteditable="true"], [role="textbox"]';
const AREA = 'main, [role="main"]';
const THREAD = '#thread, [data-testid="conversation-thread"]';
const RELEVANT = [USER, AREA, THREAD].join(', ');

export interface RenderedMessage {
  element: HTMLElement;
  text: string;
  messageId: string | undefined;
  turnId: string | undefined;
}

export function conversationArea(document: Document): HTMLElement | null {
  const main = document.querySelector<HTMLElement>(AREA);
  if (!main) return null;
  return main.matches(THREAD) ? main : main.querySelector<HTMLElement>(THREAD) ?? main;
}

function rendered(element: HTMLElement): boolean {
  if (element.closest(HIDDEN)) return false;
  if (element.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) === false) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.visibility !== 'hidden' && style?.display !== 'none';
}

function readText(root: HTMLElement): string {
  const parts: string[] = [];
  const view = root.ownerDocument.defaultView;
  function visit(parent: HTMLElement): void {
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) parts.push(child.nodeValue ?? '');
      else if (child instanceof HTMLElement && !child.matches(EXCLUDED)) {
        const style = view?.getComputedStyle(child);
        if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' ||
            style?.opacity === '0' || style?.contentVisibility === 'hidden') continue;
        if (child.tagName === 'BR') parts.push('\n');
        else {
          const block = /^(ADDRESS|BLOCKQUOTE|DIV|H[1-6]|LI|OL|P|PRE|UL)$/u.test(child.tagName);
          if (block && parts.length) parts.push('\n');
          visit(child);
          if (block) parts.push('\n');
        }
      }
    }
  }
  visit(root);
  return parts.join('').trim();
}

function identifier(element: Element | null, attribute: string): string | undefined {
  const id = element?.getAttribute(attribute);
  return isIdentifier(id) ? id : undefined;
}

export function readConversation(area: HTMLElement | null): RenderedMessage[] {
  if (!area) return [];
  const messages: RenderedMessage[] = [];
  for (const element of area.querySelectorAll<HTMLElement>(USER)) {
    if (!(element instanceof HTMLElement)) continue;
    const turn = element.closest<HTMLElement>(TURN);
    const role = element.getAttribute('data-message-author-role');
    const authorParent = element.parentElement?.closest(ROLE);
    if ((role !== null && role !== 'user') || authorParent ||
        (turn && turn.getAttribute('data-turn') !== 'user') || !rendered(element)) continue;

    // Prefer the explicit author wrapper when a turn provides both markers.
    if (!role && element.querySelector(ROLE)) continue;
    if ((turn ?? element).querySelector(EDITOR)) continue;
    let textRoot: HTMLElement | undefined;
    for (const selector of TEXT) {
      textRoot = [...element.querySelectorAll<HTMLElement>(selector)].find((candidate) =>
        !candidate.closest(ATTACHMENTS + ', form, [contenteditable], [role="textbox"], .sr-only') &&
        (role ? candidate.closest(ROLE) === element : candidate.closest(TURN) === element) && rendered(candidate));
      if (textRoot) break;
    }
    const text = textRoot ? readText(textRoot) : '';
    const messageId = identifier(element, 'data-message-id');
    const turnId = identifier(turn, 'data-turn-id');
    if (!text && !messageId && !turnId) continue;
    messages.push({ element, text, messageId, turnId });
  }
  return messages;
}

function relevantNode(node: Node): boolean {
  return node instanceof Element && (node.matches(RELEVANT) || !!node.querySelector(RELEVANT));
}

export function affectsConversation(change: MutationRecord, area: HTMLElement | null): boolean {
  const target = change.target instanceof Element ? change.target : change.target.parentElement;
  if (!target) return false;
  if (change.type === 'attributes' && change.oldValue === 'user' &&
      (change.attributeName === 'data-message-author-role' || change.attributeName === 'data-turn')) {
    return !!area?.contains(target);
  }
  const author = target.closest(ROLE);
  if (author && author.getAttribute('data-message-author-role') !== 'user') return false;
  const turn = target.closest(TURN);
  if (turn && turn.getAttribute('data-turn') !== 'user') return false;
  if (target.closest(USER)) return !!area?.contains(target);
  if (change.type === 'attributes') {
    return target === area || !!area?.contains(target) && (
      change.attributeName === 'data-message-author-role' || change.attributeName === 'data-turn' ||
      !!target.querySelector(USER)
    );
  }
  if (change.type !== 'childList') return false;
  if (area && !area.isConnected) return true;
  return [...change.addedNodes, ...change.removedNodes].some(relevantNode);
}

export const OBSERVED_ATTRIBUTES = [
  'data-message-id', 'data-turn-id', 'data-message-author-role', 'data-turn', 'class', 'style', 'hidden', 'aria-hidden', 'inert',
];

export function theme(document: Document): 'light' | 'dark' {
  for (const element of [document.documentElement, document.body]) {
    const marker = element?.getAttribute('data-theme');
    const declared = element?.style.colorScheme;
    if (marker === 'dark' || declared === 'dark' || element?.classList.contains('dark')) return 'dark';
    if (marker === 'light' || declared === 'light' || element?.classList.contains('light')) return 'light';
  }
  return document.defaultView?.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function scrollContainer(start: HTMLElement | null): HTMLElement | null {
  if (!start) return null;
  const view = start.ownerDocument.defaultView;
  let candidate: HTMLElement | null = null;
  for (let element: HTMLElement | null = start; element && element !== start.ownerDocument.body; element = element.parentElement) {
    if (!/^(auto|scroll|overlay)$/u.test(view?.getComputedStyle(element).overflowY ?? '')) continue;
    if (element.scrollHeight > element.clientHeight + 1) return element;
    candidate ??= element;
  }
  const viewport = start.ownerDocument.scrollingElement as HTMLElement | null;
  if (viewport && viewport.scrollHeight > viewport.clientHeight + 1) return viewport;
  return candidate ?? viewport;
}

export function topInset(document: Document, scroller: HTMLElement): number {
  const area = conversationArea(document);
  const viewportTop = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  const header = area?.closest(AREA)?.querySelector<HTMLElement>('header, [role="banner"]');
  if (header) {
    const style = document.defaultView?.getComputedStyle(header).position;
    const bounds = header.getBoundingClientRect();
    if ((style === 'fixed' || style === 'sticky') && bounds.top <= viewportTop + 40) {
      return Math.max(12, bounds.bottom - viewportTop + 12);
    }
  }
  return viewportTop < 32 ? 88 : 16;
}

