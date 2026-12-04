"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_COLLECTIONS = exports.MAX_SAVED = exports.STORAGE_KEY = void 0;
exports.emptyState = emptyState;
exports.parseEntry = parseEntry;
exports.parseState = parseState;
exports.parseMutation = parseMutation;
exports.applyMutation = applyMutation;
const validation_1 = require("../security/validation");
const anchors_1 = require("../security/anchors");
exports.STORAGE_KEY = 'navigator.v1';
exports.MAX_SAVED = 1500;
const MAX_ANCHORS = 1500;
exports.MAX_COLLECTIONS = 100;
function emptyState() {
    return { version: 2, saved: [], anchors: [], collections: [], preferences: { width: 400, collapsed: false } };
}
function parseEntry(value) {
    if (!(0, validation_1.record)(value))
        return;
    const route = (0, validation_1.conversation)(value.url);
    const locator = (0, validation_1.parseLocator)(value.locator);
    if (!route || route.url !== value.url || !locator || typeof value.preview !== 'string' ||
        value.preview.length > validation_1.PREVIEW_LIMIT)
        return;
    return { url: route.url, locator, preview: value.preview };
}
function parseState(value) {
    const state = emptyState();
    if (!(0, validation_1.record)(value) || (value.version !== 1 && value.version !== 2))
        return state;
    const keys = new Set();
    for (const item of Array.isArray(value.saved) ? value.saved.slice(0, exports.MAX_SAVED) : []) {
        if (!(0, validation_1.record)(item))
            continue;
        const entry = parseEntry(item);
        const route = entry && (0, validation_1.conversation)(entry.url);
        if (!entry || !route || item.conversationId !== route.id || typeof item.favorite !== 'boolean' ||
            typeof item.createdAt !== 'number' || !Number.isSafeInteger(item.createdAt) || item.createdAt < 0)
            continue;
        const key = (0, validation_1.messageKey)(route.id, entry.locator);
        if (item.key !== key || keys.has(key))
            continue;
        keys.add(key);
        state.saved.push({ ...entry, key, conversationId: route.id, createdAt: item.createdAt, favorite: item.favorite });
    }
    if (value.version === 2 && Array.isArray(value.anchors)) {
        for (const item of value.anchors.slice(0, MAX_ANCHORS)) {
            const anchor = (0, anchors_1.parseSavedAnchor)(item);
            if (!anchor || keys.has(anchor.key))
                continue;
            keys.add(anchor.key);
            state.anchors.push(anchor);
        }
    }
    const collectionIds = new Set();
    for (const item of Array.isArray(value.collections) ? value.collections.slice(0, exports.MAX_COLLECTIONS) : []) {
        if (!(0, validation_1.record)(item) || !(0, validation_1.isIdentifier)(item.id) || collectionIds.has(item.id) || !Array.isArray(item.keys))
            continue;
        const name = (0, validation_1.collectionName)(item.name);
        if (!name)
            continue;
        collectionIds.add(item.id);
        state.collections.push({
            id: item.id,
            name,
            keys: [...new Set(item.keys.slice(0, exports.MAX_SAVED + (value.version === 2 ? MAX_ANCHORS : 0)).filter((key) => (0, anchors_1.isSavedKey)(key) && keys.has(key)))],
        });
    }
    if ((0, validation_1.record)(value.preferences)) {
        if ((0, validation_1.validWidth)(value.preferences.width))
            state.preferences.width = value.preferences.width;
        if (typeof value.preferences.collapsed === 'boolean')
            state.preferences.collapsed = value.preferences.collapsed;
    }
    discardOrphans(state);
    return state;
}
function discardOrphans(state) {
    const collected = new Set(state.collections.flatMap((collection) => collection.keys));
    state.saved = state.saved.filter((entry) => entry.favorite || collected.has(entry.key));
}
function parseMutation(value) {
    if (value.action === 'reset')
        return { action: value.action };
    if (value.action === 'create-anchor') {
        const anchor = (0, anchors_1.parseAnchorInput)(value.anchor);
        const ids = value.collectionIds;
        if (!anchor || !Array.isArray(ids) || ids.length > exports.MAX_COLLECTIONS || !ids.every(validation_1.isIdentifier))
            return;
        return { action: value.action, anchor, collectionIds: [...new Set(ids)] };
    }
    if (value.action === 'edit-anchor' && (0, anchors_1.isAnchorKey)(value.key)) {
        const details = (0, anchors_1.anchorDetails)(value);
        if (details)
            return { action: value.action, key: value.key, ...details };
    }
    if (value.action === 'delete-anchor' && (0, anchors_1.isAnchorKey)(value.key))
        return { action: value.action, key: value.key };
    if (value.action === 'preferences') {
        const width = value.width;
        const collapsed = value.collapsed;
        if (width !== undefined && !(0, validation_1.validWidth)(width) || collapsed !== undefined && typeof collapsed !== 'boolean')
            return;
        if (width === undefined && collapsed === undefined)
            return;
        return { action: value.action, ...(width !== undefined && { width }), ...(collapsed !== undefined && { collapsed }) };
    }
    if (value.action === 'create' || value.action === 'rename') {
        const name = (0, validation_1.collectionName)(value.name);
        if (!name)
            return;
        if (value.action === 'create')
            return { action: value.action, name };
        if ((0, validation_1.isIdentifier)(value.id))
            return { action: value.action, name, id: value.id };
    }
    if (value.action === 'delete' && (0, validation_1.isIdentifier)(value.id))
        return { action: value.action, id: value.id };
    if (value.action === 'membership' && (0, anchors_1.isAnchorKey)(value.key) && (0, validation_1.isIdentifier)(value.id) &&
        typeof value.value === 'boolean' && value.entry === undefined) {
        return { action: value.action, key: value.key, id: value.id, value: value.value };
    }
    if ((value.action === 'favorite' || value.action === 'membership') &&
        (0, validation_1.isMessageKey)(value.key) && typeof value.value === 'boolean') {
        const entry = parseEntry(value.entry);
        if (value.entry !== undefined && !entry)
            return;
        if (value.action === 'favorite')
            return { action: value.action, key: value.key, value: value.value, ...(entry && { entry }) };
        if ((0, validation_1.isIdentifier)(value.id))
            return { action: value.action, key: value.key, value: value.value, id: value.id, ...(entry && { entry }) };
    }
}
function applyMutation(state, mutation, activeUrl) {
    switch (mutation.action) {
        case 'reset':
            return emptyState();
        case 'preferences':
            if (mutation.width !== undefined)
                state.preferences.width = mutation.width;
            if (mutation.collapsed !== undefined)
                state.preferences.collapsed = mutation.collapsed;
            break;
        case 'create':
            if (state.collections.length >= exports.MAX_COLLECTIONS)
                throw new Error('Collection limit reached');
            state.collections.push({ id: crypto.randomUUID(), name: mutation.name, keys: [] });
            break;
        case 'rename': {
            const collection = state.collections.find((item) => item.id === mutation.id);
            if (!collection)
                throw new Error('Collection no longer exists');
            collection.name = mutation.name;
            break;
        }
        case 'delete':
            state.collections = state.collections.filter((item) => item.id !== mutation.id);
            break;
        case 'create-anchor': {
            const route = (0, validation_1.conversation)(mutation.anchor.url);
            if (!route || route.url !== activeUrl)
                throw new Error('Anchor does not belong to this conversation');
            if (state.anchors.length >= MAX_ANCHORS)
                throw new Error('Anchor limit reached');
            const collections = state.collections.filter((item) => mutation.collectionIds.includes(item.id));
            if (collections.length !== mutation.collectionIds.length)
                throw new Error('Collection no longer exists');
            const key = 'anchor:' + crypto.randomUUID();
            state.anchors.push({ ...mutation.anchor, key, conversationId: route.id, createdAt: Date.now() });
            for (const collection of collections)
                collection.keys.push(key);
            break;
        }
        case 'edit-anchor': {
            const anchor = state.anchors.find((item) => item.key === mutation.key);
            if (!anchor)
                throw new Error('Anchor no longer exists');
            anchor.name = mutation.name;
            anchor.description = mutation.description;
            break;
        }
        case 'delete-anchor':
            state.anchors = state.anchors.filter((item) => item.key !== mutation.key);
            for (const collection of state.collections)
                collection.keys = collection.keys.filter((key) => key !== mutation.key);
            break;
        case 'favorite':
        case 'membership': {
            const collection = mutation.action === 'membership'
                ? state.collections.find((item) => item.id === mutation.id) : undefined;
            if (mutation.action === 'membership' && !collection)
                throw new Error('Collection no longer exists');
            if (collection && (0, anchors_1.isAnchorKey)(mutation.key)) {
                if (!state.anchors.some((anchor) => anchor.key === mutation.key))
                    throw new Error('Anchor no longer exists');
                setMembership(collection, mutation.key, mutation.value);
                break;
            }
            let saved = state.saved.find((item) => item.key === mutation.key);
            if (!saved && !mutation.value)
                break;
            if (!saved) {
                const input = mutation.entry;
                const route = input && (0, validation_1.conversation)(input.url);
                if (!input || !route || route.url !== activeUrl || (0, validation_1.messageKey)(route.id, input.locator) !== mutation.key) {
                    throw new Error('Message does not belong to this conversation');
                }
                if (state.saved.length >= exports.MAX_SAVED)
                    throw new Error('Saved message limit reached');
                saved = { ...input, conversationId: route.id, key: mutation.key, favorite: false, createdAt: Date.now() };
                state.saved.push(saved);
            }
            if (collection) {
                setMembership(collection, saved.key, mutation.value);
            }
            else {
                saved.favorite = mutation.value;
            }
            break;
        }
    }
    discardOrphans(state);
    return state;
}
function setMembership(collection, key, value) {
    if (value && !collection.keys.includes(key))
        collection.keys.push(key);
    if (!value)
        collection.keys = collection.keys.filter((member) => member !== key);
}
