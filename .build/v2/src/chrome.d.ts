interface ExtensionTab { id?: number; url?: string }
interface ExtensionSender {
  id?: string;
  tab?: ExtensionTab;
  frameId?: number;
  documentId?: string;
  documentLifecycle?: string;
  url?: string;
  origin?: string;
}
interface ExtensionStorage {
  get(key: string | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string | string[]): Promise<void>;
  setAccessLevel(options: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void>;
}
declare const chrome: {
  action: {
    onClicked: { addListener(listener: (tab: ExtensionTab) => void): void };
    setTitle(options: { tabId: number; title: string }): Promise<void>;
  };
  scripting: {
    executeScript(options: {
      target: { tabId: number; frameIds?: number[]; documentIds?: string[] };
      world: 'ISOLATED';
      func?: () => boolean;
      files?: string[];
    }): Promise<{ documentId: string; frameId: number; result?: boolean }[]>;
  };
  storage: { local: ExtensionStorage; session: ExtensionStorage };
  runtime: {
    id: string;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: {
      addListener(listener: (message: unknown, sender: ExtensionSender, reply: (value: unknown) => void) => boolean | undefined): void;
    };
  };
  tabs: {
    update(tabId: number, options: { url: string }): Promise<ExtensionTab | undefined>;
    onRemoved: { addListener(listener: (tabId: number) => void): void };
  };
};

