import { CHANNEL, type Request } from '../security/protocol';
import { record } from '../security/validation';
import { isSavedKey } from '../security/anchors';
import { parseState, type Mutation, type State } from '../storage/model';

export async function request(payload: Request): Promise<unknown> {
  const response = await chrome.runtime.sendMessage({ ...payload, channel: CHANNEL });
  if (!record(response) || response.ok !== true) throw new Error('Navigator request failed');
  return response.value;
}

function state(value: unknown): State {
  if (!record(value) || value.version !== 2) throw new Error('Invalid storage response');
  return parseState(value);
}

export async function savedState(): Promise<State> {
  return state(await request({ action: 'read' }));
}

export async function changeSaved(mutation: Mutation): Promise<State> {
  return state(await request(mutation));
}

export async function pendingMessage(): Promise<string | undefined> {
  const value = await request({ action: 'pending' });
  return value === 'unavailable' || isSavedKey(value) ? value : undefined;
}

export async function openConversation(key: string): Promise<void> {
  await request({ action: 'open', key });
}

