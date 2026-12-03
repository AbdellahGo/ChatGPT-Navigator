import { isChatPage, record } from './validation';
import { isSavedKey } from './anchors';
import { parseMutation, type Mutation } from '../storage/model';
import { parseCacheRequest, type CacheRequest } from './session-cache';

export const CHANNEL = 'chatgpt-navigator.v1';
export type Request = { action: 'read' } | { action: 'pending' } | { action: 'open'; key: string } | Mutation | CacheRequest;

export function parseRequest(value: unknown): Request | undefined {
  if (!record(value) || value.channel !== CHANNEL) return;
  if (value.action === 'read' || value.action === 'pending') return { action: value.action };
  if (value.action === 'open' && isSavedKey(value.key)) return { action: value.action, key: value.key };
  if (typeof value.action === 'string' && value.action.startsWith('cache-')) return parseCacheRequest(value);
  return parseMutation(value);
}

export function isEligibleSender(sender: ExtensionSender, extensionId: string): sender is ExtensionSender & {
  tab: ExtensionTab & { id: number }; documentId: string; url: string;
} {
  return sender.id === extensionId && Number.isInteger(sender.tab?.id) && sender.frameId === 0 &&
    typeof sender.documentId === 'string' && typeof sender.url === 'string' && isChatPage(sender.url) &&
    sender.origin === 'https://chatgpt.com' &&
    (sender.documentLifecycle === undefined || sender.documentLifecycle === 'active');
}

