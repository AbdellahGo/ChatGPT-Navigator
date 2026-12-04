"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationCache = void 0;
exports.clearConversationCache = clearConversationCache;
const session_cache_1 = require("../security/session-cache");
const validation_1 = require("../security/validation");
const client_1 = require("./client");
const DISCONNECTED = 'Session cache unavailable. Reopen Navigator to retry.';
async function clearConversationCache(chat) {
    try {
        const value = await (0, client_1.request)({ action: 'cache-clear', url: chat.url });
        return (0, validation_1.record)(value) && value.status === 'ok';
    }
    catch {
        return false;
    }
}
class ConversationCache {
    chat;
    current;
    restore;
    status;
    sequence = 0;
    opening;
    disabled = false;
    info;
    restored = false;
    constructor(chat, current, restore, status) {
        this.chat = chat;
        this.current = current;
        this.restore = restore;
        this.status = status;
    }
    load() {
        void this.open();
    }
    stop() {
        this.disabled = true;
    }
    open() {
        return this.opening ??= this.read();
    }
    async read() {
        try {
            if (!this.current())
                return;
            const value = await (0, client_1.request)({ action: 'cache-read', url: this.chat.url });
            if (this.disabled || !this.current())
                return;
            if (!(0, validation_1.record)(value))
                throw new Error('Invalid cache response');
            if ((0, validation_1.record)(value.data) && (0, session_cache_1.validTime)(value.data.updatedAt) &&
                value.data.expiresAt === value.data.updatedAt + session_cache_1.CACHE_TTL && value.data.expiresAt > Date.now()) {
                const snapshot = (0, session_cache_1.parseCacheSnapshot)(value.data.snapshot, this.chat);
                if (snapshot) {
                    this.info = { count: snapshot.rows.length, coverage: snapshot.coverage, updatedAt: value.data.updatedAt };
                    this.restored = true;
                    this.restore(snapshot);
                }
            }
            if (value.status !== 'ok' || !(0, validation_1.isIdentifier)(value.lease)) {
                this.report(this.failure(value));
                return;
            }
            this.report();
            return value.lease;
        }
        catch {
            this.report(DISCONNECTED);
        }
    }
    async write(snapshot) {
        if (this.disabled || !this.current())
            return;
        const sequence = ++this.sequence;
        try {
            const lease = await this.open();
            if (!lease || this.disabled || !this.current() || sequence !== this.sequence)
                return;
            const data = (0, session_cache_1.parseCacheSnapshot)(snapshot, this.chat);
            if (!data) {
                this.report(this.failure({ status: 'limit' }));
                return;
            }
            if (!data.rows.length)
                return;
            const value = await (0, client_1.request)({ action: 'cache-write', url: this.chat.url, lease, sequence, snapshot: data });
            if (sequence !== this.sequence)
                return;
            if (!(0, validation_1.record)(value) || value.status !== 'ok' || !(0, validation_1.record)(value.info)) {
                this.report(this.failure(value));
                return;
            }
            const { count, coverage, updatedAt } = value.info;
            if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > session_cache_1.CACHE_ROWS ||
                (coverage !== 'partial' && coverage !== 'traversed') || !(0, session_cache_1.validTime)(updatedAt))
                throw new Error('Invalid cache status');
            this.info = { count, coverage, updatedAt };
            this.report();
        }
        catch {
            if (sequence === this.sequence)
                this.report(DISCONNECTED);
        }
    }
    failure(value) {
        if ((0, validation_1.record)(value) && (value.status === 'quota' || value.status === 'limit')) {
            return 'Session cache limit reached. The latest index is available while Navigator stays open.';
        }
        return DISCONNECTED;
    }
    report(error = '') {
        if (this.disabled || !this.current())
            return;
        const info = this.info;
        const summary = info ? (this.restored ? 'Restored session cache' : 'Session cache') +
            ': ' + info.count + ' prompts · ' + (info.coverage === 'partial' ? 'partial coverage' : 'traversal reached the end') +
            ' · updated ' + new Date(info.updatedAt).toLocaleString() : '';
        this.status([summary, error].filter(Boolean).join(' · '));
    }
}
exports.ConversationCache = ConversationCache;
