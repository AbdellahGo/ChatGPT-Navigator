"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageIndex = exports.TEXTLESS = void 0;
exports.resolveSaved = resolveSaved;
const dom_adapter_1 = require("./dom-adapter");
const validation_1 = require("../security/validation");
exports.TEXTLESS = 'Message without visible text';
function fingerprint(text) {
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < text.length; index += 1) {
        const unit = text.charCodeAt(index);
        first = Math.imul(first ^ unit, 0x01000193);
        second = Math.imul(second ^ unit, 0x85ebca77);
    }
    return (first >>> 0).toString(16).padStart(8, '0') +
        (second >>> 0).toString(16).padStart(8, '0') + '-' + text.length;
}
class MessageIndex {
    transient = new WeakMap();
    nextTransient = 0;
    accumulated = new Map();
    hostOrder = new Map();
    authoritative = false;
    build(rendered, conversationId) {
        const seen = new Set();
        const fallbackCounts = new Map();
        const textCounts = new Map();
        for (const { text } of rendered) {
            if (text)
                textCounts.set(text, (textCounts.get(text) ?? 0) + 1);
        }
        const ids = rendered.map((message) => {
            if (message.messageId)
                return { kind: 'message', id: message.messageId };
            if (message.turnId)
                return { kind: 'turn', id: message.turnId };
            if (!message.text || textCounts.get(message.text) !== 1)
                return;
            const id = fingerprint(message.text);
            fallbackCounts.set(id, (fallbackCounts.get(id) ?? 0) + 1);
            return { kind: 'text', id };
        });
        const identifiedTurns = new Set(rendered.filter((item) => item.messageId && item.turnId).map((item) => item.turnId));
        const result = [];
        for (const [position, message] of rendered.entries()) {
            let locator = ids[position];
            if (locator?.kind === 'turn' && identifiedTurns.has(locator.id))
                continue;
            if (locator?.kind === 'text' && fallbackCounts.get(locator.id) !== 1)
                locator = undefined;
            let key;
            if (locator)
                key = (0, validation_1.messageKey)(conversationId, locator);
            else {
                let id = this.transient.get(message.element);
                if (id === undefined) {
                    id = ++this.nextTransient;
                    this.transient.set(message.element, id);
                }
                key = 'visible:' + id;
            }
            if (seen.has(key))
                continue;
            seen.add(key);
            result.push({ ...message, key, conversationId, locator, ordinal: result.length + 1 });
        }
        return result;
    }
    clear() {
        this.accumulated.clear();
        this.hostOrder.clear();
        this.authoritative = false;
        this.transient = new WeakMap();
        this.nextTransient = 0;
    }
    snapshot() {
        return this.ordered([...this.accumulated.values()]).map(({ message, order }, ordinal) => {
            const row = { key: message.key, text: message.text,
                order: this.hostOrder.size ? ordinal : Math.round(order * 100) / 100 };
            if (message.messageId)
                row.messageId = message.messageId;
            if (message.turnId)
                row.turnId = message.turnId;
            if (message.position)
                row.position = { top: Math.round(message.position.top), extent: Math.round(message.position.extent) };
            return row;
        });
    }
    mergeHistory(history, conversationId) {
        this.hostOrder = new Map(history.prompts.map(({ id }, order) => [id, order]));
        this.authoritative = history.authoritative === true;
        if (this.authoritative) {
            for (const [key, { message }] of this.accumulated) {
                if (!message.element?.isConnected && message.messageId && !this.hostOrder.has(message.messageId))
                    this.accumulated.delete(key);
            }
        }
        const newRows = [];
        for (const [order, { id, text, turnId }] of history.prompts.entries()) {
            const key = (0, validation_1.messageKey)(conversationId, { kind: 'message', id });
            const existing = this.accumulated.get(key);
            if (existing) {
                if (!existing.message.element?.isConnected)
                    existing.message.text = text;
                if (turnId)
                    existing.message.turnId = turnId;
            }
            else {
                newRows.push({ key, messageId: id, text, order, ...(turnId ? { turnId } : {}) });
            }
        }
        this.restore(newRows, conversationId);
    }
    ordered(rows) {
        const sorted = rows.sort((a, b) => a.order - b.order);
        if (!this.hostOrder.size)
            return sorted;
        // Keep host history in branch order, weaving observed-only prompts before
        // the next matching row when their local mount order offers a reference.
        let next = this.hostOrder.size;
        const ranks = new Map();
        for (let i = sorted.length - 1; i >= 0; i--) {
            const row = sorted[i];
            const rank = this.hostOrder.get(row.message.messageId ?? '');
            if (rank !== undefined)
                next = rank;
            ranks.set(row, rank ?? next - 0.5);
        }
        return sorted.sort((a, b) => ranks.get(a) - ranks.get(b));
    }
    restore(rows, conversationId) {
        for (const { key, messageId, turnId, text, order, position } of rows) {
            if (this.accumulated.has(key))
                continue;
            if (this.authoritative && messageId && !this.hostOrder.has(messageId))
                continue;
            const locator = messageId ? { kind: 'message', id: messageId }
                : turnId ? { kind: 'turn', id: turnId } : undefined;
            if (!locator)
                continue;
            this.accumulated.set(key, { order, message: { key, text, conversationId, locator, ordinal: 0,
                    element: undefined, messageId, turnId, ...(position ? { position } : {}) } });
        }
    }
    merge(mounted, scroller, virtualized = true) {
        const viewportTop = scroller?.ownerDocument.scrollingElement === scroller ? 0
            : (scroller?.getBoundingClientRect().top ?? 0) + (scroller?.clientTop ?? 0);
        const extent = Math.max(0, (scroller?.scrollHeight ?? 0) - (scroller?.clientHeight ?? 0));
        let order = -1;
        const current = new Map();
        const turnCounts = new Map();
        for (const entry of mounted) {
            const rect = entry.element.getClientRects().length ? entry.element.getBoundingClientRect()
                : (0, dom_adapter_1.selectionRange)(entry.element)?.getBoundingClientRect();
            const top = rect ? Math.max(0, (scroller?.scrollTop ?? 0) + rect.top - viewportTop) : order + 1;
            order = Math.max(top, order + 0.01);
            current.set(entry.key, { message: { ...entry, ...(scroller && rect ? { position: { top, extent } } : {}) }, order });
            if (entry.turnId)
                turnCounts.set(entry.turnId, (turnCounts.get(entry.turnId) ?? 0) + 1);
        }
        const turns = new Map(mounted.filter((entry) => entry.turnId && turnCounts.get(entry.turnId) === 1)
            .map((entry) => [entry.turnId, entry]));
        const strongTurns = new Set([...this.accumulated.values()].flatMap(({ message }) => message.messageId && message.turnId ? [message.turnId] : []));
        const overlaps = [...current.values()].flatMap((entry) => {
            const prior = this.accumulated.get(entry.message.key);
            return prior ? [{ old: prior.order, next: entry.order }] : [];
        }).sort((a, b) => a.old - b.old);
        // Explicit overlap aligns the older estimates with the currently rendered window.
        // Conflicting overlap order can be a branch change. Keep the unobserved hints as estimates.
        const aligned = overlaps.every((point, index) => !index || point.next >= (overlaps[index - 1]?.next ?? point.next));
        for (const [key, prior] of this.accumulated) {
            if (current.has(key))
                continue;
            const replacement = turns.get(prior.message.turnId);
            if (!virtualized || (replacement && replacement.key !== key && replacement.messageId)) {
                this.accumulated.delete(key);
                continue;
            }
            const estimate = aligned ? rebase(prior.order, overlaps) : prior.order;
            const position = prior.message.position;
            this.accumulated.set(key, {
                order: estimate,
                message: { ...prior.message, element: undefined,
                    ...(position && overlaps.length && aligned ? { position: { top: Math.max(0, estimate), extent } } : {}) },
            });
        }
        for (const [key, entry] of current) {
            if (entry.message.messageId || (entry.message.turnId && !strongTurns.has(entry.message.turnId))) {
                this.accumulated.set(key, entry);
            }
        }
        const rows = [...this.accumulated.values()].filter(({ message }) => message.element || !turns.has(message.turnId) || current.has(message.key));
        rows.push(...[...current.values()].filter(({ message }) => !this.accumulated.has(message.key)));
        return this.ordered(rows).map(({ message }, index) => ({ ...message, ordinal: index + 1 }));
    }
}
exports.MessageIndex = MessageIndex;
function rebase(order, overlaps) {
    const first = overlaps[0];
    if (!first)
        return order;
    const right = overlaps.findIndex((point) => point.old >= order);
    if (right === 0)
        return order + first.next - first.old;
    const left = overlaps[right === -1 ? overlaps.length - 1 : right - 1] ?? first;
    const next = overlaps[right];
    if (!next || next.old === left.old)
        return order + left.next - left.old;
    return left.next + (next.next - left.next) * (order - left.old) / (next.old - left.old);
}
function resolveSaved(saved, conversationId, messages) {
    if (saved.conversationId !== conversationId)
        return;
    return messages.find((message) => {
        if (saved.locator.kind === 'turn')
            return message.turnId === saved.locator.id &&
                messages.filter((entry) => entry.turnId === saved.locator.id).length === 1;
        return message.locator?.kind === saved.locator.kind && message.locator.id === saved.locator.id &&
            (saved.locator.kind !== 'text' || (0, validation_1.preview)(message.text) === saved.preview);
    });
}
