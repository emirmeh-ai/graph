/** Opening and saving files: File System Access API where the browser has it, input/download otherwise. */
import { IMPORT_EXTENSIONS } from '../interop/registry';

/** Largest file Graph opens or imports; a bigger one is refused before its bytes are read into memory. */
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

/** Says how big the file is and what the limit is, so the user knows whether to split it or export less. */
export function sizeRefusal(size: number): string {
  return `the file is ${(size / 1024 / 1024).toFixed(1)} MB, and ${MAX_IMPORT_BYTES / 1024 / 1024} MB is the most Graph opens`;
}

function assertImportable(file: File): void {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(sizeRefusal(file.size));
}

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

/** A file read as bytes, for formats that are not text (`.vsdx`). */
export interface PickedBinary {
  name: string;
  bytes: Uint8Array;
}

export interface SavedFile {
  name: string;
  handle?: FileHandle;
}

export interface FileAccess {
  /** Resolves to null when the user cancels. */
  open(): Promise<PickedFile | null>;
  /** Like `open`, but for import: any file the importers accept, read as bytes. Resolves to null when the user cancels. */
  openBinary(): Promise<PickedBinary | null>;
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

const IMPORT_TYPES = [{ description: 'Importable files', accept: { '*/*': [...IMPORT_EXTENSIONS] } }];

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
        assertImportable(file);
        resolve({ name: file.name, text: await file.text() });
      } catch (e) {
        reject(e);
      }
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

function pickBinaryWithInput(): Promise<PickedBinary | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMPORT_EXTENSIONS.join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        assertImportable(file);
        resolve({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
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
      assertImportable(file);
      return { name: handle.name, text: await file.text(), handle };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },

  async openBinary() {
    const w = window as unknown as PickerWindow;
    if (!w.showOpenFilePicker) return pickBinaryWithInput();
    try {
      const [handle] = await w.showOpenFilePicker({ types: IMPORT_TYPES, multiple: false });
      const file = await handle.getFile();
      assertImportable(file);
      return { name: handle.name, bytes: new Uint8Array(await file.arrayBuffer()) };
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
