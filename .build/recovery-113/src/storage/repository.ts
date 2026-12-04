import { applyMutation, parseState, STORAGE_KEY, type Mutation, type State } from './model';

interface LocalArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

export class Repository {
  private queue = Promise.resolve();
  constructor(private readonly area: LocalArea) {}

  async read(): Promise<State> {
    await this.queue;
    return this.load();
  }

  write(mutation: Mutation, url: string): Promise<State> {
    const result = this.queue.then(async () => {
      const state = applyMutation(await this.load(), mutation, url);
      if (mutation.action === 'reset') await this.area.remove(STORAGE_KEY);
      else await this.area.set({ [STORAGE_KEY]: state });
      return state;
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async load(): Promise<State> {
    return parseState((await this.area.get(STORAGE_KEY))[STORAGE_KEY]);
  }
}

