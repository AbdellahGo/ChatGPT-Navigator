import { isIdentifier } from '../security/validation';
import { ANCHOR_TEXT_LIMIT, type AnchorOwner, type AnchorType } from '../security/anchors';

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
const HEADINGS = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const TABLES = 'table,[role="table"]';
const LISTS = 'ul,ol,dl,[role="list"]';
const WRITING = '.writing-block,[data-testid*="writing-block"],[data-testid*="writing-artifact"]';
const VISUAL = 'figure,[role="figure"],[role="img"],[data-testid*="diagram"],[data-testid*="chart"],[data-testid*="image-container"],div:has(> svg[role="img"]:only-child),div:has(> svg[aria-label]:only-child)';
const MEDIA = 'img,picture,canvas,iframe,object,embed';
const TEXT_BLOCKS = 'p,blockquote,[data-message-content],.user-message-bubble-color .whitespace-pre-wrap,section[aria-label]';
const ANCHOR_NODES = [HEADINGS, TABLES, LISTS, WRITING, VISUAL, MEDIA, TEXT_BLOCKS, 'pre'].join(',');
const ANCHOR_CONTROLS = [
  HIDDEN, 'button,[role="button"],input,textarea,select,form,[contenteditable="true"],[role="textbox"]',
  'nav,[role="menu"],[role="menuitem"],[role="dialog"],[role="toolbar"],.sr-only', ATTACHMENTS,
].join(',');
const TEXT_BOUNDARY = [HEADINGS, 'p,pre,li,dt,dd,td,th,[role="cell"],blockquote'].join(',');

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

export interface AnchorScope {
  root: HTMLElement;
  owner: AnchorOwner;
}

export interface AnchorCandidate {
  element: HTMLElement;
  scope: AnchorScope;
  type: AnchorType;
}

function anchorScope(hit: Element, area: HTMLElement): AnchorScope | undefined {
  const author = hit.closest<HTMLElement>(ROLE);
  const hitTurn = hit.closest<HTMLElement>(TURN);
  const turn = author ? author.closest<HTMLElement>(TURN) : hitTurn;
  const root = author ?? turn;
  const role = author ? author.getAttribute('data-message-author-role') : turn?.getAttribute('data-turn');
  if (!(root instanceof HTMLElement) || !area.contains(root) || (role !== 'assistant' && role !== 'user') ||
      hitTurn !== turn || root.parentElement?.closest(ROLE) ||
      (turn && (turn.getAttribute('data-turn') !== role || !area.contains(turn))) ||
      (!author && turn?.querySelector(ROLE)) || root.closest(ANCHOR_CONTROLS)) return;
  const messageId = identifier(author, 'data-message-id');
  const turnId = identifier(turn, 'data-turn-id');
  if (!messageId && !turnId) return;
  return { root, owner: { role, ...(messageId && { messageId }), ...(turnId && { turnId }) } };
}

function renderedScope(root: HTMLElement): boolean {
  const view = root.ownerDocument.defaultView;
  for (let box: HTMLElement | null = root; box; box = box.parentElement) {
    const style = view?.getComputedStyle(box);
    if (style?.display !== 'contents') return rendered(box);
    if (style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') return false;
  }
  return false;
}

export function findAnchorScope(
  area: HTMLElement, owner: AnchorOwner,
): AnchorScope | 'ambiguous' | undefined {
  function byId(marker: string, attribute: string, id: string | undefined): AnchorScope[] {
    if (!isIdentifier(id)) return [];
    const scopes = new Map<HTMLElement, AnchorScope>();
    for (const match of area.querySelectorAll<HTMLElement>(marker + '[' + attribute + '="' + CSS.escape(id) + '"]')) {
      const wrappers = marker === TURN ? match.querySelectorAll<HTMLElement>(ROLE) : [];
      const nodes = wrappers.length ? wrappers : [match];
      for (const node of nodes) {
        const scope = anchorScope(node, area);
        if (scope?.owner.role === owner.role && renderedScope(scope.root) &&
            (marker === TURN ? scope.owner.turnId === id : scope.owner.messageId === id)) scopes.set(scope.root, scope);
      }
    }
    return [...scopes.values()];
  }
  const exact = byId(ROLE, 'data-message-id', owner.messageId);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const sameTurn = owner.turnId && exact.filter((scope) => scope.owner.turnId === owner.turnId);
    return sameTurn && sameTurn.length === 1 ? sameTurn[0] : 'ambiguous';
  }
  // A turn-only fallback can recover markup that temporarily omits the message ID.
  // A different message ID is evidence of a replacement response or branch.
  const turns = byId(TURN, 'data-turn-id', owner.turnId);
  if (turns.length > 1) return 'ambiguous';
  const turn = turns[0];
  return turn && (!owner.messageId || !turn.owner.messageId) ? turn : undefined;
}

function inScope(hit: Element, selector: string, scope: AnchorScope): HTMLElement | undefined {
  let element = hit.closest(selector);
  while (element && !(element instanceof HTMLElement)) element = element.parentElement?.closest(selector) ?? null;
  return element instanceof HTMLElement && scope.root.contains(element) ? element : undefined;
}

