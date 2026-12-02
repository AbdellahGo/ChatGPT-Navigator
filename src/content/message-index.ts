import type { RenderedMessage } from './dom-adapter';
import { messageKey, preview, type Locator } from '../security/validation';
import type { SavedMessage } from '../storage/model';

export const TEXTLESS = 'Message without visible text';
export interface IndexedMessage extends RenderedMessage {
  ordinal: number;
  key: string;
  locator: Locator | undefined;
}

function fingerprint(text: string): string {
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

export class MessageIndex {
  private transient = new WeakMap<HTMLElement, number>();
  private nextTransient = 0;

  build(rendered: RenderedMessage[], conversationId: string): IndexedMessage[] {
    const seen = new Set<string>();
    const fallbackCounts = new Map<string, number>();
    const textCounts = new Map<string, number>();
    for (const { text } of rendered) {
      if (text) textCounts.set(text, (textCounts.get(text) ?? 0) + 1);
    }
    const ids = rendered.map((message): Locator | undefined => {
      if (message.messageId) return { kind: 'message', id: message.messageId };
      if (message.turnId) return { kind: 'turn', id: message.turnId };
      if (!message.text || textCounts.get(message.text) !== 1) return;
      const id = fingerprint(message.text);
      fallbackCounts.set(id, (fallbackCounts.get(id) ?? 0) + 1);
      return { kind: 'text', id };
    });
    const identifiedTurns = new Set(rendered.filter((item) => item.messageId && item.turnId).map((item) => item.turnId));
    const result: IndexedMessage[] = [];
    for (const [position, message] of rendered.entries()) {
      let locator = ids[position];
      if (locator?.kind === 'turn' && identifiedTurns.has(locator.id)) continue;
      if (locator?.kind === 'text' && fallbackCounts.get(locator.id) !== 1) locator = undefined;
      let key: string;
      if (locator) key = messageKey(conversationId, locator);
      else {
        let id = this.transient.get(message.element);
        if (id === undefined) {
          id = ++this.nextTransient;
          this.transient.set(message.element, id);
        }
        key = 'visible:' + id;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...message, key, locator, ordinal: result.length + 1 });
    }
    return result;
  }
}

export function resolveSaved(
  saved: SavedMessage, conversationId: string | undefined, messages: IndexedMessage[],
): IndexedMessage | undefined {
  if (saved.conversationId !== conversationId) return;
  return messages.find((message) => {
    if (saved.locator.kind === 'turn') return message.turnId === saved.locator.id &&
      messages.filter((entry) => entry.turnId === saved.locator.id).length === 1;
    return message.locator?.kind === saved.locator.kind && message.locator.id === saved.locator.id &&
      (saved.locator.kind !== 'text' || preview(message.text) === saved.preview);
  });
}

