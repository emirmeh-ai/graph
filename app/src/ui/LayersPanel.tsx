import { useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine, LayerInfo } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { shouldCommit } from './properties';
import { composing } from './scheduleKeys';

const iconButton =
  'rounded px-1 text-xs hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-slate-700';

/** Commits on blur or Enter, reverts on Escape, like the properties fields: one rename is one undo step. */
function NameField({ name, onCommit }: { name: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(name);
  const cancelled = useRef(false);
  return (
    <input
      aria-label="Layer name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (shouldCommit(draft, name, cancelled.current)) onCommit(draft);
        cancelled.current = false;
      }}
      onKeyDown={(e) => {
        if (composing({ isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return; // the IME owns Enter/Escape
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          setDraft(name);
          e.currentTarget.blur();
        }
      }}
      className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm hover:border-slate-300 dark:hover:border-slate-600"
    />
  );
}

function LayerRow({
  layer,
  active,
  engine,
  controller,
}: {
  layer: LayerInfo;
  active: boolean;
  engine: DiagramEngine;
  controller: EditorController;
}) {
  return (
    <li className="flex items-center gap-1">
      <input
        type="radio"
        name="active-layer"
        aria-label={`Draw on ${layer.name}`}
        title={layer.locked || !layer.visible ? 'Unlock and show the layer to draw on it' : 'New shapes go on this layer'}
        checked={active}
        disabled={layer.locked || !layer.visible}
        onChange={() => controller.setActiveLayer(layer.id)}
      />
      <button
        type="button"
        className={iconButton}
        aria-pressed={layer.visible}
        aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
        title={layer.visible ? 'Hide layer' : 'Show layer'}
        onClick={() => engine.setLayerVisible(layer.id, !layer.visible)}
      >
        {layer.visible ? 'Show' : 'Hidden'}
      </button>
      <button
        type="button"
        className={iconButton}
        aria-pressed={layer.locked}
        aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
        title={layer.locked ? 'Unlock layer' : 'Lock layer'}
        onClick={() => engine.setLayerLocked(layer.id, !layer.locked)}
      >
        {layer.locked ? 'Locked' : 'Lock'}
      </button>
      <NameField key={`${layer.id}:${layer.name}`} name={layer.name} onCommit={(v) => engine.renameLayer(layer.id, v)} />
      <button
        type="button"
        className={iconButton}
        aria-label={`Delete ${layer.name}`}
        title="Delete layer (it must be empty)"
        onClick={() => controller.removeLayer(layer.id)}
      >
        Delete
      </button>
    </li>
  );
}

export function LayersPanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const activeId = useStore(controller.store, (s) => s.activeLayerId);
  const selectionCount = useStore(controller.store, (s) => s.selectionCount);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const layers = useMemo(() => engine.listLayers(), [engine, revision]);
  void revision;

  return (
    <aside
      aria-label="Layers"
      className="max-h-72 shrink-0 space-y-2 overflow-auto border-l border-t border-slate-300 bg-white p-3 dark:border-slate-600 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Layers</h2>
        <button type="button" className={iconButton} onClick={() => controller.addLayer()} title="Add a layer">
          + Add
        </button>
      </div>
      <ul className="space-y-1">
        {[...layers].reverse().map((layer) => (
          <LayerRow key={layer.id} layer={layer} active={layer.id === activeId} engine={engine} controller={controller} />
        ))}
      </ul>
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Move selection to
        <select
          aria-label="Move selection to layer"
          value=""
          disabled={selectionCount === 0}
          onChange={(e) => e.target.value && controller.moveSelectionToLayer(e.target.value)}
          className="w-full rounded border border-slate-300 bg-transparent px-1 py-0.5 text-sm disabled:opacity-40 dark:border-slate-600"
        >
          <option value="">Choose layer…</option>
          {layers.map((l) => (
            <option key={l.id} value={l.id} disabled={l.locked || !l.visible}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
    </aside>
  );
}
