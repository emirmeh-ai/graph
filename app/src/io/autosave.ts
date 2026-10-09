import { createStore, del, get, set, update } from 'idb-keyval';

export interface AutosaveRecord {
  name: string;
  /** Full `.drawio` text. */
  text: string;
  savedAt: number;
}

/** An earlier copy kept so a bad autosave, or one a share link replaced, is never lost. Newest first in the list. */
export interface RecoveryRecord extends AutosaveRecord {
  /** Why it was kept, shown in the list. */
  reason: string;
}

/** How many recovery copies are kept; pushing another drops the oldest. */
export const MAX_RECOVERY = 3;

export interface AutosaveStorage {
  read(): Promise<AutosaveRecord | undefined>;
  write(record: AutosaveRecord): Promise<void>;
  clear(): Promise<void>;
  /** Keeps a copy in the ring of MAX_RECOVERY. */
  pushRecovery(record: RecoveryRecord): Promise<void>;
  /** The kept copies, newest first. */
  listRecovery(): Promise<RecoveryRecord[]>;
}

/** The ring as an array update, shared by the real store and the test double. */
export function pushRing(ring: RecoveryRecord[], record: RecoveryRecord): RecoveryRecord[] {
  // The same copy pushed twice (a failed clear re-pushing on every start) must not push good copies out.
  if (ring.some((r) => r.savedAt === record.savedAt && r.text === record.text)) return ring;
  // `savedAt` identifies a copy in the list, so two pushed in the same millisecond must differ.
  let savedAt = record.savedAt;
  while (ring.some((r) => r.savedAt === savedAt)) savedAt++;
  return [{ ...record, savedAt }, ...ring].slice(0, MAX_RECOVERY);
}

const KEY = 'current';
const RECOVERY_KEY = 'recovery';

/** IndexedDB, in this browser only. Nothing leaves the machine. */
export function indexedDbAutosave(): AutosaveStorage {
  const store = createStore('graph-autosave', 'documents');
  return {
    read: () => get<AutosaveRecord>(KEY, store),
    write: (record) => set(KEY, record, store),
    clear: () => del(KEY, store),
    // One read-modify-write transaction, so two overlapping pushes cannot lose an entry.
    pushRecovery: (record) => update<RecoveryRecord[]>(RECOVERY_KEY, (ring) => pushRing(ring ?? [], record), store),
    listRecovery: async () => (await get<RecoveryRecord[]>(RECOVERY_KEY, store)) ?? [],
  };
}
