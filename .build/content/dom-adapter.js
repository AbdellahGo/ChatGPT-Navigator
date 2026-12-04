"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OBSERVED_ATTRIBUTES = exports.REMOUNT_ATTRIBUTES = void 0;
exports.conversationArea = conversationArea;
exports.readConversation = readConversation;
exports.affectsConversation = affectsConversation;
exports.conversationShell = conversationShell;
exports.conversationLoading = conversationLoading;
exports.theme = theme;
exports.scrollContainer = scrollContainer;
exports.virtualizedTimeline = virtualizedTimeline;
exports.visibleTurnInViewport = visibleTurnInViewport;
exports.topInset = topInset;
exports.findAnchorScope = findAnchorScope;
exports.anchorCandidate = anchorCandidate;
exports.anchorCandidates = anchorCandidates;
exports.selectionRange = selectionRange;
exports.anchorProblem = anchorProblem;
exports.hasRenderedMessageMarker = hasRenderedMessageMarker;
exports.anchorText = anchorText;
exports.anchorVisualEvidence = anchorVisualEvidence;
const validation_1 = require("../security/validation");
const anchors_1 = require("../security/anchors");
const ROLE = '[data-message-author-role]';
const TURN = '[data-turn="user"],[data-turn="assistant"],[data-turn="tool"],[data-turn="system"]';
const USER = '[data-message-author-role="user"], [data-turn="user"]';
const MODERN_RAIL = '[data-rail-chat-transcript]';
const MODERN_THREAD = '[data-thread-user-message-navigation-content]';
const MODERN_TURN = '[data-turn-key]';
const VIRTUAL_TURN = '[data-virtualized-turn]';
const PROMPT = '[data-accepted-prompt-id]';
const BUBBLE = '[data-user-message-bubble]';
const ASSISTANT = '[data-chatgpt-assistant-response]';
const SELECTION_ID = 'data-chatgpt-selection-message-id';
const DIL_ID = 'data-dil-message-id';
const ASSISTANT_OWNERS = ASSISTANT + ',' + BUBBLE;
const DIL_VISUAL = '[data-d-component="svg"],[data-d-component="image"],[data-d-component="card"]';
const DIL_TABLE = '[data-d-component="table"]';
const DIL_TITLE = '[data-d-component="title"]';
const DIL_TEXT = '[data-d-component="text"]:not(span,a,code)';
const DIL_CODE = 'pre,[data-d-component="code"]:not(code,span,a):has(> code)';
const SEARCH_TARGET = '[data-search-result-target]';
const USER_MARKERS = BUBBLE + ',' + USER;
const TEXT = ['[data-message-content]', '.user-message-bubble-color .whitespace-pre-wrap', '.whitespace-pre-wrap', '.user-message-bubble-color'];
const HIDDEN = '[hidden], [aria-hidden="true"], [inert]';
const ATTACHMENTS = '[data-attachment-id], [data-testid*="attachment"], [data-testid*="file-preview"]';
const TEXT_EXCLUDED = [
    TURN, HIDDEN, ASSISTANT, MODERN_TURN, VIRTUAL_TURN, PROMPT, BUBBLE, '[data-conversation-role]',
    'button', '[role="button"]', 'input', 'textarea', 'select', 'form',
    '[contenteditable]', '[role="textbox"]', 'script', 'style', 'template', 'svg', 'iframe', 'object',
    'nav,[role="toolbar"],[role="menu"],[data-composer-input],[data-thread-scroll-footer],#pending-conversation-input,#prompt-textarea',
    ATTACHMENTS, '.sr-only',
].join(', ');
const EXCLUDED = ROLE + ',' + TEXT_EXCLUDED;
const EDITOR = 'textarea, [contenteditable="true"], [role="textbox"]';
const AREA = 'main, [role="main"]';
const THREAD = MODERN_RAIL + ',' + MODERN_THREAD + ',#thread,[data-testid="conversation-thread"]';
const SCROLL_HOST = '.thread-scroll-container,[data-app-action-timeline-scroll]';
const RELEVANT = [USER_MARKERS, PROMPT, MODERN_TURN, VIRTUAL_TURN, AREA, THREAD, SCROLL_HOST, '[data-thread-opening-skeleton]'].join(', ');
const OUTSIDE_CHAT = 'nav,aside,[role="navigation"],[role="toolbar"],[role="menu"],[role="dialog"],[data-thread-scroll-footer],[data-composer-input],#prompt-textarea,#pending-conversation-input';
const HEADINGS = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const TABLES = 'table,[role="table"]';
const LISTS = 'ul,ol,dl,[role="list"]';
const WRITING = '.writing-block,[data-testid*="writing-block"],[data-testid*="writing-artifact"]';
const VISUAL = 'figure,[role="figure"],[role="img"],[data-testid*="diagram"],[data-testid*="chart"],[data-testid*="image-container"],div:has(> svg[role="img"]:only-child),div:has(> svg[aria-label]:only-child)';
const MEDIA = 'img,picture,canvas,iframe,object,embed';
const TEXT_BLOCKS = 'p,blockquote,[data-message-content],.user-message-bubble-color .whitespace-pre-wrap,section[aria-label]';
const ANCHOR_NODES = [HEADINGS, TABLES, LISTS, WRITING, VISUAL, MEDIA, TEXT_BLOCKS,
    DIL_VISUAL, DIL_TABLE, DIL_TITLE, DIL_TEXT, DIL_CODE].join(',');
