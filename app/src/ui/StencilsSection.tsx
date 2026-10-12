import { useId, useState } from 'react';
import { useStore } from 'zustand';
import { iconImgSrc } from '../icons';
import type { EditorController } from '../state/editor';
import { Button, IconButton, Input } from './controls';
import { Icon } from './Icon';
import { focusCanvas } from './focusCanvas';
import { Tile } from './Tile';

/** Drag type of a stencil tile; the canvas drop handler looks for it. */
export const STENCIL_DRAG_TYPE = 'application/x-graph-stencil';

/**
 * The saved stencils: reusable pieces of diagram. Save the selection under a name, click or drag a tile to add it, delete one
 * with its x, and move the whole set between browsers with Export and Import (a `.json` file).
 */
export function StencilsSection({ controller }: { controller: EditorController }) {
  const stencils = useStore(controller.store, (s) => s.stencils);
  const selected = useStore(controller.store, (s) => s.selectionCount);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const headingId = useId();

  /** The form is gone after it; focus goes back to the button that opened it, not to the page. */
  const backToButton = () => requestAnimationFrame(() => document.getElementById('save-stencil-button')?.focus());

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (await controller.saveStencil(name)) {
        setNaming(false);
        setName('');
        backToButton();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={headingId} className="border-t border-border p-2">
      <h3 id={headingId} className="flex items-center justify-between px-1 pb-1.5 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">
        Stencils
        <span className="font-mono normal-case tracking-normal">{stencils.length}</span>
      </h3>
      <div className="flex flex-wrap gap-1 pb-1.5">
        <Button
          variant="outline"
          className="px-2 text-small"
          disabled={selected === 0}
          title={selected === 0 ? 'Select shapes first' : 'Save the selected shapes as a stencil'}
          id="save-stencil-button"
          onClick={() => setNaming(true)}
        >
          Save selection
        </Button>
        <Button variant="ghost" className="px-2 text-small" onClick={() => void controller.importStencils()} title="Add the stencils from a .json file">
          Import
        </Button>
        <Button variant="ghost" className="px-2 text-small" disabled={stencils.length === 0} onClick={() => void controller.exportStencils()} title="Save all stencils to a .json file">
          Export
        </Button>
      </div>
      {naming && (
        <form
          className="flex items-center gap-1 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setNaming(false);
              backToButton();
            }
          }}
        >
          <Input autoFocus aria-label="Stencil name" placeholder="Stencil name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1" />
          <Button type="submit" variant="primary" className="px-2 text-small" disabled={busy || !name.trim()}>
            Save
          </Button>
        </form>
      )}
      {stencils.length === 0 ? (
        <p className="px-1 text-small text-text-muted">Select shapes, then Save selection to reuse them here.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-1.5" aria-label="Saved stencils">
          {stencils.map((s) => (
            <li key={s.id} className="group relative min-w-0">
              <Tile
                label={s.name}
                action={`Add stencil ${s.name}`}
                onClick={() => void controller.insertStencil(s.id).then(focusCanvas)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(STENCIL_DRAG_TYPE, s.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
              >
                {/* The preview is drawn in the light palette (as exports are), so it sits on white in both themes. */}
                {s.thumb ? (
                  <img src={iconImgSrc(s.thumb)} alt="" width={64} height={36} draggable={false} className="h-9 w-full rounded-control bg-white object-contain p-0.5" />
                ) : (
                  <Icon name="shapes" size={24} />
                )}
              </Tile>
              <IconButton
                label={`Delete stencil ${s.name}`}
                icon="close"
                className="absolute right-0 top-0 h-6 w-6 rounded-pill bg-raised opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                onClick={() => {
                  if (window.confirm(`Delete the stencil "${s.name}"?`)) void controller.deleteStencil(s.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
