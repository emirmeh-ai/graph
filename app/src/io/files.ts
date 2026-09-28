/** Opening and saving files: File System Access API where the browser has it, input/download otherwise. */

/** The subset of FileSystemFileHandle we use (the DOM lib does not ship the picker types). */
export interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

export interface PickedFile {
  name: string;
  text: string;
  /** Present when saving can write back in place. */
  handle?: FileHandle;
}

export interface SavedFile {
  name: string;
  handle?: FileHandle;
}

export interface FileAccess {
  /** Resolves to null when the user cancels. */
  open(): Promise<PickedFile | null>;
  /**
   * Writes `text`. With a `handle` it writes in place; without one it asks where to save (or downloads).
   * Resolves to null when the user cancels.
   */
  save(text: string, suggestedName: string, handle?: FileHandle): Promise<SavedFile | null>;
  /** Hands the user a generated file (SVG, PNG, PDF, CSV) through a download. */
  download(data: Blob | string, name: string, type?: string): void;
}

interface PickerWindow {
  showOpenFilePicker?: (options: unknown) => Promise<FileHandle[]>;
  showSaveFilePicker?: (options: unknown) => Promise<FileHandle>;
}

const TYPES = [
  { description: 'draw.io diagram', accept: { 'application/vnd.jgraph.mxfile': ['.drawio'], 'application/xml': ['.xml'] } },
];

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

async function writeHandle(handle: FileHandle, text: string) {
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
}

function pickWithInput(): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.drawio,.xml';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve({ name: file.name, text: await file.text() });
      } catch (e) {
        reject(e);
      }
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Saves data through the browser's download mechanism (no picker, works everywhere). */
export function downloadBlob(data: Blob | string, name: string, type = 'application/xml') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const browserFiles: FileAccess = {
  download: downloadBlob,

  async open() {
    const w = window as unknown as PickerWindow;
    if (!w.showOpenFilePicker) return pickWithInput();
    try {
      const [handle] = await w.showOpenFilePicker({ types: TYPES, multiple: false });
      const file = await handle.getFile();
      return { name: handle.name, text: await file.text(), handle };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },

  async save(text, suggestedName, handle) {
    if (handle) {
      await writeHandle(handle, text);
      return { name: handle.name, handle };
    }
    const w = window as unknown as PickerWindow;
    if (!w.showSaveFilePicker) {
      downloadBlob(text, suggestedName);
      return { name: suggestedName };
    }
    try {
      const picked = await w.showSaveFilePicker({ suggestedName, types: TYPES });
      await writeHandle(picked, text);
      return { name: picked.name, handle: picked };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },
};
