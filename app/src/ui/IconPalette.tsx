import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
import { Button, Input } from './controls';
import { Icon } from './Icon';
import { focusCanvas } from './focusCanvas';
import { Section, useSectionState } from './Section';
import { Tile } from './Tile';

type Library = { icons: IconDef[]; categories: string[] };

/** Drag data type of a palette icon; the value is the icon id. The canvas accepts it (see App). */
export const ICON_DRAG_TYPE = 'application/x-graph-icon';

const matches = (icon: IconDef, q: string) => !q || `${icon.label} ${icon.category} ${icon.tags.join(' ')}`.toLowerCase().includes(q);

function IconTile({ icon, onClick, selected, draggable }: { icon: IconDef; onClick: () => void; selected?: boolean; draggable?: boolean }) {
  return (
    <Tile
      label={icon.label}
      action={`Add ${icon.label.toLowerCase()}`}
      selected={selected}
      onClick={onClick}
      // Pack icons are click-to-add: the canvas drop handler resolves built-in ids only.
      {...(draggable
        ? {
            draggable: true,
            onDragStart: (e: React.DragEvent) => {
              e.dataTransfer.setData(ICON_DRAG_TYPE, icon.id);
              e.dataTransfer.effectAllowed = 'copy';
            },
          }
        : {})}
    >
      {/* Rendered as-is: vendor brand rules forbid recolouring, rotating, flipping or cropping pack artwork. */}
      <img src={iconImgSrc(icon.svg)} alt={icon.label} width={32} height={32} draggable={false} />
    </Tile>
  );
}

const TILE_GRID = 'grid grid-cols-3 gap-1';
const MUTED = 'text-text-muted';

