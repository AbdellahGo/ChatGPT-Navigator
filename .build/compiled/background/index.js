"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const repository_1 = require("../storage/repository");
const session_cache_1 = require("../storage/session-cache");
const protocol_1 = require("../security/protocol");
const validation_1 = require("../security/validation");
const anchors_1 = require("../security/anchors");
const local = chrome.storage.local;
const session = chrome.storage.session;
const repository = new repository_1.Repository(local);
const cache = new session_cache_1.SessionCache(session);
const storageReady = Promise.all([
    local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
    session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
]).then(() => true, () => false);
const grantKey = (tabId) => 'grant:' + tabId;
const pendingKey = (tabId) => 'pending:' + tabId;
const TITLE = 'Open ChatGPT Navigator';
async function activate(tab) {
    const tabId = tab.id;
    if (tabId === undefined)
        return;
    if (!(0, validation_1.isChatPage)(tab.url)) {
        await chrome.action.setTitle({ tabId, title: 'ChatGPT Navigator works on ChatGPT conversation pages' });
        return;
    }
    if (!await storageReady)
        throw new Error('Storage access could not be restricted');
    await chrome.action.setTitle({ tabId, title: TITLE });
    const [probe] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        world: 'ISOLATED',
        func: () => location.origin === 'https://chatgpt.com' && window === window.top,
    });
    if (!probe?.result || probe.frameId !== 0 || !probe.documentId)
        return;
    await cache.serialize(() => session.set({ [grantKey(tabId)]: probe.documentId }));
    await chrome.scripting.executeScript({
        target: { tabId, documentIds: [probe.documentId] },
        world: 'ISOLATED',
        files: ['content.js'],
    });
}
async function handle(request, sender) {
    if (!(0, protocol_1.isEligibleSender)(sender, chrome.runtime.id) || !await storageReady)
        throw new Error('Unauthorized');
    const tabId = sender.tab.id;
    if ((await session.get(grantKey(tabId)))[grantKey(tabId)] !== sender.documentId)
        throw new Error('Unauthorized');
    // MessageSender.url can stay at the document's initial URL through an SPA route change.
    const activeUrl = sender.tab.url ?? sender.url;
    if (!(0, validation_1.isChatPage)(activeUrl))
        throw new Error('Unauthorized route');
    const current = (0, validation_1.conversation)(activeUrl);
    if (request.action === 'cache-read' || request.action === 'cache-write' || request.action === 'cache-clear') {
        if (request.url !== current?.url)
            throw new Error('Unauthorized cache route');
        return cache.access(tabId, request);
    }
    if (request.action === 'read')
        return repository.read();
    if (request.action === 'pending') {
        const key = pendingKey(tabId);
        const pending = (await session.get(key))[key];
        if (!(0, validation_1.record)(pending) || !(0, anchors_1.isSavedKey)(pending.key))
            return null;
        await session.remove(key);
        if (typeof pending.expires !== 'number' || pending.expires < Date.now())
            return null;
        const state = await repository.read();
        if (!state.saved.some((entry) => entry.key === pending.key) && !state.anchors.some((entry) => entry.key === pending.key))
            return null;
        return pending.url === current?.url ? pending.key : 'unavailable';
    }
    if (request.action === 'open') {
        const state = await repository.read();
        const saved = state.saved.find((entry) => entry.key === request.key) ??
            state.anchors.find((entry) => entry.key === request.key);
        const target = saved && (0, validation_1.conversation)(saved.url);
        if (!saved || !target || target.url === current?.url)
            throw new Error('Invalid destination');
        const key = pendingKey(tabId);
        await session.set({ [key]: { url: target.url, key: saved.key, expires: Date.now() + 10 * 60 * 1000 } });
        try {
            await chrome.tabs.update(tabId, { url: target.url });
        }
        catch (error) {
            await session.remove(key);
            throw error;
        }
        return null;
    }
    if (request.action === 'reset') {
        const pending = Object.keys(await session.get(null)).filter((key) => /^pending:\d+$/u.test(key));
        if (pending.length)
            await session.remove(pending);
        await cache.remove();
    }
    return repository.write(request, current?.url ?? '');
}
chrome.action.onClicked.addListener((tab) => {
    void activate(tab).catch(() => {
        if (tab.id !== undefined) {
            void chrome.action.setTitle({ tabId: tab.id, title: 'ChatGPT Navigator could not open. Try again on ChatGPT.' })
                .catch(() => undefined);
        }
    });
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
    const request = (0, protocol_1.parseRequest)(message);
    if (!request || !(0, protocol_1.isEligibleSender)(sender, chrome.runtime.id))
        return;
    const answer = request.action === 'reset' || request.action.startsWith('cache-')
        ? cache.serialize(() => handle(request, sender)) : handle(request, sender);
    void answer.then((value) => reply({ ok: true, value }), () => reply({ ok: false }));
    return true;
});
chrome.tabs.onRemoved.addListener((tabId) => {
    void cache.serialize(async () => {
        await session.remove([grantKey(tabId), pendingKey(tabId)]);
        await cache.remove(tabId);
    }).catch(() => undefined);
});
