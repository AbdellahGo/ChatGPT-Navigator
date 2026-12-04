"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COLLECTION_NAME_LIMIT = exports.PREVIEW_LIMIT = exports.ORIGIN = void 0;
exports.record = record;
exports.isChatPage = isChatPage;
exports.conversation = conversation;
exports.isIdentifier = isIdentifier;
exports.parseLocator = parseLocator;
exports.messageKey = messageKey;
exports.isMessageKey = isMessageKey;
exports.preview = preview;
exports.collectionName = collectionName;
exports.validWidth = validWidth;
exports.ORIGIN = 'https://chatgpt.com';
exports.PREVIEW_LIMIT = 180;
exports.COLLECTION_NAME_LIMIT = 60;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function record(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function safeUrl(value) {
    if (typeof value !== 'string' || value.length > 2048)
        return;
    try {
        const url = new URL(value);
        if (url.protocol === 'https:' && url.origin === exports.ORIGIN && !url.username && !url.password)
            return url;
    }
    catch {
        return;
    }
}
function isChatPage(value) {
    const url = safeUrl(value);
    return !!url && (/^\/(?:c\/[A-Za-z0-9_-]+\/?)?$/u.test(url.pathname) ||
        /^\/g\/g-[A-Za-z0-9_-]+(?:\/c\/[A-Za-z0-9_-]+)?\/?$/u.test(url.pathname));
}
function conversation(value) {
    const url = safeUrl(value);
    const match = url && /^(\/(?:g\/g-[A-Za-z0-9_-]+\/)?c\/([A-Za-z0-9_-]{1,128}))\/?$/u.exec(url.pathname);
    if (match?.[1] && match[2])
        return { id: match[2], url: exports.ORIGIN + match[1] };
}
function isIdentifier(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}
function parseLocator(value) {
    if (!record(value) || !isIdentifier(value.id))
        return;
    if (value.kind === 'message' || value.kind === 'turn')
        return { kind: value.kind, id: value.id };
    if (value.kind === 'text' && /^[0-9a-f]{16}-[0-9]+$/u.test(value.id))
        return { kind: 'text', id: value.id };
}
function messageKey(conversationId, locator) {
    return [conversationId, locator.kind, locator.id].join(':');
}
function isMessageKey(value) {
    if (typeof value !== 'string' || value.length > 270)
        return false;
    const [id, kind, messageId, extra] = value.split(':');
    return extra === undefined && isIdentifier(id) && !!parseLocator({ kind, id: messageId });
}
function preview(text) {
    const trimmed = text.replace(/\s+/gu, ' ').trim();
    if (trimmed.length <= exports.PREVIEW_LIMIT)
        return trimmed;
    let shortened = '';
    for (const { segment } of graphemes.segment(trimmed)) {
        if (shortened.length + segment.length >= exports.PREVIEW_LIMIT)
            break;
        shortened += segment;
    }
    return shortened.trimEnd() + '…';
}
function collectionName(value) {
    if (typeof value !== 'string' || value.length > exports.COLLECTION_NAME_LIMIT || /[\u0000-\u001f\u007f]/u.test(value))
        return;
    return value.trim() || undefined;
}
function validWidth(value) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 280 && value <= 550;
}