/** One imported pack: collapsed by default, its icons fetched from the store the first time it is expanded. */
function PackSection({
  meta,
  packs,
  controller,
  query,
  onRemoved,
  selectedId,
  onAdded,
}: {
  meta: PackMeta;
  packs: PackStore;
  controller: EditorController;
  query: string;
  onRemoved: () => void;
  selectedId: string | null;
  onAdded: (icon: IconDef) => void;
}) {
  const [open, setOpen] = useState(false);
  const [icons, setIcons] = useState<IconDef[] | null>(null);
  const [failed, setFailed] = useState(false);
  const bodyId = useId();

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
    <section className="mt-2 border-t border-border pt-1" aria-label={`Icon pack ${meta.name}`}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex min-h-6 min-w-0 flex-1 items-center gap-1 rounded-control px-1 text-left text-body font-semibold hover:bg-panel pointer-coarse:min-h-11"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
          <span className="truncate">{meta.name}</span>
        </button>
        <Button
          variant="danger"
          aria-label={`Remove pack ${meta.name}`}
          title="Remove this pack from the palette"
          className="text-micro uppercase tracking-[0.04em]"
          onClick={() => void packs.remove(meta.id).then(onRemoved, onRemoved)}
        >
          Remove
        </Button>
      </div>
      <p className={`px-1 text-micro ${MUTED}`}>
        {meta.count} icon{meta.count === 1 ? '' : 's'}
        {meta.kitDate ? ` · kit ${meta.kitDate}` : ''} · from {meta.origin}
      </p>
      {open && (
        <div id={bodyId} className="mt-1 px-1">
          <p className={`text-micro leading-snug ${MUTED}`}>{ADAPTER_NOTES[meta.adapter]}</p>
          {failed && <p role="status" className="text-danger">Could not load this pack.</p>}
          {!icons && !failed && <p role="status" className={MUTED}>Loading...</p>}
          {icons && groups.length === 0 && <p className={MUTED}>No icons match.</p>}
          {groups.map(({ category, icons: group }) => (
            <div key={category} className="mt-1">
              <h4 className={`mb-0.5 text-micro uppercase tracking-[0.04em] ${MUTED}`}>{category}</h4>
              <div className={TILE_GRID}>
                {group.map((icon) => (
                  <IconTile
                    key={icon.id}
                    icon={icon}
                    selected={icon.id === selectedId}
                    onClick={() => {
                      controller.addIcon(icon);
                      focusCanvas();
                      onAdded(icon);
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const SECTION_KEY = 'graph.palette.sections';

/**
 * Icon palette: search field, then one collapsible section per category (state remembered in localStorage) of 3-column
 * icon + caption tiles. By default it is itself collapsible behind an "Icons" row; a host that supplies its own title (the
 * left flyout) passes `hideHeader`. The built-in artwork is a separate chunk that is fetched the first time the section is
 * opened, so the editor's first load carries no icon data. Packs the user imported sit below it, one collapsible
 * section each, loaded from the pack store on first expand. Click an icon to add it at the view centre; built-in
 * icons can also be dragged onto the canvas.
 */
export function IconPalette({
  controller,
  packs: packsProp,
  hideHeader = false,
  defaultOpen = false,
}: {
  controller: EditorController;
  packs?: PackStore;
  /** Host supplies its own title (for example a flyout card): no "Icons" toggle row, the content is always open. */
  hideHeader?: boolean;
  /** Start expanded when the "Icons" toggle row is shown. */
  defaultOpen?: boolean;
}) {
  // One store for the palette's lifetime: a fresh one per render would open a new IndexedDB connection each time and
  // change the identity PackSection's load effect depends on. A supplied store wins; the default is created lazily.
  const [ownStore] = useState<{ current?: PackStore }>(() => ({}));
  const packs = packsProp ?? (ownStore.current ??= idbPackStore());
  const [toggled, setOpen] = useState(defaultOpen);
  const open = hideHeader || toggled;
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [packMetas, setPackMetas] = useState<PackMeta[] | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // The tile added last carries the selected look, so a click has a visible, lasting result.
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const searchId = useId();

  const firstCategory = library?.categories[0];
  // Never-toggled sections: only the first category (and the pack tools) start open, so the flyout opens short.
  const fallback = useCallback((id: string) => id === firstCategory || id === 'packs', [firstCategory]);
  const sections = useSectionState(SECTION_KEY, fallback);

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

  const searching = query.trim() !== '';
  const add = (icon: IconDef) => {
    controller.addIcon(icon);
    focusCanvas();
    setLastAdded(icon.id);
  };

  return (
    <section className="flex min-h-0 flex-col text-small text-text" aria-label="Icons">
      {!hideHeader && (
        <button
          type="button"
          className="flex min-h-6 items-center gap-1 rounded-control px-2 py-1 text-body font-semibold hover:bg-panel pointer-coarse:min-h-11"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
          Icons
        </button>
      )}
      {open && (
        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-2">
          <div className="relative">
            <Icon name="search" size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
            <Input
              id={searchId}
              type="search"
              aria-label="Search icons"
              placeholder="Search icons"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation(); // clears the field; does not also close a surrounding drawer
                  setQuery('');
                }
              }}
              className="w-full pl-7 pr-8 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-0.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-control text-text-muted hover:bg-panel hover:text-text pointer-coarse:h-11 pointer-coarse:w-11"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          {failed && <p role="status" className="text-danger">Could not load the icons.</p>}
          {!library && !failed && <p role="status" className={MUTED}>Loading...</p>}
          {library && groups.length === 0 && (
            <p className={MUTED}>{searching ? 'No icons match. Try a shorter word, or clear the search.' : 'No icons yet.'}</p>
          )}
          {groups.map(({ category, icons }) => (
            <Section
              key={category}
              title={category}
              count={icons.length}
              open={searching || sections.isOpen(category)}
              collapsible={!searching}
              onToggle={() => sections.toggle(category)}
            >
              <div className={TILE_GRID}>
                {icons.map((icon) => (
                  <IconTile key={icon.id} icon={icon} draggable selected={icon.id === lastAdded} onClick={() => add(icon)} />
                ))}
              </div>
            </Section>
          ))}

          <Section title="Icon packs" open={sections.isOpen('packs')} onToggle={() => sections.toggle('packs')}>
            <div className="flex flex-wrap gap-1">
              <Button variant="outline" disabled={busy} onClick={() => zipInput.current?.click()}>
                {busy ? 'Importing…' : 'Import pack (.zip)'}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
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
              </Button>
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
            </div>
            {notice && (
              <p role="status" className={`mt-1 ${notice.kind === 'error' ? 'text-danger' : MUTED}`}>
                {notice.text}
              </p>
            )}
            {packMetas?.map((meta) => (
              <PackSection
                key={`${meta.id}:${meta.importedAt}`}
                meta={meta}
                packs={packs}
                controller={controller}
                query={query}
                onRemoved={refreshPacks}
                selectedId={lastAdded}
                onAdded={(icon) => setLastAdded(icon.id)}
              />
            ))}
            <p className={`mt-1 text-micro leading-snug ${MUTED}`}>Imported packs stay in this browser and their artwork is never modified.</p>
          </Section>
        </div>
      )}
    </section>
  );
}
