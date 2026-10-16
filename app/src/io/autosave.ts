import { createStore, del, delMany, get, getMany, setMany, update } from 'idb-keyval';

export interface AutosaveRecord {
  name: string;
  /** Full `.drawio` text. */
  text: string;
  savedAt: number;
  /** Which browser tab wrote it (see EditorController: a tab that finds another tab's newer write pauses instead of overwriting it). */
  tab?: string;
}

/** The small part of the autosave record that says who wrote it and when, so a tab can check it without reading the whole diagram. */
export interface AutosaveStamp {
  tab?: string;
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
  /** Optional cheap check of the last write; without it the controller reads the whole record. */
  readStamp?(): Promise<AutosaveStamp | undefined>;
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
const STAMP_KEY = 'current-stamp';
const RECOVERY_KEY = 'recovery';

/** IndexedDB, in this browser only. Nothing leaves the machine. */
export function indexedDbAutosave(): AutosaveStorage {
  const store = createStore('graph-autosave', 'documents');
  return {
    read: () => get<AutosaveRecord>(KEY, store),
    // A stamp without its record (an older build cleared only the record) describes nothing, so it is not reported.
    readStamp: async () => {
      const [record, stamp] = await getMany<AutosaveRecord | AutosaveStamp>([KEY, STAMP_KEY], store);
      return record ? (stamp as AutosaveStamp | undefined) : undefined;
    },
    // Record and stamp in one transaction, so the stamp never describes a record that is not there.
    write: (record) => setMany([[KEY, record], [STAMP_KEY, { tab: record.tab, savedAt: record.savedAt } satisfies AutosaveStamp]], store),
    clear: () => delMany([KEY, STAMP_KEY], store),
    // One read-modify-write transaction, so two overlapping pushes cannot lose an entry.
    pushRecovery: (record) => update<RecoveryRecord[]>(RECOVERY_KEY, (ring) => pushRing(ring ?? [], record), store),
    listRecovery: async () => (await get<RecoveryRecord[]>(RECOVERY_KEY, store)) ?? [],
  };
}
