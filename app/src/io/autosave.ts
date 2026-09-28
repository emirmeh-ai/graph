import { createStore, del, get, set } from 'idb-keyval';

export interface AutosaveRecord {
  name: string;
  /** Full `.drawio` text. */
  text: string;
  savedAt: number;
}

export interface AutosaveStorage {
  read(): Promise<AutosaveRecord | undefined>;
  write(record: AutosaveRecord): Promise<void>;
  clear(): Promise<void>;
}

const KEY = 'current';

/** IndexedDB, in this browser only. Nothing leaves the machine. */
export function indexedDbAutosave(): AutosaveStorage {
  const store = createStore('graph-autosave', 'documents');
  return {
    read: () => get<AutosaveRecord>(KEY, store),
    write: (record) => set(KEY, record, store),
    clear: () => del(KEY, store),
  };
}
