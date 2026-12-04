// Adapted from the fetch observation and active-branch extraction in
// ChatGPT Conversation Navigator for Firefox 1.3.0 by Shubham Saini (MIT).
// See THIRD_PARTY_NOTICES.txt.
import { isIdentifier, record } from '../security/validation';

export const MAX_HISTORY_BYTES = 16 * 1024 * 1024;
export const MAX_PROMPT_CHARS = 100_000;
export interface Prompt { id: string; text: string }
export interface History { prompts: Prompt[]; complete: boolean; limited?: boolean }
export interface Page { prompts: Prompt[]; older?: boolean; replaces: boolean }

export function parsePage(value: unknown): Page | undefined {
  if (!record(value)) return;
  const prompts = new Map<string, Prompt>();
  const add = (message: unknown): void => {
    if (!record(message) || !record(message.author) || message.author.role !== 'user' ||
        !isIdentifier(message.id) || (record(message.metadata) && message.metadata.is_visually_hidden_from_conversation) ||
        (message.recipient !== undefined && message.recipient !== 'all')) return;
    const content = message.content;
    const parts = record(content) && Array.isArray(content.parts) ? content.parts : [];
    const text = parts.filter((part): part is string => typeof part === 'string').join('\n').slice(0, MAX_PROMPT_CHARS);
    prompts.set(message.id, { id: message.id, text });
  };
  if (Array.isArray(value.messages) && value.messages.length <= 20_000) {
    for (const message of value.messages) add(message);
    const older = record(value.page_info) && typeof value.page_info.has_previous_page === 'boolean'
      ? value.page_info.has_previous_page : undefined;
    return { prompts: [...prompts.values()], ...(older !== undefined ? { older } : {}), replaces: false };
  }
  if (!record(value.mapping) || !isIdentifier(value.current_node)) return;
  const branch: unknown[] = [];
  const visited = new Set<string>();
  for (let id: unknown = value.current_node; id != null;) {
    if (!isIdentifier(id) || visited.has(id) || visited.size >= 20_000) return;
    const node: unknown = Object.hasOwn(value.mapping, id) ? value.mapping[id] : undefined;
    if (!record(node)) return;
    visited.add(id);
    branch.push(node.message);
    id = node.parent;
  }
  for (const message of branch.reverse()) add(message);
  return { prompts: [...prompts.values()], older: false, replaces: true };
}

export async function readPage(response: Response): Promise<Page | undefined> {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('json')) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return parsePage(JSON.parse(chunks.join('') + decoder.decode()));
      bytes += value.byteLength;
      if (bytes > MAX_HISTORY_BYTES) return;
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export function mergePage(prior: History, page: Page, initial: boolean): History {
  const prompts = new Map<string, Prompt>();
  const ordered = initial || page.replaces ? page.prompts : [...page.prompts, ...prior.prompts];
  let textChars = 0;
  for (const prompt of ordered) {
    if (prompts.has(prompt.id)) continue;
    textChars += prompt.text.length;
    if (prompts.size >= 8_000 || textChars > 1_000_000) return { prompts: [...prompts.values()], complete: false, limited: true };
    prompts.set(prompt.id, prompt);
  }
  const limited = !initial && !page.replaces && prior.limited === true;
  return { prompts: [...prompts.values()], limited,
    complete: !limited && (page.older === false || (!initial && !page.replaces && prior.complete)) };
}
