import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { iconImgSrc, loadIcons, type IconDef } from '../icons';
import { ADAPTER_NOTES } from '../icons/packs/adapters';
import {
  packFromFileList,
  packFromZipFile,
  pickPackDirectory,
  type ImportedPack,
  type PackMeta,
} from '../icons/packs/importPack';
import { idbPackStore, type PackStore } from '../icons/packs/store';
import type { EditorController } from '../state/editor';

type Library = { icons: IconDef[]; categories: string[] };

/** Drag data type of a palette icon; the value is the icon id. The canvas accepts it (see App). */
export const ICON_DRAG_TYPE = 'application/x-graph-icon';

const matches = (icon: IconDef, q: string) => !q || `${icon.label} ${icon.category} ${icon.tags.join(' ')}`.toLowerCase().includes(q);

function IconTile({ icon, onClick, draggable }: { icon: IconDef; onClick: () => void; draggable?: boolean }) {
  return (
    <button
      type="button"
      title={`Add ${icon.label.toLowerCase()}`}
      onClick={onClick}
      // Pack icons are click-to-add: the canvas drop handler resolves built-in ids only.
      {...(draggable
        ? {
            draggable: true,
            onDragStart: (e) => {
              e.dataTransfer.setData(ICON_DRAG_TYPE, icon.id);
              e.dataTransfer.effectAllowed = 'copy';
            },
          }
        : {})}
      className="flex flex-col items-center rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
    >
      {/* Rendered as-is: vendor brand rules forbid recolouring, rotating, flipping or cropping pack artwork. */}
      <img src={iconImgSrc(icon.svg)} alt={icon.label} width={32} height={32} draggable={false} />
      <span className="w-full truncate text-center text-[10px]">{icon.label}</span>
    </button>
  );
}