const ANCHOR_CONTROLS = [
    HIDDEN, 'button,[role="button"],input,textarea,select,form,[contenteditable="true"],[role="textbox"]',
    'nav,[role="menu"],[role="menuitem"],[role="dialog"],[role="toolbar"],.sr-only', ATTACHMENTS,
].join(',');
const TEXT_BOUNDARY = [HEADINGS, DIL_TITLE, DIL_TEXT, 'p,pre,li,dt,dd,td,th,[role="cell"],blockquote,br'].join(',');
function conversationArea(document) {
    const mains = [...document.querySelectorAll(AREA)].filter(rendered);
    let fallback = null;
    for (const main of mains) {
        const scopes = [main, ...main.querySelectorAll(THREAD + ',' + SCROLL_HOST)];
        const usable = scopes.filter((scope) => !scope.closest(OUTSIDE_CHAT) && rendered(scope));
        const rail = usable.find((scope) => scope.matches(MODERN_RAIL) && scope.closest(MODERN_THREAD) &&
            scope.querySelector(MODERN_TURN + ',' + BUBBLE));
        if (rail)
            return rail;
        const modern = usable.find((scope) => scope.matches(MODERN_RAIL + ',' + MODERN_THREAD) &&
            scope.querySelector(BUBBLE));
        if (modern)
            return modern;
        const ranked = [...usable.filter((scope) => scope.matches(THREAD)),
            ...usable.filter((scope) => scope.matches(SCROLL_HOST) && !scope.matches(THREAD)), main];
        for (const scope of ranked) {
            const marker = scope.querySelector(USER_MARKERS + ',' + TURN + ',' + ROLE);
            if (marker && (!marker.closest(OUTSIDE_CHAT) ||
                [...scope.querySelectorAll(USER_MARKERS + ',' + TURN + ',' + ROLE)].some((match) => !match.closest(OUTSIDE_CHAT))))
                return scope;
        }
        fallback ??= ranked[0] ?? null;
    }
    return fallback;
}
function rendered(element) {
    if (element.closest(HIDDEN))
        return false;
    const view = element.ownerDocument.defaultView;
    for (let box = element; box; box = box.parentElement) {
        const style = view?.getComputedStyle(box);
        if (style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.display === 'none' ||
            style?.opacity === '0' || style?.contentVisibility === 'hidden')
            return false;
        if (style?.display !== 'contents')
            return box.checkVisibility?.({ checkVisibilityCSS: true, checkOpacity: true }) !== false;
    }
    return false;
}
function readText(root, owner) {
    const parts = [];
    const view = root.ownerDocument.defaultView;
    function visit(parent) {
        for (const child of parent.childNodes) {
            if (child.nodeType === 3)
                parts.push(child.nodeValue ?? '');
            else if (child instanceof HTMLElement && !child.matches(TEXT_EXCLUDED) &&
                (!child.matches(ROLE) || authorRoot(child) === owner)) {
                const style = view?.getComputedStyle(child);
                if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' ||
                    style?.opacity === '0' || style?.contentVisibility === 'hidden')
                    continue;
                if (child.tagName === 'BR')
                    parts.push('\n');
                else {
                    const block = /^(ADDRESS|BLOCKQUOTE|DIV|H[1-6]|LI|OL|P|PRE|UL)$/u.test(child.tagName);
                    if (block && parts.length)
                        parts.push('\n');
                    visit(child);
                    if (block)
                        parts.push('\n');
                }
            }
        }
    }
    visit(root);
    return parts.join('').trim();
}
function identifier(element, attribute) {
    const id = element?.getAttribute(attribute);
    return (0, validation_1.isIdentifier)(id) ? id : undefined;
}
// Treat nested same-role wrappers as one message. A nested author with a different
// role or a conflicting explicit ID is not a trusted part of that message.
function authorRoot(author) {
    let root = author;
    const role = root.getAttribute('data-message-author-role');
    let id = identifier(root, 'data-message-id');
    for (let outer = root.parentElement?.closest(ROLE); outer; outer = outer.parentElement?.closest(ROLE)) {
        const outerId = identifier(outer, 'data-message-id');
        if (outer.getAttribute('data-message-author-role') !== role || outer.closest(TURN) !== root.closest(TURN) ||
            (id && outerId && id !== outerId))
            return null;
        id ??= outerId;
        root = outer;
    }
    return root;
}
function messageIdFor(root) {
    const own = identifier(root, 'data-message-id');
    if (own)
        return own;
    const nested = new Set();
    for (const child of root.querySelectorAll(ROLE + '[data-message-id]')) {
        const id = identifier(child, 'data-message-id');
        if (id && authorRoot(child) === root && rendered(child))
            nested.add(id);
    }
    return nested.size === 1 ? [...nested][0] : undefined;
}
function owns(root, candidate, author) {
    const nearest = candidate.closest(ROLE);
    return author ? !!nearest && authorRoot(nearest) === root : !nearest && candidate.closest(TURN) === root;
}
function readModernPrompt(bubble, area) {
    const prompt = bubble.closest(PROMPT);
    const keyedTurn = bubble.closest(MODERN_TURN);
    const turn = keyedTurn ?? bubble.closest(VIRTUAL_TURN);
    if (!prompt || !turn || !area.contains(turn) || !turn.contains(prompt) ||
        bubble.parentElement?.closest(BUBBLE) || bubble.closest(ASSISTANT + ',' + OUTSIDE_CHAT) ||
        bubble.getAttribute('data-user-message-has-prompt') === 'false' || !rendered(bubble))
        return;
    const legacyAuthor = bubble.closest(ROLE);
    const legacyTurn = bubble.closest(TURN);
    if ((legacyAuthor && legacyAuthor.getAttribute('data-message-author-role') !== 'user') ||
        (legacyTurn && legacyTurn.getAttribute('data-turn') !== 'user'))
        return;
    const inside = (node) => node.closest(BUBBLE) === bubble && node.closest(PROMPT) === prompt &&
        !node.closest(ASSISTANT + ',' + OUTSIDE_CHAT + ',' + ATTACHMENTS + ',form,[contenteditable],[role="textbox"],.sr-only') &&
        rendered(node);
    if (!inside(bubble))
        return;
    const candidates = [...bubble.querySelectorAll('.whitespace-pre-wrap')];
    if (bubble.matches('.whitespace-pre-wrap'))
        candidates.unshift(bubble);
    const textBox = candidates.find((candidate) => {
        const target = candidate.closest(SEARCH_TARGET);
        return !!target && bubble.contains(target) && inside(candidate);
    }) ?? candidates.find(inside);
    const text = readText(textBox ?? bubble, bubble);
    const messageId = identifier(prompt, 'data-accepted-prompt-id');
    const turnId = identifier(keyedTurn, 'data-turn-key');
    if (!text && [...bubble.querySelectorAll(EDITOR)].some(rendered))
        return;
    if (!text && !messageId && !turnId)
        return;
    const element = textBox && bubble.getBoundingClientRect().height === 0 ? textBox : bubble;
    return { element, text, messageId, turnId };
}
function readConversation(area) {
    if (!area)
        return [];
    const messages = [];
    for (const element of area.querySelectorAll(USER_MARKERS)) {
        if (!(element instanceof HTMLElement))
            continue;
        if (element.matches(BUBBLE)) {
            const modern = readModernPrompt(element, area);
            if (modern)
                messages.push(modern);
            continue;
        }
        if (element.closest(ASSISTANT + ',' + PROMPT + ',' + BUBBLE) || element.querySelector(BUBBLE))
            continue;
        const turn = element.closest(TURN);
        const role = element.getAttribute('data-message-author-role');
        if ((role !== null && (role !== 'user' || authorRoot(element) !== element)) ||
            (turn && (turn.getAttribute('data-turn') !== 'user' || !area.contains(turn))) ||
            element.closest(OUTSIDE_CHAT) || !rendered(element))
            continue;
        // Prefer the explicit author wrapper when a turn provides both markers.
        if (!role && element.querySelector(ROLE))
            continue;
        let textRoot;
        for (const selector of TEXT) {
            const candidates = element.matches(selector) ? [element] : [...element.querySelectorAll(selector)];
            textRoot = candidates.find((candidate) => !candidate.closest(ATTACHMENTS + ', form, [contenteditable], [role="textbox"], .sr-only') &&
                !candidate.closest(OUTSIDE_CHAT) && owns(element, candidate, !!role) && rendered(candidate));
            if (textRoot)
                break;
        }
        const text = textRoot ? readText(textRoot, element) : role ? readText(element, element) : '';
        if (!text && [...element.querySelectorAll(EDITOR)].some((editor) => owns(element, editor, !!role) && rendered(editor)))
            continue;
        const messageId = role ? messageIdFor(element) : identifier(element, 'data-message-id');
        const turnId = identifier(turn, 'data-turn-id');
        if (!text && !messageId && !turnId)
            continue;
        const target = textRoot && element.getBoundingClientRect().height === 0 ? textRoot : element;
        messages.push({ element: target, text, messageId, turnId });
    }
    return messages;
}
function relevantNode(node) {
    return node instanceof Element && (node.matches(RELEVANT) || !!node.querySelector(RELEVANT));
}
const MODERN_ATTRIBUTES = new Set([
    'data-rail-chat-transcript', 'data-virtualized-turn', 'data-turn-key', 'data-accepted-prompt-id',
    'data-user-message-bubble', 'data-user-message-has-prompt', 'data-search-result-target',
    'data-chatgpt-assistant-response',
]);
function affectsConversation(change, area) {
    const target = change.target instanceof Element ? change.target : change.target.parentElement;
    if (!target)
        return false;
    if (target.closest(ASSISTANT) && change.attributeName !== 'data-chatgpt-assistant-response')
        return false;
    if (change.type === 'attributes' && change.attributeName && MODERN_ATTRIBUTES.has(change.attributeName)) {
        return !!area && (area.contains(target) || target.contains(area));
    }
    if (target.closest(BUBBLE + ',' + PROMPT))
        return !!area?.contains(target);
    if (change.type === 'attributes' && change.oldValue === 'user' &&
        (change.attributeName === 'data-message-author-role' || change.attributeName === 'data-turn')) {
        return !!area?.contains(target);
    }
    const author = target.closest(ROLE);
    if (author && author.getAttribute('data-message-author-role') !== 'user')
        return false;
    const turn = target.closest(TURN);
    if (turn && turn.getAttribute('data-turn') !== 'user')
        return false;
    if (target.closest(USER))
        return !!area?.contains(target);
    if (change.type === 'attributes') {
        return target === area || !!area?.contains(target) && (change.attributeName === 'data-message-author-role' || change.attributeName === 'data-turn' ||
            !!target.querySelector(USER_MARKERS));
    }
    if (change.type !== 'childList')
        return false;
    if (area && !area.isConnected)
        return true;
    return [...change.addedNodes, ...change.removedNodes].some(relevantNode);
}
exports.REMOUNT_ATTRIBUTES = [
    'data-turn-key', 'data-accepted-prompt-id', 'data-chatgpt-selection-message-id',
    'data-dil-message-id', 'data-message-id', 'data-turn-id',
];
exports.OBSERVED_ATTRIBUTES = [
    'data-message-id', 'data-turn-id', 'data-message-author-role', 'data-turn', 'class', 'style', 'hidden', 'aria-hidden', 'inert',
    'data-thread-user-message-navigation-content', 'data-app-action-timeline-scroll', 'data-thread-opening-skeleton',
    ...MODERN_ATTRIBUTES,
];
function conversationShell(document) {
    const area = conversationArea(document);
    const main = area?.closest(AREA) ?? null;
    return {
        main,
        header: main?.querySelector('header,[data-app-shell-titlebar]') ?? null,
        nativeSidebar: document.querySelector('aside[data-app-shell-left-panel-appearance]') ??
            document.getElementById('app-shell-sidebar'),
        composer: main?.querySelector('[data-thread-composer-backdrop],#prompt-textarea,#pending-conversation-input,footer') ?? null,
    };
}
function conversationLoading(document) {
    return [...document.querySelectorAll('[data-thread-opening-skeleton]')]
        .some((element) => !!element.closest(AREA) && rendered(element));
}
function theme(document) {
    for (const element of [document.documentElement, document.body]) {
        const marker = element?.getAttribute('data-theme');
        const declared = element?.style.colorScheme;
        if (marker === 'dark' || declared === 'dark' || element?.classList.contains('dark'))
            return 'dark';
        if (marker === 'light' || declared === 'light' || element?.classList.contains('light'))
            return 'light';
    }
    return document.defaultView?.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function scrollContainer(start) {
    if (!start)
        return null;
    const view = start.ownerDocument.defaultView;
    const known = start.closest('[data-app-action-timeline-scroll]') ??
        start.closest('.thread-scroll-container');
    if (known && rendered(known) && /^(auto|scroll|overlay)$/u.test(view?.getComputedStyle(known).overflowY ?? ''))
        return known;
    let candidate = null;
    for (let element = start; element && element !== start.ownerDocument.body; element = element.parentElement) {
        if (!/^(auto|scroll|overlay)$/u.test(view?.getComputedStyle(element).overflowY ?? ''))
            continue;
        if (element.scrollHeight > element.clientHeight + 1)
            return element;
        candidate ??= element;
    }
    const viewport = start.ownerDocument.scrollingElement;
    if (viewport && viewport.scrollHeight > viewport.clientHeight + 1)
        return viewport;
    return candidate ?? viewport;
}
function virtualizedTimeline(area) {
    if (!area || (!area.closest(MODERN_RAIL) && !area.querySelector(MODERN_RAIL + ',' + VIRTUAL_TURN)))
        return null;
    return scrollContainer(area);
}
function visibleTurnInViewport(area, scroller) {
    const top = scroller === area.ownerDocument.scrollingElement ? 0
        : scroller.getBoundingClientRect().top + scroller.clientTop;
    return [...area.querySelectorAll(VIRTUAL_TURN)].some((turn) => {
        const box = turn.getClientRects().length ? turn.getBoundingClientRect() : selectionRange(turn)?.getBoundingClientRect();
        return !!box && box.bottom > top && box.top < top + scroller.clientHeight;
    });
}
function topInset(document, scroller) {
    const area = conversationArea(document);
    const viewportTop = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
    const header = area?.closest(AREA)?.querySelector('header, [role="banner"]');
    if (header) {
        const style = document.defaultView?.getComputedStyle(header).position;
        const bounds = header.getBoundingClientRect();
        if ((style === 'fixed' || style === 'sticky') && bounds.top <= viewportTop + 40) {
            return Math.max(12, bounds.bottom - viewportTop + 12);
        }
    }
    return viewportTop < 32 ? 88 : 16;
}
function anchorScope(hit, area) {
    const modern = hit.closest(ASSISTANT_OWNERS);
    if (modern)
        return modernAnchorScope(modern, hit, area);
    const author = hit.closest(ROLE);
    const hitTurn = hit.closest(TURN);
    const turn = author ? author.closest(TURN) : hitTurn;
    const root = author ? authorRoot(author) : turn;
    const role = author ? author.getAttribute('data-message-author-role') : turn?.getAttribute('data-turn');
    if (!(root instanceof HTMLElement) || !area.contains(root) || (role !== 'assistant' && role !== 'user') ||
        hitTurn !== turn ||
        (turn && (turn.getAttribute('data-turn') !== role || !area.contains(turn))) ||
        (!author && turn?.querySelector(ROLE)) || root.closest(ANCHOR_CONTROLS))
        return;
    const messageId = messageIdFor(root);
    const turnId = identifier(turn, 'data-turn-id');
    if (!messageId && !turnId)
        return;
    return { root, owner: { role, ...(messageId && { messageId }), ...(turnId && { turnId }) } };
}
function modernAnchorScope(root, hit, area) {
    const turn = root.closest(MODERN_TURN);
    const turnId = identifier(turn, 'data-turn-key');
    if (!turn || !turnId || !area.contains(turn) || hit.closest(MODERN_TURN) !== turn ||
        root.parentElement?.closest(ASSISTANT_OWNERS) || root.closest(OUTSIDE_CHAT) ||
        root.closest(ANCHOR_CONTROLS) || !renderedScope(root))
        return;
    if (root.matches(BUBBLE)) {
        const prompt = root.closest(PROMPT);
        if (!prompt || !turn.contains(prompt) || root.getAttribute('data-user-message-has-prompt') === 'false')
            return;
        const messageId = identifier(prompt, 'data-accepted-prompt-id');
        return { root, owner: { role: 'user', turnId, ...(messageId && { messageId }) } };
    }
    const ids = new Set();
    const identity = '[' + SELECTION_ID + '],[' + DIL_ID + ']';
    for (const node of [root, ...root.querySelectorAll(identity)]) {
        if (node.closest(ASSISTANT_OWNERS) !== root || node.closest(MODERN_TURN) !== turn || !renderedScope(node))
            continue;
        for (const attribute of [SELECTION_ID, DIL_ID]) {
            const id = identifier(node, attribute);
            if (id)
                ids.add(id);
        }
    }
    const search = (root.getAttribute('data-chatgpt-search-message-ids') ?? '').trim().split(/\s+/u);
    const messageId = ids.size === 1 ? [...ids][0] : ids.size === 0 && search.length === 1 ? search[0] : undefined;
    if (!(0, validation_1.isIdentifier)(messageId))
        return;
    return { root, owner: { role: 'assistant', messageId, turnId } };
}
function renderedScope(root) {
    const view = root.ownerDocument.defaultView;
    for (let box = root; box; box = box.parentElement) {
        const style = view?.getComputedStyle(box);
        if (style?.display !== 'contents')
            return rendered(box);
        if (style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0')
            return false;
    }
    return false;
}
function findAnchorScope(area, owner) {
    const modernSelector = owner.role === 'assistant' ? ASSISTANT : BUBBLE;
    const modernRoot = owner.turnId
        ? [...area.querySelectorAll(MODERN_TURN + '[data-turn-key="' + CSS.escape(owner.turnId) + '"]')]
        : [area];
    const modern = new Map();
    for (const parent of modernRoot) {
        for (const node of parent.querySelectorAll(modernSelector)) {
            const scope = modernAnchorScope(node, node, area);
            if (scope && (!owner.turnId || scope.owner.turnId === owner.turnId) &&
                (!owner.messageId || scope.owner.messageId === owner.messageId))
                modern.set(scope.root, scope);
        }
    }
    if (modern.size > 1)
        return 'ambiguous';
    if (modern.size === 1)
        return [...modern.values()][0];
    function byId(marker, attribute, id) {
        if (!(0, validation_1.isIdentifier)(id))
            return [];
        const scopes = new Map();
        for (const match of area.querySelectorAll(':is(' + marker + ')[' + attribute + '="' + CSS.escape(id) + '"]')) {
            const wrappers = marker === TURN ? match.querySelectorAll(ROLE) : [];
            const nodes = wrappers.length ? wrappers : [match];
            for (const node of nodes) {
                const scope = anchorScope(node, area);
                if (scope?.owner.role === owner.role && renderedScope(scope.root) &&
                    (marker === TURN ? scope.owner.turnId === id : scope.owner.messageId === id))
                    scopes.set(scope.root, scope);
            }
        }
        return [...scopes.values()];
    }
    const exact = byId(ROLE, 'data-message-id', owner.messageId);
    if (exact.length === 1)
        return exact[0];
    if (exact.length > 1) {
        const sameTurn = owner.turnId && exact.filter((scope) => scope.owner.turnId === owner.turnId);
        return sameTurn && sameTurn.length === 1 ? sameTurn[0] : 'ambiguous';
    }
    // A turn-only fallback can recover markup that temporarily omits the message ID.
    // A different message ID is evidence of a replacement response or branch.
    const turns = byId(TURN, 'data-turn-id', owner.turnId);
    if (turns.length > 1)
        return 'ambiguous';
    const turn = turns[0];
    return turn && (!owner.messageId || !turn.owner.messageId) ? turn : undefined;
}
function inScope(hit, selector, scope) {
    let element = hit.closest(selector);
    while (element && !(element instanceof HTMLElement))
        element = element.parentElement?.closest(selector) ?? null;
    return element instanceof HTMLElement && scope.root.contains(element) ? element : undefined;
}
function visualType(element) {
    const marker = element.getAttribute('data-testid') ?? '';
    if (marker.includes('chart') || element.matches('canvas') || element.querySelector('canvas'))
        return 'chart';
    if (marker.includes('diagram') || element.querySelector('svg[role="img"],svg[aria-label],svg text'))
        return 'diagram';
    if (element.matches('iframe,object,embed') || element.querySelector('iframe,object,embed'))
        return 'embed';
    if (marker.includes('image') || element.matches('img,picture') || element.querySelector('img,picture'))
        return 'image';
    return element.matches(VISUAL) ? 'diagram' : 'block';
}
function anchorCandidate(hit, area) {
    if (!area || !(hit instanceof Element) || !area.contains(hit) || hit.closest(ANCHOR_CONTROLS))
        return;
    const scope = anchorScope(hit, area);
    if (!scope)
        return;
    if (scope.root.matches(ASSISTANT)) {
        let dil = inScope(hit, DIL_VISUAL + ',' + DIL_TABLE, scope);
        for (let parent = dil?.parentElement; parent && scope.root.contains(parent); parent = parent.parentElement) {
            if (parent.matches(DIL_VISUAL + ',' + DIL_TABLE))
                dil = parent;
        }
        if (dil && rendered(dil)) {
            const type = dil.matches(DIL_TABLE) ? 'table'
                : dil.matches('[data-d-component="svg"]') || !!dil.querySelector('[data-d-component="svg"]') ? 'diagram'
                    : dil.matches('[data-d-component="image"]') ? 'image' : 'block';
            return { element: dil, scope, type };
        }
    }
    let visual = inScope(hit, VISUAL, scope);
    let parent = visual?.parentElement;
    while (parent && scope.root.contains(parent)) {
        if (parent.matches(VISUAL))
            visual = parent;
        if (parent === scope.root)
            break;
        parent = parent.parentElement;
    }
    const semantic = [
        [DIL_CODE, 'code'], [TABLES, 'table'], [HEADINGS + ',' + DIL_TITLE, 'heading'], [LISTS, 'list'],
        ['p,' + DIL_TEXT, 'paragraph'], [WRITING, 'writing'], [TEXT_BLOCKS + ',' + BUBBLE, 'block'],
    ];
    const component = visual ?? inScope(hit, MEDIA, scope);
    if (component && rendered(component))
        return { element: component, scope, type: visualType(component) };
    for (const [selector, type] of semantic) {
        const element = inScope(hit, selector, scope);
        if (element && rendered(element))
            return { element, scope, type };
    }
}
function anchorCandidates(area, scope, type) {
    const candidates = new Map();
    const root = scope?.root ?? area;
    for (const node of [root, ...root.querySelectorAll(ANCHOR_NODES)]) {
        const item = anchorCandidate(node, area);
        if (!item || (scope && item.scope.root !== scope.root) || (type && item.type !== type))
            continue;
        if (!candidates.has(item.element))
            candidates.set(item.element, item);
    }
    return [...candidates.values()];
}
function selectionRange(element) {
    if (element.getClientRects().length)
        return;
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length ? range : undefined;
}
function anchorProblem(area, hit) {
    if (!area)
        return 'No conversation root was detected.';
    if (hit instanceof Element && area.contains(hit)) {
        if (hit.closest(OUTSIDE_CHAT) || hit.closest(ANCHOR_CONTROLS))
            return 'This interface control cannot be anchored.';
        const owner = hit.closest(ROLE + ',' + TURN + ',' + ASSISTANT_OWNERS);
        if (!owner)
            return 'No eligible response contains this element.';
        if (!rendered(owner))
            return 'The target is not currently rendered.';
        if (!anchorScope(hit, area))
            return 'No stable message or turn identifier could be verified for this target.';
        if (hit.closest('iframe,object,embed'))
            return 'Embedded content is unsupported. Try its outer container with Next target.';
        return 'This element is not a supported anchor target.';
    }
    const responses = [...area.querySelectorAll(ROLE + ',' + TURN + ',' + ASSISTANT_OWNERS)]
        .filter((element) => rendered(element) && !element.closest(OUTSIDE_CHAT) &&
        (element.matches(ASSISTANT_OWNERS) ||
            ['user', 'assistant'].includes(element.getAttribute('data-message-author-role') ?? element.getAttribute('data-turn') ?? '')));
    if (!responses.length)
        return 'No eligible response is currently rendered. Wait for the chat to load or scroll to the response.';
    if (!responses.some((element) => anchorScope(element, area)))
        return 'No stable message or turn identifier was found in the rendered responses.';
    return 'No supported element was found in the rendered responses.';
}
function hasRenderedMessageMarker(area) {
    return [...area.querySelectorAll(ROLE + ',' + TURN + ',' + ASSISTANT_OWNERS)]
        .some((element) => rendered(element) && !element.closest(OUTSIDE_CHAT));
}
function anchorText(element) {
    const document = element.ownerDocument;
    const view = document.defaultView;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (node instanceof Text)
                return NodeFilter.FILTER_ACCEPT;
            if (!(node instanceof HTMLElement) || node.matches(EXCLUDED + ',' + ANCHOR_CONTROLS))
                return NodeFilter.FILTER_REJECT;
            const style = view?.getComputedStyle(node);
            if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' ||
                style?.opacity === '0' || style?.contentVisibility === 'hidden')
                return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_SKIP;
        },
    });
    const parts = [];
    let text = '';
    let prior = null;
    for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
        if (!node.length)
            continue;
        const match = node.parentElement?.closest(TEXT_BOUNDARY);
        const boundary = match && element.contains(match) ? match : null;
        if (parts.length && boundary !== prior)
            text += '\n';
        const start = text.length;
        if (start + node.length > anchors_1.ANCHOR_TEXT_LIMIT || parts.length >= 8192)
            return;
        text += node.data;
        parts.push({ node, start, end: text.length });
        prior = boundary;
    }
    return { text, parts };
}
function anchorVisualEvidence(item) {
    const { element, scope } = item;
    const labels = new Set();
    const add = (value) => {
        const label = value?.slice(0, 240).trim();
        if (label)
            labels.add(label);
    };
    for (const attribute of ['aria-label', 'title', 'alt'])
        add(element.getAttribute(attribute));
    const labelNodes = 'figcaption,img[alt],canvas[aria-label],iframe[title],svg[aria-label],svg title,svg text,' + DIL_TITLE;
    for (const child of element.querySelectorAll(labelNodes)) {
        if (labels.size >= 8)
            break;
        if (child.closest(ANCHOR_CONTROLS))
            continue;
        if (child.matches('figcaption,' + DIL_TITLE) && child instanceof HTMLElement && rendered(child))
            add(anchorText(child)?.text);
        if (child.matches('svg title,svg text'))
            add(child.firstChild?.nodeValue);
        for (const attribute of ['aria-label', 'title', 'alt'])
            add(child.getAttribute(attribute));
    }
    if (labels.size)
        return [...labels].join('\n');
    // An opaque, unnamed component can still be located under an identifiable heading in the same response.
    let heading;
    for (const candidate of scope.root.querySelectorAll(HEADINGS + ',' + DIL_TITLE)) {
        if (!(candidate.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING))
            break;
        if (!candidate.contains(element) && !element.contains(candidate) && rendered(candidate))
            heading = candidate;
    }
    const section = heading && anchorText(heading)?.text.trim().slice(0, 240);
    return section ? JSON.stringify(['section', section, item.type]) : '';
}
