import { useEffect, useMemo, useState } from 'react';
import { iconImgSrc, loadIcons, type IconDef } from '../icons';
import type { EditorController } from '../state/editor';

type Library = { icons: IconDef[]; categories: string[] };

/** Drag data type of a palette icon; the value is the icon id. The canvas accepts it (see App). */
export const ICON_DRAG_TYPE = 'application/x-graph-icon';

/**
 * Collapsible icon palette. The artwork is a separate chunk that is fetched the first time the section is opened,
 * so the editor's first load carries no icon data. Click an icon to add it at the view centre, or drag it onto the
 * canvas to place it where it is dropped.
 */
export function IconPalette({ controller }: { controller: EditorController }) {
  const [open, setOpen] = useState(false);
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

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

  const groups = useMemo(() => {
    if (!library) return [];
    const q = query.trim().toLowerCase();
    const match = (i: IconDef) => !q || `${i.label} ${i.category} ${i.tags.join(' ')}`.toLowerCase().includes(q);
    return library.categories
      .map((category) => ({ category, icons: library.icons.filter((i) => i.category === category && match(i)) }))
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
          {failed && <p role="status" className="text-red-600">Could not load the icons.</p>}
          {!library && !failed && <p role="status" className="text-slate-500">Loading...</p>}
          {library && groups.length === 0 && <p className="text-slate-500">No icons match.</p>}
          {groups.map(({ category, icons }) => (
            <div key={category}>
              <h3 className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">{category}</h3>
              <div className="grid grid-cols-3 gap-1">
                {icons.map((icon) => (
                  <button
                    key={icon.id}
                    type="button"
                    title={`Add ${icon.label.toLowerCase()}`}
                    onClick={() => controller.addIcon(icon)}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(ICON_DRAG_TYPE, icon.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className="flex flex-col items-center rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <img src={iconImgSrc(icon.svg)} alt="" width={32} height={32} draggable={false} />
                    <span className="w-full truncate text-center text-[10px]">{icon.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
