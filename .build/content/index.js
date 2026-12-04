"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const validation_1 = require("../security/validation");
const sidebar_1 = require("../components/sidebar");
const client_1 = require("./client");
const conversation_cache_1 = require("./conversation-cache");
const dom_adapter_1 = require("./dom-adapter");
const message_index_1 = require("./message-index");
const navigation_1 = require("./navigation");
const observer_1 = require("./observer");
const locator_1 = require("./anchors/locator");
const selection_1 = require("./anchors/selection");
const traversal_1 = require("./traversal");
const slot = globalThis;
function sameIndex(a, b, compareElements = true) {
    return a.length === b.length && a.every((message, index) => {
        const other = b[index];
        return !!other && (!compareElements || message.element === other.element) && message.key === other.key && message.text === other.text &&
            message.turnId === other.turnId && message.messageId === other.messageId;
    });
}
function start() {
    if (window !== window.top || !(0, validation_1.isChatPage)(location.href))
        return;
    if (slot.__chatGptNavigatorInstance) {
        slot.__chatGptNavigatorInstance.reveal();
        return;
    }
    const life = new AbortController();
    const index = new message_index_1.MessageIndex();
    let currentUrl = '';
    let chat;
    let messages = [];
    let mounted = [];
    let usesVirtualization = false;
    let lastRendered = [];
    let outgoing = new WeakMap();
    let outgoingBlocked = false;
    let selected;
    let pendingTimer;
    let revision = 0;
    let routeVersion = 0;
    let notice = '';
    let operation;
    let retryJump;
    let cache;
    let cacheTimer;
    let coverage = 'partial';
    let dirty = false;
    let saving;
    let applyingCache = false;
    let clearing = false;
    let resetting = false;
    let closing = false;
    let reopen = false;
    const navigator = new navigation_1.Navigation((key) => panel.setActive(key), (rect) => panel.drawAnchorOutline(rect, true));
    const panel = new sidebar_1.Sidebar({
        close: () => {
            if (closing)
                return;
            scan();
            if (life.signal.aborted)
                return;
            closing = true;
            if (operation?.scanning)
                coverage = 'partial';
            operation?.restoreBeforeClose?.();
            endOperation();
            selection.stop();
            const finish = () => {
                stopCache();
                if (slot.__chatGptNavigatorInstance === handle)
                    delete slot.__chatGptNavigatorInstance;
                if (reopen)
                    start();
            };
            const flush = flushCache();
            life.abort();
            if (flush)
                void flush.finally(finish);
            else
                finish();
        },
        clearCache: clearCurrentCache,
        refresh: () => {
            if (operation)
                return;
            clearNotice();
            if (selected)
                waitFor(selected);
            else
                scan();
            void refreshState();
        },
        top: () => {
            if (operation)
                return;
            if (!navigator.top((0, dom_adapter_1.conversationArea)(document)))
                setNotice('The conversation scroll area is unavailable.');
        },
        scan: () => { void beginScan(); },
        cancelScan: () => {
            if (operation?.scanning)
                operation.controller.abort();
        },
        jumpAction: () => {
            if (operation && !operation.scanning)
                operation.controller.abort();
            else
                retryJump?.();
        },
        jump: (message) => {
            if (operation?.scanning)
                return;
            endOperation();
            selection.stop();
            clearSelection();
            clearNotice();
            scan();
            if (life.signal.aborted || message.conversationId !== (chat?.id ?? 'unsaved'))
                return;
            const resolve = () => {
                const target = mounted.find((item) => item.key === message.key && (message.locator || item.text === message.text));
                if (ambiguousPrompt(message.locator))
                    return 'ambiguous';
                if (!target || !navigator.jump(target))
                    return false;
                foundTarget();
                return true;
            };
            setNotice('Jumping to message…');
            const direct = resolve();
            if (direct === 'ambiguous')
                return setNotice('Target unavailable. Multiple matches were found.');
            if (direct)
                return;
            const scroller = (0, dom_adapter_1.virtualizedTimeline)(anchorArea());
            if (!scroller || (message.locator?.kind !== 'message' && message.locator?.kind !== 'turn')) {
                setNotice('That message is not currently mounted. Scroll until it appears, then select it again.');
                return;
            }
            smartJump(scroller, message.key, resolve);
        },
        open: (item) => {
            if (operation?.scanning)
                return;
            endOperation();
            selection.stop();
            clearSelection();
            const here = 'favorite' in item ? item.conversationId === chat?.id : item.url === chat?.url;
            if (here) {
                waitFor(item);
            }
            else {
                setNotice('Opening conversation. Click the extension icon again after it loads to jump to the saved message.');
                void (0, client_1.openConversation)(item.key).catch(() => {
                    if (!life.signal.aborted)
                        setNotice('Could not open the saved conversation.');
                });
            }
        },
        startAnchors: () => {
            if (operation)
                return;
            const area = anchorArea();
            if (!area) {
                setNotice(!(0, dom_adapter_1.conversationArea)(document) ? 'No conversation root was detected.' :
                    outgoingBlocked ? 'The conversation is switching. Try again when the new response is rendered.' :
                        'Open a saved conversation before selecting an anchor.');
                return;
            }
            clearSelection();
            clearNotice();
            navigator.clearHighlight();
            selection.start();
            if (!(0, dom_adapter_1.hasRenderedMessageMarker)(area))
                setNotice((0, dom_adapter_1.anchorProblem)(area));
        },
        stopAnchors: () => selection.stop(),
        stepAnchor: (direction) => selection.step(direction),
        useAnchorTarget: () => selection.useHighlighted(),
        useAnchorText: () => selection.useText(),
        write: async (mutation) => {
            if (life.signal.aborted || closing || resetting)
                return false;
            const current = ++revision;
            if (mutation.action === 'reset') {
                resetting = true;
                operation?.restoreBeforeClose?.();
                endOperation();
                stopCache();
            }
            try {
                const state = await (0, client_1.changeSaved)(mutation);
                if (!life.signal.aborted && current === revision) {
                    panel.updateState(state);
                    if (mutation.action === 'reset') {
                        discardCachedRows('Session caches cleared.');
                        selection.stop();
                        clearSelection();
                        navigator.clearHighlight();
                        setNotice('All Navigator data was deleted.');
                    }
                    else if (mutation.action === 'delete-anchor' && selected?.key === mutation.key) {
                        clearSelection();
                        clearNotice();
                    }
                }
                return true;
            }
            catch {
                if (!life.signal.aborted) {
                    setNotice('Could not save this change. Refresh the navigator state and try again.');
                    void refreshState();
                }
                return false;
            }
            finally {
                if (mutation.action === 'reset')
                    resetting = false;
            }
        },
    }, life.signal);
    const selection = new selection_1.AnchorSelection({
        area: anchorArea,
        sidebar: panel.host,
        outline: (rect) => panel.drawAnchorOutline(rect),
        mode: (active) => {
            panel.setAnchorMode(active);
            if (!active)
                clearNotice();
        },
        reveal: (element) => { navigator.reveal(element); },
        selected: (target, bounds) => {
            if (chat && anchorArea())
                panel.createAnchor(chat.url, target, bounds);
        },
        notice: setNotice,
    });
    const handle = {
        reveal: () => {
            if (closing)
                reopen = true;
            else
                panel.reveal();
        },
    };
    slot.__chatGptNavigatorInstance = handle;
    function cancelCacheTimer() {
        if (cacheTimer !== undefined)
            clearTimeout(cacheTimer);
        cacheTimer = undefined;
    }
    function stopCache() {
        cancelCacheTimer();
        cache?.stop();
        cache = undefined;
        saving = undefined;
        dirty = false;
        coverage = 'partial';
    }
    function createCache(route) {
        const version = routeVersion;
        return new conversation_cache_1.ConversationCache(route, () => (!life.signal.aborted || closing) && routeVersion === version && (0, validation_1.conversation)(location.href)?.url === route.url, (snapshot) => {
            if (clearing || resetting || closing)
                return;
            usesVirtualization ||= snapshot.virtualized;
            const cached = new Map(snapshot.rows.map((row) => [row.key, row]));
            const newRows = index.snapshot().some((row) => {
                const prior = cached.get(row.key);
                return !prior || prior.text !== row.text || prior.turnId !== row.turnId;
            });
            if (!operation?.scanning)
                coverage = newRows ? 'partial' : snapshot.coverage;
            index.restore(snapshot.rows, route.id);
            applyingCache = true;
            scan();
            applyingCache = false;
            if (newRows)
                scheduleCache();
            else if (!operation && !saving && snapshot.virtualized) {
                dirty = false;
                cancelCacheTimer();
            }
        }, (message) => { if (!closing)
            panel.setCacheStatus(message); });
    }
    function flushCache() {
        cancelCacheTimer();
        if (!dirty || !chat || clearing || resetting || outgoingBlocked)
            return saving;
        dirty = false;
        cache ??= createCache(chat);
        const task = cache.write({ rows: index.snapshot(), coverage, virtualized: usesVirtualization });
        saving = task;
        void task.then(() => { if (saving === task)
            saving = undefined; });
        return task;
    }
    function scheduleCache() {
        if (!chat || clearing || resetting)
            return;
        dirty = true;
        if (closing || operation?.scanning || cacheTimer !== undefined)
            return;
        cacheTimer = setTimeout(() => { void flushCache(); }, 800);
    }
    function discardCachedRows(status) {
        stopCache();
        index.clear();
        panel.setCacheStatus(status);
        applyingCache = true;
        scan();
        applyingCache = false;
    }
    async function clearCurrentCache() {
        if (!chat || operation || closing || clearing || resetting)
            return false;
        const version = routeVersion;
        clearing = true;
        stopCache();
        const removed = await (0, conversation_cache_1.clearConversationCache)(chat);
        if (version !== routeVersion || life.signal.aborted)
            return false;
        clearing = false;
        if (removed)
            discardCachedRows('Session cache cleared for this conversation.');
        else
            panel.setCacheStatus('Could not clear the session cache. Try again.');
        return removed;
    }
    function setNotice(message) {
        notice = message;
        panel.setStatus(message);
    }
    function clearNotice() {
        if (notice)
            setNotice('');
    }
    function clearSelection() {
        retryJump = undefined;
        panel.setJumpAction();
        selected = undefined;
        if (pendingTimer !== undefined)
            clearTimeout(pendingTimer);
        pendingTimer = undefined;
    }
    function endOperation() {
        const active = operation;
        operation = undefined;
        if (!active)
            return;
        active.controller.abort();
        if (active.scanning && !life.signal.aborted)
            panel.setScanning(false);
    }
    function beginScan() {
        if (operation || life.signal.aborted || clearing || resetting || closing)
            return;
        scan();
        const area = (0, dom_adapter_1.conversationArea)(document);
        const scroller = (0, dom_adapter_1.scrollContainer)(area);
        if (!area || !scroller || !chat || outgoingBlocked) {
            setNotice('Open a loaded conversation before starting a scan.');
            return;
        }
        selection.stop();
        clearSelection();
        navigator.clearHighlight();
        setNotice('Starting conversation scan…');
        cancelCacheTimer();
        let gaps = false;
        return runOperation(scroller, true, (session) => (0, traversal_1.scanConversation)(session, (progress) => {
            const root = anchorArea();
            if (root && (0, dom_adapter_1.virtualizedTimeline)(root) && !(0, dom_adapter_1.visibleTurnInViewport)(root, scroller))
                gaps = true;
            setNotice('Scanning · ' + messages.length + ' discovered · about ' + Math.round(progress * 100) + '% of current scroll range');
        }), (result) => {
            const summary = result === 'cancelled' ? 'Scan cancelled · partial coverage'
                : result === 'end' && !gaps ? 'Traversal reached the end' : 'Scan stopped · partial coverage';
            setNotice(summary + ' · ' + messages.length + ' prompts discovered');
            coverage = result === 'end' && !gaps ? 'traversed' : 'partial';
            dirty = true;
            void flushCache();
        });
    }
    async function runOperation(scroller, scanning, work, done) {
        if (operation)
            return;
        const active = { controller: new AbortController(), scanning };
        operation = active;
        const route = routeVersion;
        const url = chat?.url;
        const current = () => operation === active && !life.signal.aborted && routeVersion === route &&
            (0, validation_1.conversation)(location.href)?.url === url && scroller.isConnected && (0, dom_adapter_1.scrollContainer)((0, dom_adapter_1.conversationArea)(document)) === scroller;
        const origin = scroller.scrollTop;
        const topOf = (element) => {
            const originY = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
            return scroller.scrollTop + ((0, dom_adapter_1.selectionRange)(element) ?? element).getBoundingClientRect().top - originY;
        };
        const nearest = mounted.filter((entry) => entry.messageId || entry.turnId)
            .map((entry) => ({ key: entry.key, delta: origin - topOf(entry.element) }))
            .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
        const exactTop = () => {
            const entry = nearest && mounted.find((item) => item.key === nearest.key && item.element.isConnected);
            return entry && nearest ? topOf(entry.element) + nearest.delta : undefined;
        };
        const hintTop = () => {
            const hint = nearest && messages.find((item) => item.key === nearest.key)?.position;
            return hint && nearest ? hint.top + nearest.delta : undefined;
        };
        active.restoreBeforeClose = () => {
            if (!current())
                return;
            // Use the last verified observation for an immediate, best-effort return.
            scroller.scrollTo({ top: hintTop() ?? origin, behavior: 'instant' });
        };
        if (scanning)
            panel.setScanning(true);
        let result = 'partial';
        try {
            result = await work({ scroller, signal: active.controller.signal, current, sample: scan });
        }
        catch {
            result = 'partial';
        }
        finally {
            if (current() && result !== 'found') {
                await (0, traversal_1.restoreReadingPosition)(scroller, origin, current, () => {
                    scan();
                    return exactTop();
                }, hintTop);
            }
            if (operation === active) {
                const report = current();
                operation = undefined;
                if (!scanning)
                    panel.setJumpAction();
                if (scanning && !life.signal.aborted)
                    panel.setScanning(false);
                if (report) {
                    scan();
                    if (result !== 'found')
                        done(result);
                }
                else if (!life.signal.aborted && routeVersion === route && (0, validation_1.conversation)(location.href)?.url === url) {
                    setNotice(scanning ? 'Scan stopped · conversation layout changed · partial coverage'
                        : 'Could not continue the jump after the conversation layout changed.');
                    if (scanning) {
                        coverage = 'partial';
                        scheduleCache();
                    }
                }
            }
        }
    }
    function anchorArea() {
        return !life.signal.aborted && !outgoingBlocked && chat && (0, validation_1.conversation)(location.href)?.url === chat.url
            ? (0, dom_adapter_1.conversationArea)(document) : null;
    }
    function ambiguousPrompt(locator) {
        if (!locator || locator.kind === 'text')
            return false;
        return lastRendered.filter((row) => (locator.kind === 'message' ? row.messageId : row.turnId) === locator.id).length > 1;
    }
    function foundTarget() {
        setNotice('Target found.');
        if (usesVirtualization)
            scheduleCache();
    }
    function smartJump(scroller, key, resolve) {
        const route = chat?.url;
        const search = (deep) => {
            if (operation || !route || (0, validation_1.conversation)(location.href)?.url !== route || !scroller.isConnected)
                return;
            retryJump = undefined;
            panel.setJumpAction('Cancel search');
            setNotice(deep ? 'Searching entire conversation…' : 'Loading target… Message is not currently mounted.');
            const known = messages.map(({ key, ordinal, position }) => ({ key, ordinal, ...(position ? { position } : {}) }));
            let ambiguous = false;
            const inspect = () => {
                const match = resolve();
                if (match === 'ambiguous') {
                    ambiguous = true;
                    operation?.controller.abort();
                }
                return match === true;
            };
            const observedRows = () => {
                const byKey = new Map(messages.map((row) => [row.key, row]));
                return mounted.flatMap(({ key }) => byKey.get(key) ?? []);
            };
            void runOperation(scroller, false, (session) => deep
                ? (0, traversal_1.searchEntireConversation)(session, inspect)
                : (0, traversal_1.seekConversation)(session, known.find((item) => item.key === key), known, observedRows, inspect, () => setNotice('Searching nearby…')), (result) => {
                if (ambiguous)
                    setNotice('Target unavailable. Multiple matches were found.');
                else if (result === 'cancelled')
                    setNotice('Search cancelled.');
                else if (deep)
                    setNotice('Target unavailable.');
                else {
                    setNotice('Could not locate this message quickly.');
                    retryJump = () => search(true);
                    panel.setJumpAction('Search entire conversation');
                }
            });
        };
        search(false);
    }
    function waitFor(message) {
        if (operation)
            return;
        clearSelection();
        scan();
        if (life.signal.aborted)
            return;
        selected = message;
        const area = anchorArea();
        const scroller = (0, dom_adapter_1.virtualizedTimeline)(area);
        if (scroller) {
            const prompt = 'favorite' in message;
            selected = undefined;
            const resolve = () => {
                if (prompt) {
                    const target = (0, message_index_1.resolveSaved)(message, chat?.id, mounted);
                    if (ambiguousPrompt(message.locator))
                        return 'ambiguous';
                    if (!target || !navigator.jump(target))
                        return false;
                }
                else {
                    const target = (0, locator_1.resolveAnchor)(anchorArea(), chat, message);
                    if (target === 'ambiguous')
                        return 'ambiguous';
                    if (typeof target !== 'object' || !navigator.jumpTo(target.element, target.range))
                        return false;
                }
                foundTarget();
                return true;
            };
            const direct = resolve();
            if (direct === 'ambiguous')
                return setNotice('Target unavailable. Multiple matches were found.');
            if (direct)
                return;
            if (!prompt || message.locator.kind !== 'text') {
                const turnId = prompt && message.locator.kind === 'turn' ? message.locator.id
                    : !prompt ? message.locator.owner.turnId : undefined;
                const row = messages.find((item) => item.key === message.key || (turnId && item.turnId === turnId));
                smartJump(scroller, row?.key, resolve);
                return;
            }
        }
        selected = message;
        if (!('favorite' in message)) {
            setNotice('Looking for the saved anchor in this conversation.');
            retryAnchor(message, 0);
            return;
        }
        if (trySelection())
            return;
        setNotice('Looking for the saved message in this conversation…');
        pendingTimer = setTimeout(() => {
            pendingTimer = undefined;
            if (selected)
                setNotice('Saved message unavailable in the rendered chat. It may have been removed or be on another branch. Scroll or refresh to try again.');
        }, 5000);
        scan();
    }
    function trySelection() {
        if (!selected || !('favorite' in selected))
            return false;
        if (ambiguousPrompt(selected.locator)) {
            clearSelection();
            setNotice('Target unavailable. Multiple matches were found.');
            return true;
        }
        const target = (0, message_index_1.resolveSaved)(selected, chat?.id, mounted);
        if (!target || !navigator.jump(target))
            return false;
        clearSelection();
        clearNotice();
        return true;
    }
    function retryAnchor(anchor, attempt) {
        if (life.signal.aborted || selected?.key !== anchor.key)
            return;
        const target = (0, locator_1.resolveAnchor)(anchorArea(), chat, anchor);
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
    function syncRoute() {
        if (location.href === currentUrl)
            return false;
        currentUrl = location.href;
        if (!(0, validation_1.isChatPage)(currentUrl)) {
            life.abort();
            return true;
        }
        const next = (0, validation_1.conversation)(currentUrl);
        if (next?.url === chat?.url && routeVersion > 0)
            return false;
        routeVersion += 1;
        stopCache();
        clearing = false;
        panel.setCacheStatus('');
        endOperation();
        selection.stop();
        if (chat?.id && next?.id !== chat.id) {
            for (const message of lastRendered)
                outgoing.set(message.element, message);
        }
        chat = next;
        outgoingBlocked = true;
        clearSelection();
        clearNotice();
        navigator.close();
        messages = [];
        mounted = [];
        usesVirtualization = false;
        index.clear();
        lastRendered = [];
        panel.updateIndex(chat, messages, true);
        if (chat && !resetting) {
            cache = createCache(chat);
            cache.load();
        }
        return true;
    }
    function scan() {
        if (closing)
            return;
        syncRoute();
        if (life.signal.aborted)
            return;
        const area = (0, dom_adapter_1.conversationArea)(document);
        outgoingBlocked = false;
        const rendered = (0, dom_adapter_1.readConversation)(area).filter((message) => {
            const before = outgoing.get(message.element);
            if (!before)
                return true;
            if (before.messageId === message.messageId && before.turnId === message.turnId && before.text === message.text) {
                outgoingBlocked = true;
                return false;
            }
            outgoing.delete(message.element);
            return true;
        });
        lastRendered = rendered;
        mounted = index.build(rendered, chat?.id ?? 'unsaved');
        const timeline = (0, dom_adapter_1.virtualizedTimeline)(area);
        usesVirtualization ||= !!timeline;
        const updated = chat ? index.merge(mounted, timeline ?? (0, dom_adapter_1.scrollContainer)(area), usesVirtualization) : mounted;
        const stable = (rows) => rows.filter((row) => row.messageId || row.turnId);
        if (chat && !clearing && !resetting && !applyingCache && !sameIndex(stable(messages), stable(updated), false)) {
            if (!operation?.scanning)
                coverage = 'partial';
            scheduleCache();
        }
        if (dirty && !outgoingBlocked && !operation?.scanning && !applyingCache)
            scheduleCache();
        panel.setContext(updated.length ? usesVirtualization
            ? mounted.length + ' mounted · ' + updated.length + ' discovered in this tab' : '' : !area ? 'No conversation root was detected.' :
            (0, dom_adapter_1.conversationLoading)(document) ? 'The conversation is still loading. Wait for the messages, then refresh if needed.' : '');
        panel.refreshLayout();
        if (!sameIndex(messages, updated)) {
            panel.updateIndex(chat, updated, true);
        }
        messages = updated;
        navigator.update(mounted, area);
        if (!operation)
            trySelection();
    }
    async function refreshState(checkPending = false) {
        const version = revision;
        const route = routeVersion;
        try {
            const state = await (0, client_1.savedState)();
            if (life.signal.aborted || version !== revision)
                return;
            panel.updateState(state);
            if (!checkPending || route !== routeVersion)
                return;
            const key = await (0, client_1.pendingMessage)();
            if (life.signal.aborted || route !== routeVersion || version !== revision)
                return;
            const message = state.saved.find((item) => item.key === key) ?? state.anchors.find((item) => item.key === key);
            if (key === 'unavailable')
                setNotice('The saved conversation did not open. It may have been removed or access may have changed.');
            if (message)
                waitFor(message);
        }
        catch {
            if (!life.signal.aborted)
                setNotice('Navigator storage is unavailable. Close and activate the extension again.');
        }
    }
    life.signal.addEventListener('abort', () => {
        if (!closing)
            stopCache();
        endOperation();
        selection.stop();
        navigator.close();
        clearSelection();
        messages = [];
        mounted = [];
        index.clear();
        lastRendered = [];
        outgoing = new WeakMap();
        if (!closing && slot.__chatGptNavigatorInstance === handle)
            delete slot.__chatGptNavigatorInstance;
    }, { once: true });
    const appearance = () => panel.setTheme((0, dom_adapter_1.theme)(document));
    appearance();
    (0, observer_1.observeConversation)(document, scan, () => {
        if (syncRoute() && !life.signal.aborted)
            scan();
    }, appearance, life.signal);
    window.addEventListener('focus', () => void refreshState(), { signal: life.signal });
    scan();
    void refreshState(true);
}
start();
