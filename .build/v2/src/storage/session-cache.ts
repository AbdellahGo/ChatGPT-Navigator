import {
  CACHE_RECORD_BYTES, CACHE_RECORDS, CACHE_TOTAL_BYTES, CACHE_TTL, CACHE_VERSION,
  cacheBytes, parseCacheSnapshot, validTime, type CacheFailure, type CacheRequest, type CacheSnapshot,
} from '../security/session-cache';
import { conversation, isIdentifier, record } from '../security/validation';

const PREFIX = 'conversation-cache:';
const storageKey = (tabId: number, id: string) => PREFIX + tabId + ':' + id;

interface Data {
  snapshot: CacheSnapshot;
  updatedAt: number;
  expiresAt: number;
}

interface Entry {
  version: typeof CACHE_VERSION;
  tabId: number;
  conversationId: string;
  url: string;
  lease: string;
  openedAt: number;
  sequence: number;
  data?: Data;
}

function parseEntry(key: string, value: unknown, now: number): Entry | undefined {
  if (!record(value) || value.version !== CACHE_VERSION || typeof value.tabId !== 'number' ||
      !Number.isSafeInteger(value.tabId) || value.tabId < 0 ||
      !isIdentifier(value.lease) || !validTime(value.openedAt) || value.openedAt > now ||
      !(value.sequence === 0 || validTime(value.sequence))) return;
  const chat = conversation(value.url);
  if (!chat || chat.url !== value.url || chat.id !== value.conversationId || key !== storageKey(value.tabId, chat.id)) return;
  const entry: Entry = { version: CACHE_VERSION, tabId: value.tabId, conversationId: chat.id, url: chat.url,
    lease: value.lease, openedAt: value.openedAt, sequence: value.sequence };
  if (value.data !== undefined) {
    if (!record(value.data) || !validTime(value.data.updatedAt) || value.data.updatedAt > now ||
        value.data.expiresAt !== value.data.updatedAt + CACHE_TTL) return;
    if (value.data.expiresAt > now) {
      const snapshot = parseCacheSnapshot(value.data.snapshot, chat);
      if (!snapshot) return;
      entry.data = { snapshot, updatedAt: value.data.updatedAt, expiresAt: value.data.expiresAt };
    }
  }
  if (!entry.data && entry.openedAt + CACHE_TTL <= now) return;
  return entry;
}

// An incomplete scan may add discoveries, but cannot infer that an unseen turn was deleted.
function keepUnseen(previous: CacheSnapshot, next: CacheSnapshot): CacheSnapshot {
  const keys = new Set(next.rows.map(({ key }) => key));
  const identifiedTurns = new Map<string, boolean>();
  for (const { turnId, messageId } of next.rows) {
    if (turnId) identifiedTurns.set(turnId, !!messageId && !identifiedTurns.has(turnId));
  }
  const rows = [...next.rows, ...previous.rows.filter(({ key, turnId }) =>
    !keys.has(key) && (!turnId || !identifiedTurns.get(turnId)))];
  rows.sort((a, b) => a.order - b.order);
  const same = rows.length === previous.rows.length && rows.every((row, i) => {
    const prior = previous.rows[i];
    return prior?.key === row.key && prior.text === row.text && prior.turnId === row.turnId;
  });
  return { coverage: same ? previous.coverage : 'partial', virtualized: true, rows };
}

export class SessionCache {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly area: ExtensionStorage, private readonly clock = Date.now) {}

  serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  // The worker serializes this with grant checks, reset, and tab removal.
  async access(tabId: number, request: CacheRequest): Promise<unknown> {
    const chat = conversation(request.url);
    if (!chat) return { status: 'stale' } satisfies CacheFailure;
    const now = this.clock();
    const key = storageKey(tabId, chat.id);
    if (request.action === 'cache-clear') {
      await this.area.remove(key);
      return { status: 'ok' };
    }
    const entries = await this.prune(now);
    const previous = entries.get(key);
    if (request.action === 'cache-read') {
      const entry: Entry = { version: CACHE_VERSION, tabId, conversationId: chat.id, url: chat.url,
        lease: crypto.randomUUID(), openedAt: now, sequence: 0 };
      if (previous?.url === chat.url && previous.data) entry.data = previous.data;
      const failure = await this.commit(entries, key, entry);
      return failure ? { ...failure, data: entry.data } : { status: 'ok', lease: entry.lease, data: entry.data };
    }
    if (previous?.url !== chat.url || previous.lease !== request.lease) return { status: 'stale' } satisfies CacheFailure;
    if (request.sequence <= previous.sequence) return { status: 'stale' } satisfies CacheFailure;
    const raw = previous.data && request.snapshot.virtualized && request.snapshot.coverage === 'partial'
      ? keepUnseen(previous.data.snapshot, request.snapshot) : request.snapshot;
    const snapshot = parseCacheSnapshot(raw, chat);
    if (!snapshot) return { status: 'limit' } satisfies CacheFailure;
    const old = previous.data;
    const same = old && JSON.stringify(old.snapshot) === JSON.stringify(snapshot);
    const data = same ? old : { snapshot, updatedAt: now, expiresAt: now + CACHE_TTL };
    const failure = await this.commit(entries, key, { ...previous, sequence: request.sequence, data });
    return failure ?? { status: 'ok', info: { count: data.snapshot.rows.length, coverage: data.snapshot.coverage,
      updatedAt: data.updatedAt } };
  }

  async remove(tabId?: number): Promise<void> {
    const prefix = tabId === undefined ? PREFIX : PREFIX + tabId + ':';
    const keys = Object.keys(await this.area.get(null)).filter((key) => key.startsWith(prefix));
    if (keys.length) await this.area.remove(keys);
    if (tabId !== undefined) await this.prune(this.clock());
  }

  private async prune(now: number): Promise<Map<string, Entry>> {
    const entries = new Map<string, Entry>();
    const remove: string[] = [];
    const strip: Record<string, Entry> = {};
    for (const [key, value] of Object.entries(await this.area.get(null))) {
      if (!key.startsWith(PREFIX)) continue;
      const entry = parseEntry(key, value, now);
      if (!entry) {
        remove.push(key);
      } else {
        entries.set(key, entry);
        if (record(value) && value.data !== undefined && !entry.data) strip[key] = entry;
      }
    }
    if (remove.length) await this.area.remove(remove);
    if (Object.keys(strip).length) await this.area.set(strip);
    return entries;
  }

  private async commit(entries: Map<string, Entry>, key: string, entry: Entry): Promise<CacheFailure | undefined> {
    const bytes = key.length + cacheBytes(entry);
    entries.delete(key);
    let total = bytes;
    for (const [otherKey, other] of entries) total += otherKey.length + cacheBytes(other);
    if (bytes > CACHE_RECORD_BYTES || total > CACHE_TOTAL_BYTES || entries.size >= CACHE_RECORDS) return { status: 'limit' };
    try {
      await this.area.set({ [key]: entry });
    } catch {
      return { status: 'quota' };
    }
  }
}
