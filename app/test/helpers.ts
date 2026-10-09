import { pushRing, type AutosaveRecord, type AutosaveStorage, type RecoveryRecord } from '../src/io/autosave';
import type { FileAccess, FileHandle, PickedBinary, PickedFile, SavedFile } from '../src/io/files';

export function memoryAutosave(initial?: AutosaveRecord): AutosaveStorage & { record?: AutosaveRecord; writes: number; recovery: RecoveryRecord[] } {
  const s = {
    record: initial,
    writes: 0,
    recovery: [] as RecoveryRecord[],
    pushRecovery: async (r: RecoveryRecord) => {
      s.recovery = pushRing(s.recovery, r);
    },
    listRecovery: async () => s.recovery,
    read: async () => s.record,
    write: async (r: AutosaveRecord) => {
      s.record = r;
      s.writes++;
    },
    clear: async () => {
      s.record = undefined;
    },
  };
  return s;
}

/** A fake disk: `open` returns `next`, `save` stores text under the file name. */
export function fakeFiles() {
  const disk = new Map<string, string>();
  const handle = (name: string): FileHandle => ({
    name,
    getFile: async () => new File([disk.get(name) ?? ''], name),
    createWritable: async () => ({
      write: async (data: string) => void disk.set(name, data),
      close: async () => {},
    }),
  });
  const files: FileAccess & {
    disk: Map<string, string>;
    next: PickedFile | null;
    /** What `openBinary` returns (an import). */
    nextBinary: PickedBinary | null;
    saveCalls: { name: string; handle?: FileHandle }[];
    downloads: { name: string; data: Blob | string; type?: string }[];
  } = {
    disk,
    next: null,
    nextBinary: null,
    saveCalls: [],
    downloads: [],
    download: (data, name, type) => void files.downloads.push({ name, data, type }),
    open: async () => files.next,
    openBinary: async () => files.nextBinary,
    save: async (text, suggestedName, h): Promise<SavedFile | null> => {
      files.saveCalls.push({ name: suggestedName, handle: h });
      const target = h ?? handle(suggestedName);
      const w = await target.createWritable();
      await w.write(text);
      await w.close();
      return { name: target.name, handle: target };
    },
  };
  return files;
}