function visualType(element: HTMLElement): AnchorType {
  const marker = element.getAttribute('data-testid') ?? '';
  if (marker.includes('chart') || element.matches('canvas') || element.querySelector('canvas')) return 'chart';
  if (marker.includes('diagram') || element.querySelector('svg[role="img"],svg[aria-label],svg text')) return 'diagram';
  if (element.matches('iframe,object,embed') || element.querySelector('iframe,object,embed')) return 'embed';
  if (marker.includes('image') || element.matches('img,picture') || element.querySelector('img,picture')) return 'image';
  return element.matches(VISUAL) ? 'diagram' : 'block';
}

export function anchorCandidate(hit: EventTarget | null, area: HTMLElement | null): AnchorCandidate | undefined {
  if (!area || !(hit instanceof Element) || !area.contains(hit) || hit.closest(ANCHOR_CONTROLS)) return;
  const scope = anchorScope(hit, area);
  if (!scope) return;
  let visual = inScope(hit, VISUAL, scope);
  let parent = visual?.parentElement;
  while (parent && scope.root.contains(parent)) {
    if (parent.matches(VISUAL)) visual = parent;
    if (parent === scope.root) break;
    parent = parent.parentElement;
  }
  const semantic: [string, AnchorType][] = [
    ['pre', 'code'], [TABLES, 'table'], [HEADINGS, 'heading'], [LISTS, 'list'],
    ['p', 'paragraph'], [WRITING, 'writing'], [TEXT_BLOCKS, 'block'],
  ];
  const component = visual ?? inScope(hit, MEDIA, scope);
  if (component && rendered(component)) return { element: component, scope, type: visualType(component) };
  for (const [selector, type] of semantic) {
    const element = inScope(hit, selector, scope);
    if (element && rendered(element)) return { element, scope, type };
  }
}

export function anchorCandidates(area: HTMLElement, scope?: AnchorScope, type?: AnchorType): AnchorCandidate[] {
  const candidates = new Map<HTMLElement, AnchorCandidate>();
  const root = scope?.root ?? area;
  for (const node of [root, ...root.querySelectorAll(ANCHOR_NODES)]) {
    const item = anchorCandidate(node, area);
    if (!item || (scope && item.scope.root !== scope.root) || (type && item.type !== type)) continue;
    if (!candidates.has(item.element)) candidates.set(item.element, item);
  }
  return [...candidates.values()];
}

interface TextPart {
  node: Text;
  start: number;
  end: number;
}

export interface AnchorText {
  text: string;
  parts: TextPart[];
}

export function anchorText(element: HTMLElement): AnchorText | undefined {
  const document = element.ownerDocument;
  const view = document.defaultView;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node instanceof Text) return NodeFilter.FILTER_ACCEPT;
      if (!(node instanceof HTMLElement) || node.matches(EXCLUDED + ',' + ANCHOR_CONTROLS)) return NodeFilter.FILTER_REJECT;
      const style = view?.getComputedStyle(node);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' ||
          style?.opacity === '0' || style?.contentVisibility === 'hidden') return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_SKIP;
    },
  });
  const parts: TextPart[] = [];
  let text = '';
  let prior: Element | null = null;
  for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
    if (!node.length) continue;
    const match = node.parentElement?.closest(TEXT_BOUNDARY);
    const boundary = match && element.contains(match) ? match : null;
    if (parts.length && boundary !== prior) text += '\n';
    const start = text.length;
    if (start + node.length > ANCHOR_TEXT_LIMIT || parts.length >= 8192) return;
    text += node.data;
    parts.push({ node, start, end: text.length });
    prior = boundary;
  }
  return { text, parts };
}

export function anchorVisualEvidence(item: AnchorCandidate): string {
  const { element, scope } = item;
  const labels = new Set<string>();
  const add = (value: string | null | undefined) => {
    const label = value?.slice(0, 240).trim();
    if (label) labels.add(label);
  };
  for (const attribute of ['aria-label', 'title', 'alt']) add(element.getAttribute(attribute));
  const labelNodes = 'figcaption,img[alt],canvas[aria-label],iframe[title],svg[aria-label],svg title,svg text';
  for (const child of element.querySelectorAll(labelNodes)) {
    if (labels.size >= 8) break;
    if (child.closest(ANCHOR_CONTROLS)) continue;
    if (child.matches('figcaption') && child instanceof HTMLElement && rendered(child)) add(anchorText(child)?.text);
    if (child.matches('svg title,svg text')) add(child.firstChild?.nodeValue);
    for (const attribute of ['aria-label', 'title', 'alt']) add(child.getAttribute(attribute));
  }
  if (labels.size) return [...labels].join('\n');
  // An opaque, unnamed component can still be located under an identifiable heading in the same response.
  let heading: HTMLElement | undefined;
  for (const candidate of scope.root.querySelectorAll<HTMLElement>(HEADINGS)) {
    if (!(candidate.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    if (!candidate.contains(element) && !element.contains(candidate) && rendered(candidate)) heading = candidate;
  }
  const section = heading && anchorText(heading)?.text.trim().slice(0, 240);
  return section ? JSON.stringify(['section', section, item.type]) : '';
}

