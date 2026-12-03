import { conversation, isIdentifier, messageKey, record, type Conversation } from './validation';

export const CACHE_VERSION = 1;
export const CACHE_TTL = 24 * 60 * 60 * 1000;
export const CACHE_RECORD_BYTES = 2 * 1024 * 1024;
export const CACHE_TOTAL_BYTES = 6 * 1024 * 1024;
export const CACHE_RECORDS = 128;
export const CACHE_ROWS = 8000;
export const CACHE_TEXT_LIMIT = 128 * 1024;

export interface CachedPrompt {
  key: string;
  messageId?: string;
  turnId?: string;
  text: string;
  order: number;
  position?: { top: number; extent: number };
}

export interface CacheSnapshot {
  rows: CachedPrompt[];
  coverage: 'partial' | 'traversed';
  virtualized: boolean;
}

export interface CacheInfo {
  count: number;
  coverage: CacheSnapshot['coverage'];
  updatedAt: number;
}

export type CacheRequest =
  | { action: 'cache-read'; url: string }
  | { action: 'cache-clear'; url: string }
  | { action: 'cache-write'; url: string; lease: string; sequence: number; snapshot: CacheSnapshot };

export type CacheFailure = { status: 'limit' | 'quota' | 'stale' };

export function cacheBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function coordinate(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= 1e9;
}

export function validTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function parseCacheSnapshot(value: unknown, chat: Conversation): CacheSnapshot | undefined {
  if (!record(value) || (value.coverage !== 'partial' && value.coverage !== 'traversed') ||
      typeof value.virtualized !== 'boolean' || !Array.isArray(value.rows) || value.rows.length > CACHE_ROWS) return;
  const rows: CachedPrompt[] = [];
  const keys = new Set<string>();
  let textLength = 0;
  let previousOrder = -Infinity;
  for (const raw of value.rows) {
    if (!record(raw) || typeof raw.text !== 'string' || raw.text.length > CACHE_TEXT_LIMIT ||
        !coordinate(raw.order, -1e9) || raw.order < previousOrder) return;
    textLength += raw.text.length;
    if (textLength > CACHE_RECORD_BYTES) return;
    const messageId = isIdentifier(raw.messageId) ? raw.messageId : undefined;
    const turnId = isIdentifier(raw.turnId) ? raw.turnId : undefined;
    if ((raw.messageId !== undefined && !messageId) || (raw.turnId !== undefined && !turnId)) return;
    const id = messageId ?? turnId;
    if (!id) return;
    const key = messageKey(chat.id, { kind: messageId ? 'message' : 'turn', id });
    if (key !== raw.key || keys.has(key)) return;
    const row: CachedPrompt = { key, text: raw.text, order: raw.order };
    if (messageId) row.messageId = messageId;
    if (turnId) row.turnId = turnId;
    if (raw.position !== undefined) {
      if (!record(raw.position) || !coordinate(raw.position.top, 0) || !coordinate(raw.position.extent, 0)) return;
      row.position = { top: raw.position.top, extent: raw.position.extent };
    }
    keys.add(key);
    previousOrder = row.order;
    rows.push(row);
  }
  const snapshot: CacheSnapshot = { coverage: value.coverage, virtualized: value.virtualized, rows };
  if (cacheBytes(snapshot) <= CACHE_RECORD_BYTES) return snapshot;
}

export function parseCacheRequest(value: Record<string, unknown>): CacheRequest | undefined {
  const chat = conversation(value.url);
  if (!chat || chat.url !== value.url) return;
  if (value.action === 'cache-read' || value.action === 'cache-clear') return { action: value.action, url: chat.url };
  if (!isIdentifier(value.lease)) return;
  if (value.action !== 'cache-write' || !validTime(value.sequence)) return;
  const snapshot = parseCacheSnapshot(value.snapshot, chat);
  if (snapshot) return { action: value.action, url: chat.url, lease: value.lease, sequence: value.sequence, snapshot };
}
