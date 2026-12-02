import {
  collectionName, conversation, isIdentifier, isMessageKey, messageKey, parseLocator, PREVIEW_LIMIT,
  record, validWidth, type Locator,
} from '../security/validation';

export const STORAGE_KEY = 'navigator.v1';
export const MAX_SAVED = 1500;
export const MAX_COLLECTIONS = 100;

export interface SaveInput {
  url: string;
  locator: Locator;
  preview: string;
}

export interface SavedMessage extends SaveInput {
  key: string;
  conversationId: string;
  createdAt: number;
  favorite: boolean;
}

export interface Collection {
  id: string;
  name: string;
  keys: string[];
}

export interface Preferences {
  width: number;
  collapsed: boolean;
}

export interface State {
  version: 1;
  saved: SavedMessage[];
  collections: Collection[];
  preferences: Preferences;
}

export type Mutation =
  | { action: 'favorite'; key: string; value: boolean; entry?: SaveInput }
  | { action: 'membership'; key: string; id: string; value: boolean; entry?: SaveInput }
  | { action: 'create'; name: string }
  | { action: 'rename'; id: string; name: string }
  | { action: 'delete'; id: string }
  | { action: 'preferences'; width?: number; collapsed?: boolean }
  | { action: 'reset' };

export function emptyState(): State {
  return { version: 1, saved: [], collections: [], preferences: { width: 360, collapsed: false } };
}

export function parseEntry(value: unknown): SaveInput | undefined {
  if (!record(value)) return;
  const route = conversation(value.url);
  const locator = parseLocator(value.locator);
  if (!route || route.url !== value.url || !locator || typeof value.preview !== 'string' ||
      value.preview.length > PREVIEW_LIMIT) return;
  return { url: route.url, locator, preview: value.preview };
}

export function parseState(value: unknown): State {
  const state = emptyState();
  if (!record(value) || value.version !== 1) return state;
  const keys = new Set<string>();
  for (const item of Array.isArray(value.saved) ? value.saved.slice(0, MAX_SAVED) : []) {
    if (!record(item)) continue;
    const entry = parseEntry(item);
    const route = entry && conversation(entry.url);
    if (!entry || !route || item.conversationId !== route.id || typeof item.favorite !== 'boolean' ||
        typeof item.createdAt !== 'number' || !Number.isSafeInteger(item.createdAt) || item.createdAt < 0) continue;
    const key = messageKey(route.id, entry.locator);
    if (item.key !== key || keys.has(key)) continue;
    keys.add(key);
    state.saved.push({ ...entry, key, conversationId: route.id, createdAt: item.createdAt, favorite: item.favorite });
  }

  const collectionIds = new Set<string>();
  for (const item of Array.isArray(value.collections) ? value.collections.slice(0, MAX_COLLECTIONS) : []) {
    if (!record(item) || !isIdentifier(item.id) || collectionIds.has(item.id) || !Array.isArray(item.keys)) continue;
    const name = collectionName(item.name);
    if (!name) continue;
    collectionIds.add(item.id);
    state.collections.push({
      id: item.id,
      name,
      keys: [...new Set(item.keys.slice(0, MAX_SAVED).filter(
        (key): key is string => isMessageKey(key) && keys.has(key),
      ))],
    });
  }
  if (record(value.preferences)) {
    if (validWidth(value.preferences.width)) state.preferences.width = value.preferences.width;
    if (typeof value.preferences.collapsed === 'boolean') state.preferences.collapsed = value.preferences.collapsed;
  }
  discardOrphans(state);
  return state;
}

function discardOrphans(state: State): void {
  const collected = new Set(state.collections.flatMap((collection) => collection.keys));
  state.saved = state.saved.filter((entry) => entry.favorite || collected.has(entry.key));
}

export function parseMutation(value: Record<string, unknown>): Mutation | undefined {
  if (value.action === 'reset') return { action: value.action };
  if (value.action === 'preferences') {
    const width = value.width;
    const collapsed = value.collapsed;
    if (width !== undefined && !validWidth(width) || collapsed !== undefined && typeof collapsed !== 'boolean') return;
    if (width === undefined && collapsed === undefined) return;
    return { action: value.action, ...(width !== undefined && { width }), ...(collapsed !== undefined && { collapsed }) };
  }
  if (value.action === 'create' || value.action === 'rename') {
    const name = collectionName(value.name);
    if (!name) return;
    if (value.action === 'create') return { action: value.action, name };
    if (isIdentifier(value.id)) return { action: value.action, name, id: value.id };
  }
  if (value.action === 'delete' && isIdentifier(value.id)) return { action: value.action, id: value.id };
  if ((value.action === 'favorite' || value.action === 'membership') &&
      isMessageKey(value.key) && typeof value.value === 'boolean') {
    const entry = parseEntry(value.entry);
    if (value.entry !== undefined && !entry) return;
    if (value.action === 'favorite') return { action: value.action, key: value.key, value: value.value, ...(entry && { entry }) };
    if (isIdentifier(value.id)) return { action: value.action, key: value.key, value: value.value, id: value.id, ...(entry && { entry }) };
  }
}

export function applyMutation(state: State, mutation: Mutation, activeUrl: string): State {
  switch (mutation.action) {
    case 'reset':
      return emptyState();
    case 'preferences':
      if (mutation.width !== undefined) state.preferences.width = mutation.width;
      if (mutation.collapsed !== undefined) state.preferences.collapsed = mutation.collapsed;
      break;
    case 'create':
      if (state.collections.length >= MAX_COLLECTIONS) throw new Error('Collection limit reached');
      state.collections.push({ id: crypto.randomUUID(), name: mutation.name, keys: [] });
      break;
    case 'rename': {
      const collection = state.collections.find((item) => item.id === mutation.id);
      if (!collection) throw new Error('Collection no longer exists');
      collection.name = mutation.name;
      break;
    }
    case 'delete':
      state.collections = state.collections.filter((item) => item.id !== mutation.id);
      break;
    case 'favorite':
    case 'membership': {
      const collection = mutation.action === 'membership'
        ? state.collections.find((item) => item.id === mutation.id) : undefined;
      if (mutation.action === 'membership' && !collection) throw new Error('Collection no longer exists');
      let saved = state.saved.find((item) => item.key === mutation.key);
      if (!saved && !mutation.value) break;
      if (!saved) {
        const input = mutation.entry;
        const route = input && conversation(input.url);
        if (!input || !route || route.url !== activeUrl || messageKey(route.id, input.locator) !== mutation.key) {
          throw new Error('Message does not belong to this conversation');
        }
        if (state.saved.length >= MAX_SAVED) throw new Error('Saved message limit reached');
        saved = { ...input, conversationId: route.id, key: mutation.key, favorite: false, createdAt: Date.now() };
        state.saved.push(saved);
      }
      if (collection) {
        if (mutation.value && !collection.keys.includes(saved.key)) collection.keys.push(saved.key);
        if (!mutation.value) collection.keys = collection.keys.filter((key) => key !== saved.key);
      } else {
        saved.favorite = mutation.value;
      }
      break;
    }
  }
  discardOrphans(state);
  return state;
}

