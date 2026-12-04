"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SessionCache = void 0;
const session_cache_1 = require("../security/session-cache");
const validation_1 = require("../security/validation");
const PREFIX = 'conversation-cache:';
const storageKey = (tabId, id) => PREFIX + tabId + ':' + id;
function parseEntry(key, value, now) {
    if (!(0, validation_1.record)(value) || value.version !== session_cache_1.CACHE_VERSION || typeof value.tabId !== 'number' ||
        !Number.isSafeInteger(value.tabId) || value.tabId < 0 ||
        !(0, validation_1.isIdentifier)(value.lease) || !(0, session_cache_1.validTime)(value.openedAt) || value.openedAt > now ||
        !(value.sequence === 0 || (0, session_cache_1.validTime)(value.sequence)))
        return;
    const chat = (0, validation_1.conversation)(value.url);
    if (!chat || chat.url !== value.url || chat.id !== value.conversationId || key !== storageKey(value.tabId, chat.id))
        return;
    const entry = { version: session_cache_1.CACHE_VERSION, tabId: value.tabId, conversationId: chat.id, url: chat.url,
        lease: value.lease, openedAt: value.openedAt, sequence: value.sequence };
    if (value.data !== undefined) {
        if (!(0, validation_1.record)(value.data) || !(0, session_cache_1.validTime)(value.data.updatedAt) || value.data.updatedAt > now ||
            value.data.expiresAt !== value.data.updatedAt + session_cache_1.CACHE_TTL)
            return;
        if (value.data.expiresAt > now) {
            const snapshot = (0, session_cache_1.parseCacheSnapshot)(value.data.snapshot, chat);
            if (!snapshot)
                return;
            entry.data = { snapshot, updatedAt: value.data.updatedAt, expiresAt: value.data.expiresAt };
        }
    }
    if (!entry.data && entry.openedAt + session_cache_1.CACHE_TTL <= now)
        return;
    return entry;
}
// An incomplete scan may add discoveries, but cannot infer that an unseen turn was deleted.
function keepUnseen(previous, next) {
    const keys = new Set(next.rows.map(({ key }) => key));
    const identifiedTurns = new Map();
    for (const { turnId, messageId } of next.rows) {
        if (turnId)
            identifiedTurns.set(turnId, !!messageId && !identifiedTurns.has(turnId));
    }
    const rows = [...next.rows, ...previous.rows.filter(({ key, turnId }) => !keys.has(key) && (!turnId || !identifiedTurns.get(turnId)))];
    rows.sort((a, b) => a.order - b.order);
    const same = rows.length === previous.rows.length && rows.every((row, i) => {
        const prior = previous.rows[i];
        return prior?.key === row.key && prior.text === row.text && prior.turnId === row.turnId;
    });
    return { coverage: same ? previous.coverage : 'partial', virtualized: true, rows };
}
class SessionCache {
    area;
    clock;
    queue = Promise.resolve();
    constructor(area, clock = Date.now) {
        this.area = area;
        this.clock = clock;
    }
    serialize(work) {
        const result = this.queue.then(work);
        this.queue = result.catch(() => undefined);
        return result;
    }
    // The worker serializes this with grant checks, reset, and tab removal.
    async access(tabId, request) {
        const chat = (0, validation_1.conversation)(request.url);
        if (!chat)
            return { status: 'stale' };
        const now = this.clock();
        const key = storageKey(tabId, chat.id);
        if (request.action === 'cache-clear') {
            await this.area.remove(key);
            return { status: 'ok' };
        }
        const entries = await this.prune(now);
        const previous = entries.get(key);
        if (request.action === 'cache-read') {
            const entry = { version: session_cache_1.CACHE_VERSION, tabId, conversationId: chat.id, url: chat.url,
                lease: crypto.randomUUID(), openedAt: now, sequence: 0 };
            if (previous?.url === chat.url && previous.data)
                entry.data = previous.data;
            const failure = await this.commit(entries, key, entry);
            return failure ? { ...failure, data: entry.data } : { status: 'ok', lease: entry.lease, data: entry.data };
        }
        if (previous?.url !== chat.url || previous.lease !== request.lease)
            return { status: 'stale' };
        if (request.sequence <= previous.sequence)
            return { status: 'stale' };
        const raw = previous.data && request.snapshot.virtualized && request.snapshot.coverage === 'partial'
            ? keepUnseen(previous.data.snapshot, request.snapshot) : request.snapshot;
        const snapshot = (0, session_cache_1.parseCacheSnapshot)(raw, chat);
        if (!snapshot)
            return { status: 'limit' };
        const old = previous.data;
        const same = old && JSON.stringify(old.snapshot) === JSON.stringify(snapshot);
        const data = same ? old : { snapshot, updatedAt: now, expiresAt: now + session_cache_1.CACHE_TTL };
        const failure = await this.commit(entries, key, { ...previous, sequence: request.sequence, data });
        return failure ?? { status: 'ok', info: { count: data.snapshot.rows.length, coverage: data.snapshot.coverage,
                updatedAt: data.updatedAt } };
    }
    async remove(tabId) {
        const prefix = tabId === undefined ? PREFIX : PREFIX + tabId + ':';
        const keys = Object.keys(await this.area.get(null)).filter((key) => key.startsWith(prefix));
        if (keys.length)
            await this.area.remove(keys);
        if (tabId !== undefined)
            await this.prune(this.clock());
    }
    async prune(now) {
        const entries = new Map();
        const remove = [];
        const strip = {};
        for (const [key, value] of Object.entries(await this.area.get(null))) {
            if (!key.startsWith(PREFIX))
                continue;
            const entry = parseEntry(key, value, now);
            if (!entry) {
                remove.push(key);
            }
            else {
                entries.set(key, entry);
                if ((0, validation_1.record)(value) && value.data !== undefined && !entry.data)
                    strip[key] = entry;
            }
        }
        if (remove.length)
            await this.area.remove(remove);
        if (Object.keys(strip).length)
            await this.area.set(strip);
        return entries;
    }
    async commit(entries, key, entry) {
        const bytes = key.length + (0, session_cache_1.cacheBytes)(entry);
        entries.delete(key);
        let total = bytes;
        for (const [otherKey, other] of entries)
            total += otherKey.length + (0, session_cache_1.cacheBytes)(other);
        if (bytes > session_cache_1.CACHE_RECORD_BYTES || total > session_cache_1.CACHE_TOTAL_BYTES || entries.size >= session_cache_1.CACHE_RECORDS)
            return { status: 'limit' };
        try {
            await this.area.set({ [key]: entry });
        }
        catch {
            return { status: 'quota' };
        }
    }
}
exports.SessionCache = SessionCache;