/** One imported pack: collapsed by default, its icons fetched from the store the first time it is expanded. */
function PackSection({
  meta,
  packs,
  controller,
  query,
  onRemoved,
}: {
  meta: PackMeta;
  packs: PackStore;
  controller: EditorController;
  query: string;
  onRemoved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [icons, setIcons] = useState<IconDef[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || icons || failed) return;
    let live = true;
    packs.load(meta.id).then(
      (pack) => live && setIcons(pack?.icons ?? []),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [open, icons, failed, meta.id, packs]);

  const groups = useMemo(() => {
    if (!icons) return [];
    const q = query.trim().toLowerCase();
    const categories = [...new Set(icons.map((i) => i.category))];
    return categories
      .map((category) => ({ category, icons: icons.filter((i) => i.category === category && matches(i, q)) }))
      .filter((g) => g.icons.length);
  }, [icons, query]);

  return (
    <section className="mt-2 border-t border-slate-200 pt-1 dark:border-slate-700" aria-label={`Icon pack ${meta.name}`}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex flex-1 items-center justify-between rounded px-1 py-0.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="truncate">{meta.name}</span>
          <span aria-hidden>{open ? '−' : '+'}</span>
        </button>
        <button
          type="button"
          aria-label={`Remove pack ${meta.name}`}
          title="Remove this pack from the palette"
          className="rounded px-1 text-[10px] uppercase tracking-wide text-slate-600 dark:text-slate-300 hover:bg-slate-100 hover:text-red-700 dark:hover:text-red-400 dark:hover:bg-slate-800"
          onClick={() => void packs.remove(meta.id).then(onRemoved, onRemoved)}
        >
          Remove
        </button>
      </div>
      <p className="text-[10px] text-slate-600 dark:text-slate-300">
        {meta.count} icon{meta.count === 1 ? '' : 's'}
        {meta.kitDate ? ` · kit ${meta.kitDate}` : ''} · from {meta.origin}
      </p>
      {open && (
        <div className="mt-1">
          <p className="text-[10px] leading-snug text-slate-600 dark:text-slate-300">{ADAPTER_NOTES[meta.adapter]}</p>
          {failed && <p role="status" className="text-red-700 dark:text-red-400">Could not load this pack.</p>}
          {!icons && !failed && <p role="status" className="text-slate-600 dark:text-slate-300">Loading...</p>}
          {icons && groups.length === 0 && <p className="text-slate-600 dark:text-slate-300">No icons match.</p>}
          {groups.map(({ category, icons: group }) => (
            <div key={category} className="mt-1">
              <h4 className="text-[10px] uppercase tracking-wide text-slate-600 dark:text-slate-300">{category}</h4>
              <div className="grid grid-cols-3 gap-1">
                {group.map((icon) => (
                  <IconTile key={icon.id} icon={icon} onClick={() => controller.addIcon(icon)} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Collapsible icon palette. The built-in artwork is a separate chunk that is fetched the first time the section is
 * opened, so the editor's first load carries no icon data. Packs the user imported sit below it, one collapsible
 * section each, loaded from the pack store on first expand. Click an icon to add it at the view centre; built-in
 * icons can also be dragged onto the canvas.
 */
export function IconPalette({ controller, packs: packsProp }: { controller: EditorController; packs?: PackStore }) {
  // One store for the palette's lifetime: a fresh one per render would open a new IndexedDB connection each time and
  // change the identity PackSection's load effect depends on. A supplied store wins; the default is created lazily.
  const [ownStore] = useState<{ current?: PackStore }>(() => ({}));
  const packs = packsProp ?? (ownStore.current ??= idbPackStore());
  const [open, setOpen] = useState(false);
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [packMetas, setPackMetas] = useState<PackMeta[] | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || library) return;
    let live = true;
    loadIcons().then(
      (l) => live && setLibrary(l),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [open, library]);

  const refreshPacks = useCallback(() => {
    packs.list().then(setPackMetas, () => setPackMetas([]));
  }, [packs]);

  useEffect(() => {
    if (open && packMetas === null) refreshPacks();
  }, [open, packMetas, refreshPacks]);

  const runImport = useCallback(
    async (pick: () => Promise<ImportedPack | null>) => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await pick();
        if (!result) return; // cancelled
        await packs.save(result);
        refreshPacks();
        const skipped = result.warnings.length ? ` (${result.warnings.length} file${result.warnings.length === 1 ? '' : 's'} skipped)` : '';
        setNotice({ kind: 'info', text: `Imported ${result.meta.count} icon${result.meta.count === 1 ? '' : 's'} from ${result.meta.origin}${skipped}.` });
      } catch (e) {
        setNotice({ kind: 'error', text: `Could not import the pack: ${e instanceof Error ? e.message : String(e)}` });
      } finally {
        setBusy(false);
      }
    },
    [packs, refreshPacks],
  );

  const groups = useMemo(() => {
    if (!library) return [];
    const q = query.trim().toLowerCase();
    return library.categories
      .map((category) => ({ category, icons: library.icons.filter((i) => i.category === category && matches(i, q)) }))
      .filter((g) => g.icons.length);
  }, [library, query]);

  return (
    <section className="flex min-h-0 flex-col border-b border-slate-200 text-xs dark:border-slate-700" aria-label="Icons">
      <button
        type="button"
        className="flex items-center justify-between px-2 py-1 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Icons
        <span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-2">
          <input
            type="search"
            aria-label="Search icons"
            placeholder="Search icons"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded border border-slate-300 bg-transparent px-1 py-0.5 dark:border-slate-600"
          />
          {failed && <p role="status" className="text-red-700 dark:text-red-400">Could not load the icons.</p>}
          {!library && !failed && <p role="status" className="text-slate-600 dark:text-slate-300">Loading...</p>}
          {library && groups.length === 0 && <p className="text-slate-600 dark:text-slate-300">No icons match.</p>}
          {groups.map(({ category, icons }) => (
            <div key={category}>
              <h3 className="mt-1 text-[10px] uppercase tracking-wide text-slate-600 dark:text-slate-300">{category}</h3>
              <div className="grid grid-cols-3 gap-1">
                {icons.map((icon) => (
                  <IconTile key={icon.id} icon={icon} draggable onClick={() => controller.addIcon(icon)} />
                ))}
              </div>
            </div>
          ))}

          <div className="mt-2 flex items-center justify-between gap-1 border-t border-slate-200 pt-1 dark:border-slate-700">
            <span className="text-[10px] uppercase tracking-wide text-slate-600 dark:text-slate-300">Icon packs</span>
            <span className="flex gap-1">
              <button
                type="button"
                disabled={busy}
                className="rounded border border-slate-300 px-1 py-0.5 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:hover:bg-slate-800"
                onClick={() => zipInput.current?.click()}
              >
                {busy ? 'Importing…' : 'Import pack (.zip)'}
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded border border-slate-300 px-1 py-0.5 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:hover:bg-slate-800"
                onClick={() => {
                  // Prefer the directory picker; older browsers fall back to a webkitdirectory input.
                  if (typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function') {
                    void runImport(() => pickPackDirectory());
                  } else {
                    folderInput.current?.click();
                  }
                }}
              >
                Import pack (folder)
              </button>
              {/* Hidden input: the picker is native, so no download or server is involved. */}
              <input
                ref={zipInput}
                type="file"
                accept=".zip,application/zip"
                aria-label="Icon pack file"
                tabIndex={-1}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void runImport(() => packFromZipFile(file));
                }}
              />
              <input
                ref={folderInput}
                type="file"
                /* eslint-disable-next-line @typescript-eslint/no-explicit-any -- webkitdirectory is non-standard */
                {...({ webkitdirectory: '', directory: '', multiple: true } as any)}
                className="hidden"
                onChange={(e) => {
                  // Copy first: in Chrome the FileList is live and clearing the value empties it.
                  const list = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (list.length) void runImport(() => packFromFileList(list));
                }}
              />
            </span>
          </div>
          {notice && (
            <p role="status" className={notice.kind === 'error' ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'}>
              {notice.text}
            </p>
          )}
          {packMetas?.map((meta) => (
            <PackSection key={`${meta.id}:${meta.importedAt}`} meta={meta} packs={packs} controller={controller} query={query} onRemoved={refreshPacks} />
          ))}
          <p className="mt-1 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
            Imported packs stay in this browser and their artwork is never modified.
          </p>
        </div>
      )}
    </section>
  );
}
