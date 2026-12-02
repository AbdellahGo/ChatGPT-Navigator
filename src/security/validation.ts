export const ORIGIN = 'https://chatgpt.com';
export const PREVIEW_LIMIT = 180;
export const COLLECTION_NAME_LIMIT = 60;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface Conversation {
  id: string;
  url: string;
}

export type Locator =
  | { kind: 'message' | 'turn'; id: string }
  | { kind: 'text'; id: string };

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.origin === ORIGIN && !url.username && !url.password) return url;
  } catch {
    return;
  }
}

export function isChatPage(value: unknown): boolean {
  const url = safeUrl(value);
  return !!url && (/^\/(?:c\/[A-Za-z0-9_-]+\/?)?$/u.test(url.pathname) ||
    /^\/g\/g-[A-Za-z0-9_-]+(?:\/c\/[A-Za-z0-9_-]+)?\/?$/u.test(url.pathname));
}

export function conversation(value: unknown): Conversation | undefined {
  const url = safeUrl(value);
  const match = url && /^(\/(?:g\/g-[A-Za-z0-9_-]+\/)?c\/([A-Za-z0-9_-]{1,128}))\/?$/u.exec(url.pathname);
  if (match?.[1] && match[2]) return { id: match[2], url: ORIGIN + match[1] };
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}

export function parseLocator(value: unknown): Locator | undefined {
  if (!record(value) || !isIdentifier(value.id)) return;
  if (value.kind === 'message' || value.kind === 'turn') return { kind: value.kind, id: value.id };
  if (value.kind === 'text' && /^[0-9a-f]{16}-[0-9]+$/u.test(value.id)) return { kind: 'text', id: value.id };
}

export function messageKey(conversationId: string, locator: Locator): string {
  return [conversationId, locator.kind, locator.id].join(':');
}

export function isMessageKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 270) return false;
  const [id, kind, messageId, extra] = value.split(':');
  return extra === undefined && isIdentifier(id) && !!parseLocator({ kind, id: messageId });
}

export function preview(text: string): string {
  const trimmed = text.replace(/\s+/gu, ' ').trim();
  if (trimmed.length <= PREVIEW_LIMIT) return trimmed;
  let shortened = '';
  for (const { segment } of graphemes.segment(trimmed)) {
    if (shortened.length + segment.length >= PREVIEW_LIMIT) break;
    shortened += segment;
  }
  return shortened.trimEnd() + '…';
}

export function collectionName(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > COLLECTION_NAME_LIMIT || /[\u0000-\u001f\u007f]/u.test(value)) return;
  return value.trim() || undefined;
}

export function validWidth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 280 && value <= 450;
}

