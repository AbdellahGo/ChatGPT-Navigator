"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CACHE_TEXT_LIMIT = exports.CACHE_ROWS = exports.CACHE_RECORDS = exports.CACHE_TOTAL_BYTES = exports.CACHE_RECORD_BYTES = exports.CACHE_TTL = exports.CACHE_VERSION = void 0;
exports.cacheBytes = cacheBytes;
exports.validTime = validTime;
exports.parseCacheSnapshot = parseCacheSnapshot;
exports.parseCacheRequest = parseCacheRequest;
const validation_1 = require("./validation");
exports.CACHE_VERSION = 1;
exports.CACHE_TTL = 24 * 60 * 60 * 1000;
exports.CACHE_RECORD_BYTES = 2 * 1024 * 1024;
exports.CACHE_TOTAL_BYTES = 6 * 1024 * 1024;
exports.CACHE_RECORDS = 128;
exports.CACHE_ROWS = 8000;
exports.CACHE_TEXT_LIMIT = 128 * 1024;
function cacheBytes(value) {
    return new TextEncoder().encode(JSON.stringify(value)).length;
}
function coordinate(value, min) {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= 1e9;
}
function validTime(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function parseCacheSnapshot(value, chat) {
    if (!(0, validation_1.record)(value) || (value.coverage !== 'partial' && value.coverage !== 'traversed') ||
        typeof value.virtualized !== 'boolean' || !Array.isArray(value.rows) || value.rows.length > exports.CACHE_ROWS)
        return;
    const rows = [];
    const keys = new Set();
    let textLength = 0;
    let previousOrder = -Infinity;
    for (const raw of value.rows) {
        if (!(0, validation_1.record)(raw) || typeof raw.text !== 'string' || raw.text.length > exports.CACHE_TEXT_LIMIT ||
            !coordinate(raw.order, -1e9) || raw.order < previousOrder)
            return;
        textLength += raw.text.length;
        if (textLength > exports.CACHE_RECORD_BYTES)
            return;
        const messageId = (0, validation_1.isIdentifier)(raw.messageId) ? raw.messageId : undefined;
        const turnId = (0, validation_1.isIdentifier)(raw.turnId) ? raw.turnId : undefined;
        if ((raw.messageId !== undefined && !messageId) || (raw.turnId !== undefined && !turnId))
            return;
        const id = messageId ?? turnId;
        if (!id)
            return;
        const key = (0, validation_1.messageKey)(chat.id, { kind: messageId ? 'message' : 'turn', id });
        if (key !== raw.key || keys.has(key))
            return;
        const row = { key, text: raw.text, order: raw.order };
        if (messageId)
            row.messageId = messageId;
        if (turnId)
            row.turnId = turnId;
        if (raw.position !== undefined) {
            if (!(0, validation_1.record)(raw.position) || !coordinate(raw.position.top, 0) || !coordinate(raw.position.extent, 0))
                return;
            row.position = { top: raw.position.top, extent: raw.position.extent };
        }
        keys.add(key);
        previousOrder = row.order;
        rows.push(row);
    }
    const snapshot = { coverage: value.coverage, virtualized: value.virtualized, rows };
    if (cacheBytes(snapshot) <= exports.CACHE_RECORD_BYTES)
        return snapshot;
}
function parseCacheRequest(value) {
    const chat = (0, validation_1.conversation)(value.url);
    if (!chat || chat.url !== value.url)
        return;
    if (value.action === 'cache-read' || value.action === 'cache-clear')
        return { action: value.action, url: chat.url };
    if (!(0, validation_1.isIdentifier)(value.lease))
        return;
    if (value.action !== 'cache-write' || !validTime(value.sequence))
        return;
    const snapshot = parseCacheSnapshot(value.snapshot, chat);
    if (snapshot)
        return { action: value.action, url: chat.url, lease: value.lease, sequence: value.sequence, snapshot };
}
