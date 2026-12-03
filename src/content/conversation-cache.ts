import { CACHE_ROWS, CACHE_TTL, parseCacheSnapshot, validTime, type CacheInfo, type CacheSnapshot } from '../security/session-cache';
import { isIdentifier, record, type Conversation } from '../security/validation';
import { request } from './client';

const DISCONNECTED = 'Session cache unavailable. Reopen Navigator to retry.';

export async function clearConversationCache(chat: Conversation): Promise<boolean> {
  try {
    const value = await request({ action: 'cache-clear', url: chat.url });
    return record(value) && value.status === 'ok';
  } catch {
    return false;
  }
}

export class ConversationCache {
  private sequence = 0;
  private opening: Promise<string | undefined> | undefined;
  private disabled = false;
  private info: CacheInfo | undefined;
  private restored = false;

  constructor(
    private readonly chat: Conversation,
    private readonly current: () => boolean,
    private readonly restore: (snapshot: CacheSnapshot) => void,
    private readonly status: (text: string) => void,
  ) {}

  load(): void {
    void this.open();
  }

  stop(): void {
    this.disabled = true;
  }

  private open(): Promise<string | undefined> {
    return this.opening ??= this.read();
  }

  private async read(): Promise<string | undefined> {
    try {
      if (!this.current()) return;
      const value = await request({ action: 'cache-read', url: this.chat.url });
      if (this.disabled || !this.current()) return;
      if (!record(value)) throw new Error('Invalid cache response');
      if (record(value.data) && validTime(value.data.updatedAt) &&
          value.data.expiresAt === value.data.updatedAt + CACHE_TTL && value.data.expiresAt > Date.now()) {
        const snapshot = parseCacheSnapshot(value.data.snapshot, this.chat);
        if (snapshot) {
          this.info = { count: snapshot.rows.length, coverage: snapshot.coverage, updatedAt: value.data.updatedAt };
          this.restored = true;
          this.restore(snapshot);
        }
      }
      if (value.status !== 'ok' || !isIdentifier(value.lease)) {
        this.report(this.failure(value));
        return;
      }
      this.report();
      return value.lease;
    } catch {
      this.report(DISCONNECTED);
    }
  }

  async write(snapshot: CacheSnapshot): Promise<void> {
    if (this.disabled || !this.current()) return;
    const sequence = ++this.sequence;
    try {
      const lease = await this.open();
      if (!lease || this.disabled || !this.current() || sequence !== this.sequence) return;
      const data = parseCacheSnapshot(snapshot, this.chat);
      if (!data) {
        this.report(this.failure({ status: 'limit' }));
        return;
      }
      if (!data.rows.length) return;
      const value = await request({ action: 'cache-write', url: this.chat.url, lease, sequence, snapshot: data });
      if (sequence !== this.sequence) return;
      if (!record(value) || value.status !== 'ok' || !record(value.info)) {
        this.report(this.failure(value));
        return;
      }
      const { count, coverage, updatedAt } = value.info;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > CACHE_ROWS ||
          (coverage !== 'partial' && coverage !== 'traversed') || !validTime(updatedAt)) throw new Error('Invalid cache status');
      this.info = { count, coverage, updatedAt };
      this.report();
    } catch {
      if (sequence === this.sequence) this.report(DISCONNECTED);
    }
  }

  private failure(value: unknown): string {
    if (record(value) && (value.status === 'quota' || value.status === 'limit')) {
      return 'Session cache limit reached. The latest index is available while Navigator stays open.';
    }
    return DISCONNECTED;
  }

  private report(error = ''): void {
    if (this.disabled || !this.current()) return;
    const info = this.info;
    const summary = info ? (this.restored ? 'Restored session cache' : 'Session cache') +
      ': ' + info.count + ' prompts · ' + (info.coverage === 'partial' ? 'partial coverage' : 'traversal reached the end') +
      ' · updated ' + new Date(info.updatedAt).toLocaleString() : '';
    this.status([summary, error].filter(Boolean).join(' · '));
  }
}
