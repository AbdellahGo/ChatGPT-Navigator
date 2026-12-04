"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Sidebar = void 0;
const search_1 = require("../content/search");
const message_index_1 = require("../content/message-index");
const validation_1 = require("../security/validation");
const anchors_1 = require("../security/anchors");
const model_1 = require("../storage/model");
const elements_1 = require("./elements");
const sidebar_layout_1 = require("./sidebar-layout");
const ANCHOR_LABELS = {
    heading: ['Heading', 'text'], paragraph: ['Paragraph', 'text'], code: ['Code block', 'code'], table: ['Table', 'table'],
    diagram: ['Diagram', 'diagram'], chart: ['Chart', 'chart'], image: ['Image', 'image'], writing: ['Writing block', 'edit'],
    list: ['List', 'list'], block: ['Content block', 'text'], embed: ['Embedded content', 'external'],
};
class Sidebar {
    actions;
    host = (0, elements_1.node)('div');
    root;
    frame = (0, elements_1.node)('iframe');
    pointerGrip = (0, elements_1.node)('div', 'pointer-grip');
    layout;
    shell = (0, elements_1.node)('div', 'shell');
    panel = (0, elements_1.node)('section', 'panel');
    list = (0, elements_1.node)('div', 'list');
    count = (0, elements_1.node)('output', 'count');
    status = (0, elements_1.node)('div', 'activity');
    jumpControl = (0, elements_1.button)('Cancel search', () => this.actions.jumpAction());
    cacheStatus = (0, elements_1.node)('div', 'cache-status');
    search = (0, elements_1.node)('input');
    searchBox = (0, elements_1.node)('div', 'search');
    searchClear;
    launcher;
    resize = (0, elements_1.node)('div', 'resize');
    dialog = (0, elements_1.node)('dialog', 'dialog');
    outline = (0, elements_1.node)('div', 'anchor-outline');
    rangeOutline = (0, elements_1.node)('div', 'anchor-outline range-outline');
    tabs = new Map();
    rowElements = new Map();
    expanded = new Set();
    searchCache = new WeakMap();
    tab = 'all';
    activeCollection;
    currentOnly = false;
    anchorsHereOnly = false;
    anchorMode = false;
    scanning = false;
    anchorQuery = '';
    messageQuery = '';
    state = (0, model_1.emptyState)();
    chat;
    page = true;
    messages = [];
    liveByKey = new Map();
    active;
    notice = '';
    context = '';
    width = sidebar_layout_1.DEFAULT_WIDTH;
    collapsed = false;
    constructor(actions, signal) {
        this.actions = actions;
        this.host.dataset.chatgptNavigator = '';
        const surface = this.host.attachShadow({ mode: 'closed' });
        const outer = new CSSStyleSheet();
        outer.replaceSync(':host { all:initial!important; display:block!important; position:fixed!important; inset:0!important; z-index:35!important; pointer-events:none!important; }' +
            'iframe { position:absolute; border:0; pointer-events:auto; color-scheme:normal; }' +
            '.pointer-grip { position:absolute; width:11px; pointer-events:auto; cursor:ew-resize; touch-action:none; border-radius:8px; }' +
            '.pointer-grip:hover { background:rgb(103 154 255 / 13%); }' +
            '.anchor-outline { position:fixed; pointer-events:none; outline:2px solid #679aff; outline-offset:2px; ' +
            'border-radius:4px; background:rgb(103 154 255 / 9%); }' +
            '.range-outline { background:rgb(103 154 255 / 25%); outline-offset:0; }');
        surface.adoptedStyleSheets = [outer];
        this.frame.title = 'ChatGPT Navigator';
        // The local initial blank document separates native keyboard dispatch from
        // the page. It loads no URL and permits no scripts within the frame.
        this.frame.setAttribute('sandbox', 'allow-same-origin allow-forms');
        this.pointerGrip.hidden = true;
        this.pointerGrip.setAttribute('aria-hidden', 'true');
        surface.append(this.outline, this.rangeOutline, this.frame, this.pointerGrip);
        document.body.append(this.host);
        const frameDocument = this.frame.contentDocument;
        const frameWindow = frameDocument?.defaultView;
        if (!frameDocument?.body || !frameWindow) {
            this.host.remove();
            throw new Error('Navigator keyboard surface was unavailable');
        }
        const mount = frameDocument.createElement('div');
        frameDocument.title = 'ChatGPT Navigator';
        this.root = mount.attachShadow({ mode: 'closed' });
        frameDocument.body.append(mount);
        const sheet = new frameWindow.CSSStyleSheet();
        sheet.replaceSync(__SIDEBAR_CSS__);
        this.root.adoptedStyleSheets = [sheet];
        this.panel.setAttribute('aria-label', 'ChatGPT Navigator');
        this.panel.id = 'navigator-panel';
        this.status.setAttribute('role', 'status');
        this.status.setAttribute('aria-live', 'polite');
        this.count.setAttribute('aria-live', 'polite');
        const brand = (0, elements_1.node)('div', 'brand');
        const badge = (0, elements_1.node)('span', 'brand-icon');
        badge.append((0, elements_1.icon)('brand'));
        brand.append(badge, (0, elements_1.node)('h2', '', 'ChatGPT Navigator'));
        const controls = (0, elements_1.node)('div', 'actions');
        controls.append((0, elements_1.button)('Collapse navigator', () => this.setCollapsed(true), { icon: 'collapse', iconOnly: true }), (0, elements_1.button)('Close navigator', actions.close, { icon: 'close', iconOnly: true }));
        const header = (0, elements_1.node)('header', 'header');
        header.append(brand, controls);
        this.search.type = 'search';
        this.search.placeholder = 'Search messages';
        this.search.autocomplete = 'off';
        this.search.spellcheck = false;
        this.search.maxLength = 500;
        this.search.dir = 'auto';
        this.search.setAttribute('aria-label', 'Search messages');
        this.search.addEventListener('input', () => this.render());
        this.search.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.search.value) {
                event.stopPropagation();
                this.clearSearch();
            }
        });
        this.searchClear = (0, elements_1.button)('Clear search', () => this.clearSearch(), { icon: 'close', iconOnly: true });
        this.searchBox.append((0, elements_1.icon)('search'), this.search, this.searchClear);
        const tabs = (0, elements_1.node)('nav', 'tabs');
        tabs.setAttribute('aria-label', 'Navigator views');
        const tabLabels = [
            ['all', 'All messages'], ['favorites', 'Favorites'], ['anchors', 'Anchors'], ['collections', 'Collections'],
        ];
        for (const [tab, title] of tabLabels) {
            const control = (0, elements_1.button)(title, () => {
                if (this.tab !== tab) {
                    if (this.tab === 'anchors') {
                        this.actions.stopAnchors();
                        this.anchorQuery = this.search.value;
                        this.search.value = this.messageQuery;
                    }
                    else if (tab === 'anchors') {
                        this.messageQuery = this.search.value;
                        this.search.value = this.anchorQuery;
                    }
                }
                this.tab = tab;
                this.activeCollection = undefined;
                this.list.scrollTop = 0;
                this.render();
            }, { className: 'tab' });
            this.tabs.set(tab, control);
            tabs.append(control);
        }
        const toolbar = (0, elements_1.node)('div', 'toolbar');
        const tools = (0, elements_1.node)('div', 'actions');
        tools.append((0, elements_1.button)('Refresh message index', actions.refresh, { icon: 'refresh', iconOnly: true }), (0, elements_1.button)('Scroll to top of conversation', actions.top, { icon: 'top', iconOnly: true }));
        toolbar.append(this.count, tools);
        const footer = (0, elements_1.node)('footer', 'footer');
        this.jumpControl.hidden = true;
        footer.append(this.status, this.jumpControl, (0, elements_1.button)('Local data settings', () => this.settings(), { icon: 'shield', iconOnly: true }));
        this.resize.tabIndex = 0;
        this.resize.setAttribute('role', 'separator');
        this.resize.setAttribute('aria-label', 'Resize navigator');
        this.resize.setAttribute('aria-orientation', 'vertical');
        this.resize.setAttribute('aria-valuemin', String(sidebar_layout_1.MIN_WIDTH));
        this.resize.setAttribute('aria-valuemax', String(sidebar_layout_1.MAX_WIDTH));
        this.pointerGrip.addEventListener('pointerdown', (event) => this.startResize(event));
        this.resize.addEventListener('keydown', (event) => {
            if (!event.isTrusted || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                return;
            event.preventDefault();
            const width = event.key === 'Home' ? sidebar_layout_1.MIN_WIDTH : event.key === 'End' ? sidebar_layout_1.MAX_WIDTH :
                this.width + (event.key === 'ArrowRight' ? 12 : -12);
            this.setWidth(width);
            void actions.write({ action: 'preferences', width: this.width });
        });
        this.launcher = (0, elements_1.button)('Expand ChatGPT Navigator', () => this.setCollapsed(false), { icon: 'brand', iconOnly: true, className: 'launcher' });
        this.launcher.setAttribute('aria-controls', this.panel.id);
        this.cacheStatus.hidden = true;
        this.panel.append(this.resize, header, this.searchBox, tabs, toolbar, this.cacheStatus, this.list, footer);
        for (const guide of [this.outline, this.rangeOutline]) {
            guide.hidden = true;
            guide.setAttribute('aria-hidden', 'true');
        }
        this.shell.append(this.panel, this.launcher, this.dialog);
        this.root.append(this.shell);
        for (const type of ['click', 'pointerdown', 'keydown']) {
            this.shell.addEventListener(type, (event) => event.stopPropagation());
        }
        this.root.addEventListener('keydown', (event) => {
            if (event.isTrusted && event.key === 'Escape' && this.anchorMode) {
                event.preventDefault();
                event.stopPropagation();
                this.actions.stopAnchors();
            }
        }, { capture: true });
        this.dialog.addEventListener('close', () => this.drawAnchorOutline());
        this.layout = new sidebar_layout_1.SidebarLayout(this.frame, this.pointerGrip, signal);
        signal.addEventListener('abort', () => {
            if (this.dialog.open)
                this.dialog.close();
            this.host.remove();
        }, { once: true });
        this.setWidth(this.width);
        this.render();
    }
    refreshLayout() {
        this.layout.update(this.width, this.collapsed);
    }
    updateState(state) {
        this.state = state;
        if (state.preferences.collapsed)
            this.actions.stopAnchors();
        this.setWidth(state.preferences.width);
        this.collapsed = state.preferences.collapsed;
        this.render();
    }
    updateIndex(chat, messages, page) {
        if (this.chat?.url !== chat?.url || this.page !== page) {
            this.expanded.clear();
            this.active = undefined;
            this.search.value = '';
            this.anchorQuery = '';
            this.messageQuery = '';
            this.list.scrollTop = 0;
            if (this.dialog.open)
                this.dialog.close();
        }
        this.chat = chat;
        this.messages = messages;
        this.liveByKey = new Map(messages.map((message) => [message.key, message]));
        this.page = page;
        this.render();
    }
    setTheme(theme) {
        this.shell.dataset.theme = theme;
    }
    setStatus(message) {
        this.notice = message;
        this.renderStatus();
    }
    setJumpAction(label) {
        this.jumpControl.hidden = !label;
        if (label) {
            this.jumpControl.textContent = label;
            this.jumpControl.setAttribute('aria-label', label);
        }
    }
    setScanning(scanning) {
        if (this.scanning === scanning)
            return;
        this.scanning = scanning;
        this.render();
        if (this.tab === 'all')
            this.list.querySelector('[data-focus="scan-conversation"]')?.focus({ preventScroll: true });
    }
    setCacheStatus(message) {
        this.cacheStatus.textContent = message;
        this.cacheStatus.hidden = !message || this.tab !== 'all';
    }
    setContext(message) {
        this.context = message;
        this.renderStatus();
    }
    setAnchorMode(active) {
        if (this.anchorMode === active)
            return;
        this.anchorMode = active;
        this.render();
        const focus = active ? 'next-anchor' : 'select-anchor';
        this.list.querySelector('[data-focus="' + focus + '"]')?.focus({ preventScroll: true });
    }
    drawAnchorOutline(rect, range = false) {
        const guide = range ? this.rangeOutline : this.outline;
        const left = rect ? Math.max(0, rect.left) : 0;
        const top = rect ? Math.max(0, rect.top) : 0;
        const width = rect ? Math.min(window.innerWidth, rect.right) - left : 0;
        const height = rect ? Math.min(window.innerHeight, rect.bottom) - top : 0;
        guide.hidden = width <= 0 || height <= 0;
        if (!guide.hidden) {
            guide.style.left = left + 'px';
            guide.style.top = top + 'px';
            guide.style.width = width + 'px';
            guide.style.height = height + 'px';
        }
    }
    setActive(key) {
        if (this.active === key)
            return;
        if (this.active)
            this.rowElements.get(this.active)?.removeAttribute('aria-current');
        this.active = key;
        if (key)
            this.rowElements.get(key)?.setAttribute('aria-current', 'location');
    }
    reveal() {
        if (this.collapsed) {
            this.setCollapsed(false);
            return;
        }
        this.search.focus();
    }
    clearSearch() {
        this.search.value = '';
        this.render();
        this.search.focus();
    }
    setCollapsed(value) {
        if (value)
            this.actions.stopAnchors();
        this.collapsed = value;
        this.render();
        if (value)
            this.launcher.focus();
        else
            this.search.focus();
        void this.actions.write({ action: 'preferences', collapsed: value });
    }
    setWidth(width) {
        this.width = Math.max(sidebar_layout_1.MIN_WIDTH, Math.min(sidebar_layout_1.MAX_WIDTH, Math.round(width)));
        this.resize.setAttribute('aria-valuenow', String(this.width));
        this.refreshLayout();
    }
    startResize(event) {
        if (!event.isTrusted || event.button !== 0)
            return;
        event.preventDefault();
        event.stopPropagation();
        this.resize.focus({ preventScroll: true });
        const start = event.clientX;
        const initial = this.frame.clientWidth;
        this.pointerGrip.setPointerCapture(event.pointerId);
        const move = (next) => this.setWidth(initial + next.clientX - start);
        const stop = () => {
            this.pointerGrip.removeEventListener('pointermove', move);
            void this.actions.write({ action: 'preferences', width: this.width });
        };
        this.pointerGrip.addEventListener('pointermove', move);
        this.pointerGrip.addEventListener('lostpointercapture', stop, { once: true });
    }
    render() {
        this.refreshLayout();
        this.panel.hidden = this.collapsed;
        this.launcher.hidden = !this.collapsed;
        this.launcher.setAttribute('aria-expanded', String(!this.collapsed));
        if (this.collapsed)
            return;
        this.cacheStatus.hidden = !this.cacheStatus.textContent || this.tab !== 'all';
        this.searchClear.hidden = !this.search.value;
        for (const [tab, element] of this.tabs)
            element.setAttribute('aria-pressed', String(tab === this.tab));
        const collection = this.state.collections.find((item) => item.id === this.activeCollection);
        this.searchBox.hidden = this.tab === 'collections' && !collection;
        const searchLabel = this.tab === 'anchors' ? 'Search anchors' : collection ? 'Search collection' : 'Search messages';
        this.search.placeholder = searchLabel;
        this.search.setAttribute('aria-label', searchLabel);
        const focus = this.root.activeElement?.dataset.focus;
        const scroll = this.list.scrollTop;
        this.list.replaceChildren();
        this.rowElements.clear();
        const needle = (0, search_1.searchKey)(this.search.value.trim());
        const savedByKey = new Map(this.state.saved.map((entry) => [entry.key, entry]));
        if (this.tab === 'all') {
            const scan = this.scanning
                ? (0, elements_1.button)('Cancel scan', this.actions.cancelScan, { icon: 'close', focus: 'scan-conversation' })
                : (0, elements_1.button)('Scan full conversation', this.actions.scan, { icon: 'search', className: 'button primary', focus: 'scan-conversation' });
            this.list.append(this.section(scan));
            const rows = this.messages.map((live) => ({ key: live.key, live, saved: savedByKey.get(live.key) }));
            this.showRows(rows, needle, this.page ? 'Scroll through the conversation or refresh to discover messages.'
                : 'Go to a ChatGPT conversation to index messages.');
        }
        else if (this.tab === 'favorites') {
            this.renderFavorites(needle);
        }
        else if (this.tab === 'anchors') {
            this.renderAnchors(needle);
        }
        else if (collection) {
            this.renderCollection(collection, savedByKey, needle);
        }
        else {
            this.renderCollections();
        }
        this.list.scrollTop = scroll;
        if (focus) {
            const replacement = [...this.list.querySelectorAll('[data-focus]')]
                .find((element) => element.dataset.focus === focus);
            (replacement ?? this.tabs.get(this.tab))?.focus({ preventScroll: true });
        }
        this.renderStatus();
    }
    renderStatus() {
        this.status.textContent = this.notice || this.context || (this.page
            ? 'Only rendered messages are indexed. Scroll the chat to reveal older messages.'
            : 'Open a ChatGPT conversation to index messages.');
    }
    renderFavorites(needle) {
        const filters = (0, elements_1.node)('div', 'section-tools');
        const filter = (0, elements_1.button)('Current conversation only', () => {
            this.currentOnly = !this.currentOnly;
            this.render();
        }, { className: 'filter', focus: 'current-only' });
        filter.setAttribute('aria-pressed', String(this.currentOnly));
        filters.append(filter);
        this.list.append(filters);
        const items = this.state.saved.filter((item) => item.favorite).sort((a, b) => b.createdAt - a.createdAt);
        const current = items.filter((item) => item.conversationId === this.chat?.id).map((item) => this.savedRow(item));
        const previous = this.currentOnly ? [] :
            items.filter((item) => item.conversationId !== this.chat?.id).map((item) => this.savedRow(item));
        const here = this.filtered(current, needle);
        const elsewhere = this.filtered(previous, needle);
        this.count.textContent = this.label(here.length + elsewhere.length, needle, 'favorite');
        if (here.length)
            this.list.append((0, elements_1.node)('h3', 'section-label', 'This conversation'));
        this.appendRows(here, needle);
        if (elsewhere.length)
            this.list.append((0, elements_1.node)('h3', 'section-label', 'Other conversations'));
        this.appendRows(elsewhere, needle);
        if (!here.length && !elsewhere.length) {
            this.empty(needle ? 'No matching favorites' : 'No favorites here', needle ? 'Try another search.' : 'Star a message to save it for later.');
        }
    }
    renderAnchors(needle) {
        const current = (0, elements_1.button)('Current conversation only', () => {
            this.anchorsHereOnly = !this.anchorsHereOnly;
            this.render();
        }, { className: 'filter', focus: 'anchors-here-only' });
        current.setAttribute('aria-pressed', String(this.anchorsHereOnly));
        const select = this.anchorMode
            ? (0, elements_1.button)('Cancel selection', this.actions.stopAnchors, { icon: 'close', focus: 'cancel-anchor' })
            : (0, elements_1.button)('Select anchor', this.actions.startAnchors, { icon: 'target', className: 'button primary', focus: 'select-anchor' });
        this.list.append(this.section(select, current));
        if (this.anchorMode) {
            const guide = (0, elements_1.node)('div', 'anchor-guide');
            guide.append((0, elements_1.node)('p', '', 'Click a highlighted element or choose a target with the controls below. Press Escape to cancel.'));
            const useText = (0, elements_1.button)('Use selected text', this.actions.useAnchorText);
            useText.addEventListener('pointerdown', (event) => {
                if (event.isTrusted && event.pointerType === 'mouse')
                    event.preventDefault();
            });
            guide.append(this.section((0, elements_1.button)('Previous target', () => this.actions.stepAnchor(-1), { icon: 'back', iconOnly: true, focus: 'previous-anchor' }), (0, elements_1.button)('Next target', () => this.actions.stepAnchor(1), { icon: 'down', iconOnly: true, focus: 'next-anchor' }), (0, elements_1.button)('Use highlighted target', this.actions.useAnchorTarget), useText));
            this.list.append(guide);
        }
        const items = [...this.state.anchors].sort((a, b) => b.createdAt - a.createdAt);
        const here = items.filter((item) => item.url === this.chat?.url);
        const elsewhere = this.anchorsHereOnly ? [] : items.filter((item) => item.url !== this.chat?.url);
        const currentMatches = here.filter((item) => this.matchesAnchor(item, needle));
        const otherMatches = elsewhere.filter((item) => this.matchesAnchor(item, needle));
        this.count.textContent = this.label(currentMatches.length + otherMatches.length, needle, 'anchor') +
            (needle ? ' · ' + (here.length + elsewhere.length) + ' total' : '');
        for (const [title, matches] of [['This conversation', currentMatches], ['Other conversations', otherMatches]]) {
            if (!matches.length)
                continue;
            const list = (0, elements_1.node)('ol', 'messages');
            for (const item of matches)
                list.append(this.renderAnchor(item, needle));
            this.list.append((0, elements_1.node)('h3', 'section-label', title), list);
        }
        if (!currentMatches.length && !otherMatches.length && !this.anchorMode) {
            this.empty(needle ? 'No matching anchors' : 'No anchors here', needle ? 'Try another name or description.' : 'Select a heading, figure, or another element to save its location.');
        }
    }
    matchesAnchor(anchor, needle) {
        return !needle || (0, search_1.searchKey)(anchor.name).includes(needle) || (0, search_1.searchKey)(anchor.description).includes(needle);
    }
    renderAnchor(anchor, needle) {
        const [label, symbol] = ANCHOR_LABELS[anchor.locator.type];
        const row = (0, elements_1.node)('li', 'row anchor-row');
        const jump = (0, elements_1.button)('', () => this.actions.open(anchor), { className: 'jump', focus: anchor.key + '-jump' });
        const name = (0, elements_1.node)('strong', 'excerpt');
        const body = (0, elements_1.node)('span', 'row-body');
        name.dir = 'auto';
        (0, search_1.appendHighlighted)(name, anchor.name, needle);
        body.append(name);
        if (anchor.description) {
            const description = (0, elements_1.node)('span', 'excerpt anchor-description');
            description.dir = 'auto';
            (0, search_1.appendHighlighted)(description, anchor.description, needle);
            body.append(description);
        }
        body.append((0, elements_1.node)('span', 'row-meta', label + (anchor.locator.range ? ' · Text range' : '') +
            (anchor.url !== this.chat?.url ? ' · Open conversation' : '')));
        jump.append((0, elements_1.icon)(symbol), body);
        const actions = (0, elements_1.node)('div', 'row-actions');
        actions.append((0, elements_1.button)('Edit anchor ' + anchor.name, () => this.editAnchor(anchor), { icon: 'edit', iconOnly: true, focus: anchor.key + '-edit' }), (0, elements_1.button)('Organize anchor ' + anchor.name, () => this.membership(anchor.key, undefined, true), { icon: 'folder', iconOnly: true, focus: anchor.key + '-folder' }), (0, elements_1.button)('Delete anchor ' + anchor.name, () => this.confirm('Delete anchor', (0, elements_1.node)('p', '', 'Delete the saved anchor “' + anchor.name + '”?'), 'Delete anchor', { action: 'delete-anchor', key: anchor.key }), { icon: 'trash', iconOnly: true, focus: anchor.key + '-delete' }));
        if (this.tab === 'collections' && this.activeCollection) {
            const id = this.activeCollection;
            actions.append((0, elements_1.button)('Remove anchor from this collection', () => {
                void this.actions.write({ action: 'membership', key: anchor.key, id, value: false });
            }, { icon: 'close', iconOnly: true, focus: anchor.key + '-remove' }));
        }
        row.append(jump, actions);
        return row;
    }
    renderCollections() {
        this.count.textContent = this.label(this.state.collections.length, '', 'collection');
        this.list.append(this.section((0, elements_1.button)('New collection', () => this.editCollection(), { icon: 'plus', focus: 'create' })));
        if (!this.state.collections.length) {
            this.empty('No collections yet', 'Create a collection to group messages you want to revisit.');
            return;
        }
        for (const item of this.state.collections) {
            const entry = (0, elements_1.node)('div', 'collection');
            const open = (0, elements_1.button)(item.name, () => {
                this.activeCollection = item.id;
                this.list.scrollTop = 0;
                this.render();
                this.list.querySelector('.collection-back')?.focus();
            }, { icon: 'folder', className: 'collection-name', focus: 'collection-' + item.id });
            open.dir = 'auto';
            entry.append(open, (0, elements_1.node)('span', 'pill', String(item.keys.length)), (0, elements_1.button)('Rename ' + item.name, () => this.editCollection(item), { icon: 'edit', iconOnly: true }), (0, elements_1.button)('Delete ' + item.name, () => this.deleteCollection(item), { icon: 'trash', iconOnly: true }));
            this.list.append(entry);
        }
    }
    renderCollection(collection, saved, needle) {
        const heading = (0, elements_1.node)('div', 'collection-heading');
        const title = (0, elements_1.node)('h3', '', collection.name);
        title.dir = 'auto';
        heading.append((0, elements_1.button)('Back to collections', () => {
            this.activeCollection = undefined;
            this.render();
            this.list.querySelector('.collection-name')?.focus();
        }, { icon: 'back', iconOnly: true, className: 'icon-button collection-back', focus: 'collection-back' }), title, (0, elements_1.button)('Rename collection', () => this.editCollection(collection), { icon: 'edit', iconOnly: true }), (0, elements_1.button)('Delete collection', () => this.deleteCollection(collection), { icon: 'trash', iconOnly: true }));
        this.list.append(heading);
        const anchors = new Map(this.state.anchors.map((item) => [item.key, item]));
        if (collection.keys.some((key) => anchors.has(key))) {
            const entries = (0, elements_1.node)('ol', 'messages');
            for (const key of collection.keys) {
                const anchor = anchors.get(key);
                const message = saved.get(key);
                if (anchor && this.matchesAnchor(anchor, needle))
                    entries.append(this.renderAnchor(anchor, needle));
                if (message) {
                    const [match] = this.filtered([this.savedRow(message)], needle);
                    if (match)
                        entries.append(this.renderRow(match, needle));
                }
            }
            this.count.textContent = this.label(entries.childElementCount, needle, 'item');
            if (entries.childElementCount)
                this.list.append(entries);
            else
                this.empty('No matching items', 'Try another search.');
            return;
        }
        const rows = collection.keys.flatMap((key) => {
            const item = saved.get(key);
            return item ? [this.savedRow(item)] : [];
        });
        this.showRows(rows, needle, 'Use the folder button on a message to add it here.');
    }
    savedRow(saved) {
        const live = this.liveByKey.get(saved.key);
        return { key: saved.key, saved, ...(live && { live }) };
    }
    showRows(rows, needle, empty) {
        const clean = rows.map(({ key, live, saved }) => ({ key, ...(live && { live }), ...(saved && { saved }) }));
        const filtered = this.filtered(clean, needle);
        this.count.textContent = this.label(filtered.length, needle, 'message') + (needle ? ' · ' + clean.length + ' total' : '');
        if (filtered.length)
            this.appendRows(filtered, needle);
        else
            this.empty(needle ? 'No matching messages' : 'No messages to show', needle ? 'Try another search.' : empty);
    }
    label(count, needle, noun) {
        return count + (needle ? ' matching ' : ' ') + noun + (count === 1 ? '' : 's');
    }
    filtered(rows, needle) {
        if (!needle)
            return rows;
        return rows.filter((row) => {
            if (!row.live)
                return (0, search_1.searchKey)(row.saved?.preview || message_index_1.TEXTLESS).includes(needle);
            let folded = this.searchCache.get(row.live);
            if (folded === undefined) {
                folded = (0, search_1.searchKey)(row.live.text || message_index_1.TEXTLESS);
                this.searchCache.set(row.live, folded);
            }
            return folded.includes(needle);
        });
    }
    appendRows(rows, needle) {
        if (!rows.length)
            return;
        const list = (0, elements_1.node)('ol', 'messages');
        for (const item of rows)
            list.append(this.renderRow(item, needle));
        this.list.append(list);
    }
    renderRow(item, needle) {
        const { live, saved, key } = item;
        const wrapper = (0, elements_1.node)('li', 'row');
        this.rowElements.set(key, wrapper);
        if (key === this.active)
            wrapper.setAttribute('aria-current', 'location');
        const text = (live ? live.text : saved?.preview) || message_index_1.TEXTLESS;
        const pinned = this.expanded.has(key);
        const shortened = (0, validation_1.preview)(text);
        const long = !!live && (shortened !== text || text.length > 180);
        let shown = pinned ? text : shortened;
        if (!pinned && needle && !(0, search_1.searchKey)(shown).includes(needle)) {
            const match = (0, search_1.findMatches)(text, needle)[0];
            if (match) {
                const [start, end] = match;
                const before = Array.from(text.slice(Math.max(0, start - 65), start)).slice(-45).join('');
                const after = Array.from(text.slice(end, end + 100)).slice(0, 65).join('');
                shown = (start > before.length ? '…' : '') + before + text.slice(start, end) + after +
                    (end + after.length < text.length ? '…' : '');
            }
        }
        const jump = (0, elements_1.button)('', () => {
            if (live)
                this.actions.jump(live);
            else if (saved)
                this.actions.open(saved);
        }, { className: 'jump', focus: key + '-jump' });
        const ordinal = (0, elements_1.node)('span', 'ordinal', live ? String(live.ordinal) : '•');
        if (!live)
            ordinal.setAttribute('aria-hidden', 'true');
        const body = (0, elements_1.node)('span', 'row-body');
        const excerpt = (0, elements_1.node)('span', 'excerpt');
        excerpt.dir = 'auto';
        (0, search_1.appendHighlighted)(excerpt, shown, needle);
        body.append(excerpt);
        if (live && !live.element)
            body.append((0, elements_1.node)('span', 'row-meta', 'Not currently mounted'));
        else if (!live && saved) {
            const other = saved.conversationId !== this.chat?.id;
            body.append((0, elements_1.node)('span', 'row-meta', other ? 'Open conversation' : 'Not currently visible'));
            if (other)
                body.lastElementChild?.prepend((0, elements_1.icon)('external'));
        }
        jump.append(ordinal, body);
        const controls = (0, elements_1.node)('div', 'row-actions');
        const input = this.input(live);
        const star = (0, elements_1.button)(saved?.favorite ? 'Remove favorite' : 'Add favorite', () => {
            void this.actions.write({ action: 'favorite', key, value: !saved?.favorite, ...(input && { entry: input }) });
        }, { icon: 'star', iconOnly: true, focus: key + '-star' });
        star.setAttribute('aria-pressed', String(!!saved?.favorite));
        const folder = (0, elements_1.button)('Organize in collections', () => this.membership(item.key, input), { icon: 'folder', iconOnly: true, focus: key + '-folder' });
        const canSave = !!input || !!saved;
        for (const control of [star, folder]) {
            control.disabled = !canSave;
            if (!canSave)
                control.title = this.chat ? 'This message has no reliable saved locator' : 'Wait for ChatGPT to assign a conversation URL';
        }
        controls.append(star, folder);
        if (this.tab === 'collections') {
            const type = (0, elements_1.node)('span', 'row-meta', 'Message');
            type.prepend((0, elements_1.icon)('text'));
            body.append(type);
        }
        if (this.tab === 'collections' && this.activeCollection) {
            const id = this.activeCollection;
            controls.append((0, elements_1.button)('Remove from this collection', () => {
                void this.actions.write({ action: 'membership', key, id, value: false });
            }, { icon: 'close', iconOnly: true, focus: key + '-remove' }));
        }
        wrapper.append(jump, controls);
        if (long) {
            const toggle = (0, elements_1.button)(pinned ? 'Show less' : 'Show full message', () => {
                if (pinned)
                    this.expanded.delete(key);
                else
                    this.expanded.add(key);
                this.render();
            }, { icon: 'down', className: 'expand', focus: key + '-expand' });
            toggle.setAttribute('aria-expanded', String(pinned));
            wrapper.append(toggle);
        }
        return wrapper;
    }
    input(live) {
        if (live?.locator && this.chat)
            return { url: this.chat.url, locator: live.locator, preview: (0, validation_1.preview)(live.text) };
    }
    section(...children) {
        const section = (0, elements_1.node)('div', 'section-tools');
        section.append(...children);
        return section;
    }
    empty(title, detail) {
        const empty = (0, elements_1.node)('div', 'empty');
        empty.append((0, elements_1.icon)(this.tab === 'collections' ? 'folder' : this.tab === 'favorites' ? 'star' : this.tab === 'anchors' ? 'anchor' : 'search'), (0, elements_1.node)('h3', '', title), (0, elements_1.node)('p', '', detail));
        this.list.append(empty);
    }
    showDialog(title, ...content) {
        this.actions.stopAnchors();
        const header = (0, elements_1.node)('div', 'dialog-header');
        const heading = (0, elements_1.node)('h3', '', title);
        heading.id = 'navigator-dialog-heading';
        header.append(heading, (0, elements_1.button)('Close dialog', () => this.dialog.close(), { icon: 'close', iconOnly: true }));
        this.dialog.setAttribute('aria-labelledby', heading.id);
        this.dialog.replaceChildren(header, ...content);
        if (!this.dialog.open)
            this.dialog.showModal();
    }
    createAnchor(url, locator, rect) {
        this.anchorEditor(locator, { url });
        this.drawAnchorOutline(rect);
    }
    editAnchor(anchor) {
        this.anchorEditor(anchor.locator, anchor);
    }
    anchorEditor(locator, item) {
        const existing = 'key' in item ? item : undefined;
        const form = (0, elements_1.node)('form', 'dialog-form');
        const nameLabel = (0, elements_1.node)('label', '', 'Anchor name');
        const name = (0, elements_1.node)('input', 'field');
        name.type = 'text';
        name.required = true;
        name.maxLength = anchors_1.ANCHOR_NAME_LIMIT;
        name.dir = 'auto';
        name.value = existing?.name ?? '';
        nameLabel.append(name);
        const descriptionLabel = (0, elements_1.node)('label', '', 'Description (optional)');
        const description = (0, elements_1.node)('textarea', 'field');
        description.rows = 2;
        description.maxLength = anchors_1.ANCHOR_DESCRIPTION_LIMIT;
        description.dir = 'auto';
        description.value = existing?.description ?? '';
        descriptionLabel.append(description);
        const label = ANCHOR_LABELS[locator.type][0];
        form.append((0, elements_1.node)('p', 'anchor-kind', label + (locator.range ? ' · Text range' : '')), nameLabel, descriptionLabel);
        const checkboxes = new Map();
        if (!existing && this.state.collections.length) {
            const group = (0, elements_1.node)('fieldset', 'anchor-collections');
            group.append((0, elements_1.node)('legend', '', 'Collections (optional)'));
            for (const collection of this.state.collections) {
                const choice = (0, elements_1.node)('label', 'membership-choice');
                const checkbox = (0, elements_1.node)('input');
                checkbox.type = 'checkbox';
                const text = (0, elements_1.node)('span', '', collection.name);
                text.dir = 'auto';
                choice.append(checkbox, text);
                group.append(choice);
                checkboxes.set(collection.id, checkbox);
            }
            form.append(group);
        }
        const error = (0, elements_1.node)('p', 'form-error');
        error.setAttribute('role', 'alert');
        error.hidden = true;
        const submit = (0, elements_1.node)('button', 'button primary', existing ? 'Save changes' : 'Save anchor');
        submit.type = 'submit';
        this.submitOnEnter(name, form, submit);
        form.append(error, this.section((0, elements_1.button)('Cancel', () => this.dialog.close()), submit));
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!event.isTrusted || submit.disabled)
                return;
            const details = (0, anchors_1.anchorDetails)({ name: name.value, description: description.value });
            if (!details) {
                error.hidden = false;
                error.textContent = 'Enter a name and a valid optional description.';
                name.focus();
                return;
            }
            const collectionIds = [...checkboxes].filter(([, checkbox]) => checkbox.checked).map(([id]) => id);
            const mutation = existing
                ? { action: 'edit-anchor', key: existing.key, ...details }
                : { action: 'create-anchor', anchor: { url: item.url, locator, ...details }, collectionIds };
            submit.disabled = true;
            error.hidden = true;
            void this.actions.write(mutation).then((success) => {
                if (success && this.dialog.contains(form))
                    this.dialog.close();
                if (!success) {
                    error.hidden = false;
                    error.textContent = 'The anchor could not be saved. Check the conversation and collection, then try again.';
                }
                submit.disabled = false;
            });
        });
        this.showDialog(existing ? 'Edit anchor' : 'New anchor', form);
        name.focus();
        if (existing)
            name.select();
    }
    editCollection(collection) {
        const form = (0, elements_1.node)('form', 'dialog-form');
        const label = (0, elements_1.node)('label', '', 'Collection name');
        const input = (0, elements_1.node)('input', 'field');
        input.type = 'text';
        input.dir = 'auto';
        input.required = true;
        input.maxLength = validation_1.COLLECTION_NAME_LIMIT;
        input.value = collection?.name ?? '';
        label.append(input);
        const submit = (0, elements_1.node)('button', 'button primary', collection ? 'Save name' : 'Create collection');
        submit.type = 'submit';
        this.submitOnEnter(input, form, submit);
        form.append(label, submit);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!event.isTrusted)
                return;
            const name = (0, validation_1.collectionName)(input.value);
            if (!name) {
                input.setCustomValidity('Enter a collection name.');
                input.reportValidity();
                return;
            }
            submit.disabled = true;
            const mutation = collection ? { action: 'rename', name, id: collection.id } : { action: 'create', name };
            void this.actions.write(mutation).then((success) => {
                if (success)
                    this.dialog.close();
                submit.disabled = false;
            });
        });
        input.addEventListener('input', () => input.setCustomValidity(''));
        this.showDialog(collection ? 'Rename collection' : 'New collection', form);
        input.focus();
        input.select();
    }
    deleteCollection(collection) {
        const description = (0, elements_1.node)('p', '', 'Delete "' + collection.name + '" and remove its memberships? Favorites and anchors are kept.');
        description.dir = 'auto';
        this.confirm('Delete collection', description, 'Delete collection', { action: 'delete', id: collection.id });
    }
    submitOnEnter(input, form, submit) {
        input.addEventListener('keydown', (event) => {
            if (!event.isTrusted || event.key !== 'Enter' || event.isComposing || submit.disabled)
                return;
            event.preventDefault();
            form.requestSubmit(submit);
        });
    }
    membership(key, input, anchor = false) {
        const fields = (0, elements_1.node)('div', 'membership');
        if (!this.state.collections.length) {
            fields.append((0, elements_1.node)('p', '', 'Create a collection before adding ' + (anchor ? 'an anchor.' : 'a message.')), (0, elements_1.button)('New collection', () => this.editCollection(), { icon: 'plus' }));
        }
        for (const collection of this.state.collections) {
            const label = (0, elements_1.node)('label', 'membership-choice');
            const checkbox = (0, elements_1.node)('input');
            checkbox.type = 'checkbox';
            checkbox.checked = collection.keys.includes(key);
            const name = (0, elements_1.node)('span', '', collection.name);
            name.dir = 'auto';
            checkbox.addEventListener('change', (event) => {
                if (!event.isTrusted)
                    return;
                const value = checkbox.checked;
                checkbox.disabled = true;
                void this.actions.write({ action: 'membership', key, id: collection.id, value, ...(input && { entry: input }) })
                    .then((success) => {
                    if (!success)
                        checkbox.checked = !value;
                    checkbox.disabled = false;
                });
            });
            label.append(checkbox, (0, elements_1.icon)('folder'), name);
            fields.append(label);
        }
        this.showDialog(anchor ? 'Collections for this anchor' : 'Collections for this message', fields);
    }
    settings() {
        const detail = (0, elements_1.node)('p', '', 'Favorites, anchors, collections, and display preferences are saved in this Chrome profile. Chrome does not encrypt extension storage by default.');
        const cache = (0, elements_1.button)('Clear conversation cache', () => {
            this.confirm('Clear conversation cache', (0, elements_1.node)('p', '', 'Clear this conversation’s cached prompts in this tab? Favorites, anchors, and collections will stay saved.'), 'Clear conversation cache', this.actions.clearCache);
        }, { icon: 'trash' });
        cache.disabled = !this.chat;
        const reset = (0, elements_1.button)('Delete all saved data', () => {
            this.confirm('Delete all saved data', (0, elements_1.node)('p', '', 'Remove all Navigator favorites, anchors, collections, preferences, and conversation caches from this profile? Your ChatGPT conversations will stay intact.'), 'Delete all saved data', { action: 'reset' });
        }, { icon: 'trash', className: 'button danger' });
        this.showDialog('Local data', detail, this.section(cache, reset));
    }
    confirm(title, detail, label, mutation) {
        const cancel = (0, elements_1.button)('Cancel', () => this.dialog.close());
        const remove = (0, elements_1.button)(label, () => {
            remove.disabled = true;
            const result = typeof mutation === 'function' ? mutation() : this.actions.write(mutation);
            void result.then((success) => {
                if (success)
                    this.dialog.close();
                remove.disabled = false;
            });
        }, { className: 'button danger' });
        this.showDialog(title, detail, this.section(cancel, remove));
        cancel.focus();
    }
}
exports.Sidebar = Sidebar;
