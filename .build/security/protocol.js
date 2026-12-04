"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CHANNEL = void 0;
exports.parseRequest = parseRequest;
exports.isEligibleSender = isEligibleSender;
const validation_1 = require("./validation");
const anchors_1 = require("./anchors");
const model_1 = require("../storage/model");
const session_cache_1 = require("./session-cache");
exports.CHANNEL = 'chatgpt-navigator.v1';
function parseRequest(value) {
    if (!(0, validation_1.record)(value) || value.channel !== exports.CHANNEL)
        return;
    if (value.action === 'read' || value.action === 'pending')
        return { action: value.action };
    if (value.action === 'open' && (0, anchors_1.isSavedKey)(value.key))
        return { action: value.action, key: value.key };
    if (typeof value.action === 'string' && value.action.startsWith('cache-'))
        return (0, session_cache_1.parseCacheRequest)(value);
    return (0, model_1.parseMutation)(value);
}
function isEligibleSender(sender, extensionId) {
    return sender.id === extensionId && Number.isInteger(sender.tab?.id) && sender.frameId === 0 &&
        typeof sender.documentId === 'string' && typeof sender.url === 'string' && (0, validation_1.isChatPage)(sender.url) &&
        sender.origin === 'https://chatgpt.com' &&
        (sender.documentLifecycle === undefined || sender.documentLifecycle === 'active');
}
