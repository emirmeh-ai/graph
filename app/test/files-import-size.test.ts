import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_IMPORT_BYTES, browserFiles } from '../src/io/files';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
});

const bigFile = (): { file: File; read: ReturnType<typeof vi.fn> } => {
  const read = vi.fn(async () => new ArrayBuffer(0));
  const file = { name: 'big.vsdx', size: MAX_IMPORT_BYTES + 1, arrayBuffer: read } as unknown as File;
  return { file, read };
};

describe('openBinary checks the size before reading', () => {
  it('file picker path', async () => {
    const { file, read } = bigFile();
    (window as unknown as Record<string, unknown>).showOpenFilePicker = async () => [{ name: 'big.vsdx', getFile: async () => file }];
    await expect(browserFiles.openBinary()).rejects.toThrow(/is 25\.0 MB, and 25 MB is the most/);
    expect(read).not.toHaveBeenCalled();
  });

  it('input fallback path', async () => {
    const { file, read } = bigFile();
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [file] });
      void (this.onchange as (() => void) | null)?.();
    });
    await expect(browserFiles.openBinary()).rejects.toThrow(/is 25\.0 MB, and 25 MB is the most/);
    expect(read).not.toHaveBeenCalled();
  });

  it('still reads a file within the limit', async () => {
    const ok = { name: 'a.vsdx', size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as unknown as File;
    (window as unknown as Record<string, unknown>).showOpenFilePicker = async () => [{ name: 'a.vsdx', getFile: async () => ok }];
    expect((await browserFiles.openBinary())!.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });
});
