import { conversation, isIdentifier, isMessageKey, record } from './validation';

export const ANCHOR_NAME_LIMIT = 80;
export const ANCHOR_DESCRIPTION_LIMIT = 400;
export const ANCHOR_TEXT_LIMIT = 65536;
export const ANCHOR_TYPES = [
  'heading', 'paragraph', 'code', 'table', 'diagram', 'chart', 'image', 'writing', 'list', 'block', 'embed',
] as const;
export type AnchorType = typeof ANCHOR_TYPES[number];
export type AnchorRole = 'assistant' | 'user';

export interface AnchorOwner {
  role: AnchorRole;
  messageId?: string;
  turnId?: string;
}

export interface AnchorRange {
  start: number;
  end: number;
  digest: string;
}

export interface AnchorLocator {
  version: 1;
  owner: AnchorOwner;
  type: AnchorType;
  digest: string;
  range?: AnchorRange;
}

export interface AnchorDetails {
  name: string;
  description: string;
}

export interface AnchorInput extends AnchorDetails {
  url: string;
  locator: AnchorLocator;
}

export interface SavedAnchor extends AnchorInput {
  key: string;
  conversationId: string;
  createdAt: number;
}

export function isAnchorKey(value: unknown): value is string {
  return typeof value === 'string' && /^anchor:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);
}

export function isSavedKey(value: unknown): value is string {
  return isAnchorKey(value) || isMessageKey(value);
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{16}$/u.test(value);
}

export function isTextType(type: AnchorType): boolean {
  return type !== 'image' && type !== 'diagram' && type !== 'chart' && type !== 'embed';
}

export function parseOwner(value: unknown): AnchorOwner | undefined {
  if (!record(value) || (value.role !== 'assistant' && value.role !== 'user')) return;
  const { role, messageId, turnId } = value;
  if (messageId !== undefined && !isIdentifier(messageId) || turnId !== undefined && !isIdentifier(turnId)) return;
  if (messageId === undefined && turnId === undefined) return;
  return { role, ...(messageId && { messageId }), ...(turnId && { turnId }) };
}

export function parseAnchorLocator(value: unknown): AnchorLocator | undefined {
  if (!record(value) || value.version !== 1 || !isDigest(value.digest) ||
      !ANCHOR_TYPES.some((type) => type === value.type)) return;
  const type = value.type as AnchorType;
  const owner = parseOwner(value.owner);
  if (!owner) return;
  let range: AnchorRange | undefined;
  if (value.range !== undefined) {
    if (!isTextType(type) || !record(value.range)) return;
    const { start, end, digest } = value.range;
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) ||
        !Number.isInteger(end) || start < 0 || end <= start || end > ANCHOR_TEXT_LIMIT || !isDigest(digest)) return;
    range = { start, end, digest };
  }
  return { version: 1, owner, type, digest: value.digest, ...(range && { range }) };
}

export function anchorDetails(value: Record<string, unknown>): AnchorDetails | undefined {
  if (typeof value.name !== 'string' || value.name.length > ANCHOR_NAME_LIMIT ||
      /[\u0000-\u001f\u007f]/u.test(value.name) || typeof value.description !== 'string' ||
      value.description.length > ANCHOR_DESCRIPTION_LIMIT ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value.description)) return;
  const name = value.name.trim();
  if (!name) return;
  return { name, description: value.description.trim() };
}

export function parseAnchorInput(value: unknown): AnchorInput | undefined {
  if (!record(value)) return;
  const route = conversation(value.url);
  const locator = parseAnchorLocator(value.locator);
  const details = anchorDetails(value);
  if (!route || route.url !== value.url || !locator || !details) return;
  return { ...details, locator, url: route.url };
}

export function parseSavedAnchor(value: unknown): SavedAnchor | undefined {
  if (!record(value) || !isAnchorKey(value.key) || typeof value.createdAt !== 'number' ||
      !Number.isSafeInteger(value.createdAt) || value.createdAt < 0) return;
  const anchor = parseAnchorInput(value);
  const route = anchor && conversation(anchor.url);
  if (!anchor || !route || value.conversationId !== route.id) return;
  return { ...anchor, key: value.key, createdAt: value.createdAt, conversationId: route.id };
}

