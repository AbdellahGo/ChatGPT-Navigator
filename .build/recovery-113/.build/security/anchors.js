"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ANCHOR_TYPES = exports.ANCHOR_TEXT_LIMIT = exports.ANCHOR_DESCRIPTION_LIMIT = exports.ANCHOR_NAME_LIMIT = void 0;
exports.isAnchorKey = isAnchorKey;
exports.isSavedKey = isSavedKey;
exports.isTextType = isTextType;
exports.parseOwner = parseOwner;
exports.parseAnchorLocator = parseAnchorLocator;
exports.anchorDetails = anchorDetails;
exports.parseAnchorInput = parseAnchorInput;
exports.parseSavedAnchor = parseSavedAnchor;
const validation_1 = require("./validation");
exports.ANCHOR_NAME_LIMIT = 80;
exports.ANCHOR_DESCRIPTION_LIMIT = 400;
exports.ANCHOR_TEXT_LIMIT = 65536;
exports.ANCHOR_TYPES = [
    'heading', 'paragraph', 'code', 'table', 'diagram', 'chart', 'image', 'writing', 'list', 'block', 'embed',
];
function isAnchorKey(value) {
    return typeof value === 'string' && /^anchor:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);
}
function isSavedKey(value) {
    return isAnchorKey(value) || (0, validation_1.isMessageKey)(value);
}
function isDigest(value) {
    return typeof value === 'string' && /^[0-9a-f]{16}$/u.test(value);
}
function isTextType(type) {
    return type !== 'image' && type !== 'diagram' && type !== 'chart' && type !== 'embed';
}
function parseOwner(value) {
    if (!(0, validation_1.record)(value) || (value.role !== 'assistant' && value.role !== 'user'))
        return;
    const { role, messageId, turnId } = value;
    if (messageId !== undefined && !(0, validation_1.isIdentifier)(messageId) || turnId !== undefined && !(0, validation_1.isIdentifier)(turnId))
        return;
    if (messageId === undefined && turnId === undefined)
        return;
    return { role, ...(messageId && { messageId }), ...(turnId && { turnId }) };
}
function parseAnchorLocator(value) {
    if (!(0, validation_1.record)(value) || value.version !== 1 || !isDigest(value.digest) ||
        !exports.ANCHOR_TYPES.some((type) => type === value.type))
        return;
    const type = value.type;
    const owner = parseOwner(value.owner);
    if (!owner)
        return;
    let range;
    if (value.range !== undefined) {
        if (!isTextType(type) || !(0, validation_1.record)(value.range))
            return;
        const { start, end, digest } = value.range;
        if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) ||
            !Number.isInteger(end) || start < 0 || end <= start || end > exports.ANCHOR_TEXT_LIMIT || !isDigest(digest))
            return;
        range = { start, end, digest };
    }
    return { version: 1, owner, type, digest: value.digest, ...(range && { range }) };
}
function anchorDetails(value) {
    if (typeof value.name !== 'string' || value.name.length > exports.ANCHOR_NAME_LIMIT ||
        /[\u0000-\u001f\u007f]/u.test(value.name) || typeof value.description !== 'string' ||
        value.description.length > exports.ANCHOR_DESCRIPTION_LIMIT ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.description))
        return;
    const name = value.name.trim();
    if (!name)
        return;
    return { name, description: value.description.trim() };
}
function parseAnchorInput(value) {
    if (!(0, validation_1.record)(value))
        return;
    const route = (0, validation_1.conversation)(value.url);
    const locator = parseAnchorLocator(value.locator);
    const details = anchorDetails(value);
    if (!route || route.url !== value.url || !locator || !details)
        return;
    return { ...details, locator, url: route.url };
}
function parseSavedAnchor(value) {
    if (!(0, validation_1.record)(value) || !isAnchorKey(value.key) || typeof value.createdAt !== 'number' ||
        !Number.isSafeInteger(value.createdAt) || value.createdAt < 0)
        return;
    const anchor = parseAnchorInput(value);
    const route = anchor && (0, validation_1.conversation)(anchor.url);
    if (!anchor || !route || value.conversationId !== route.id)
        return;
    return { ...anchor, key: value.key, createdAt: value.createdAt, conversationId: route.id };
}
