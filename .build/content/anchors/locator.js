"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.captureAnchor = captureAnchor;
exports.resolveAnchor = resolveAnchor;
const anchors_1 = require("../../security/anchors");
const dom_adapter_1 = require("../dom-adapter");
const normalized = (text) => text.replace(/\s+/gu, ' ').trim();
function digest(text) {
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < text.length; index += 1) {
        const unit = text.charCodeAt(index);
        first = Math.imul(first ^ unit, 0x01000193);
        second = Math.imul(second ^ unit, 0x85ebca77);
    }
    return (first >>> 0).toString(16).padStart(8, '0') + (second >>> 0).toString(16).padStart(8, '0');
}
function signature(item) {
    const text = (0, anchors_1.isTextType)(item.type) ? (0, dom_adapter_1.anchorText)(item.element) : undefined;
    if ((0, anchors_1.isTextType)(item.type) && !text)
        return;
    const plain = text && normalized(text.text);
    if (plain && text) {
        const body = item.type === 'code' ? text.text.trimEnd() : plain;
        return { digest: digest(JSON.stringify(['text', item.type, body])), text };
    }
    const visual = (0, dom_adapter_1.anchorVisualEvidence)(item);
    if (visual)
        return { digest: digest(JSON.stringify(['component', item.type, visual])) };
}
function captureRange(text, range) {
    if (range.collapsed)
        return;
    const first = text.parts.find((part) => part.node === range.startContainer);
    const last = text.parts.find((part) => part.node === range.endContainer);
    if (!first || !last)
        return;
    const start = first.start + range.startOffset;
    const end = last.start + range.endOffset;
    if (end <= start || !text.text.slice(start, end).trim())
        return;
    return { start, end, digest: digest(text.text.slice(start, end)) };
}
function restoreRange(text, info) {
    if (!text || info.end > text.text.length || digest(text.text.slice(info.start, info.end)) !== info.digest)
        return;
    const first = text.parts.find((part) => part.start <= info.start && info.start < part.end);
    const last = text.parts.find((part) => part.start < info.end && info.end <= part.end);
    if (!first || !last)
        return;
    const range = first.node.ownerDocument.createRange();
    range.setStart(first.node, info.start - first.start);
    range.setEnd(last.node, info.end - last.start);
    return range;
}
function resolve(area, locator) {
    const scope = (0, dom_adapter_1.findAnchorScope)(area, locator.owner);
    if (!scope)
        return 'missing';
    if (scope === 'ambiguous')
        return scope;
    let result = 'missing';
    for (const candidate of (0, dom_adapter_1.anchorCandidates)(area, scope, locator.type)) {
        const evidence = signature(candidate);
        if (!evidence || evidence.digest !== locator.digest)
            continue;
        const range = locator.range ? restoreRange(evidence.text, locator.range) : undefined;
        if (locator.range && !range)
            continue;
        if (result !== 'missing')
            return 'ambiguous';
        result = { element: candidate.element, ...(range && { range }) };
    }
    return result;
}
function captureAnchor(area, item, range) {
    const evidence = signature(item);
    if (!evidence)
        return;
    const offsets = range && evidence.text && captureRange(evidence.text, range);
    if (range && !offsets)
        return;
    const locator = {
        version: 1, owner: item.scope.owner, type: item.type, digest: evidence.digest, ...(offsets && { range: offsets }),
    };
    const result = resolve(area, locator);
    if (result === 'ambiguous')
        return result;
    if (typeof result === 'object' && result.element === item.element)
        return locator;
}
function resolveAnchor(area, chat, anchor) {
    if (!area || chat?.id !== anchor.conversationId || chat.url !== anchor.url)
        return 'missing';
    return resolve(area, anchor.locator);
}
