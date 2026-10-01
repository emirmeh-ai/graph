import { useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine, LayerInfo } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, IconButton, Select } from './controls';
import { shouldCommit } from './properties';
import { composing } from './scheduleKeys';

const svg = { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const EyeIcon = () => (
  <svg {...svg}>
    <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
    <circle cx="8" cy="8" r="2" />
  </svg>
);
const EyeOffIcon = () => (
  <svg {...svg}>
    <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
    <path d="M2 14L14 2" />
  </svg>
);
const LockIcon = ({ open }: { open: boolean }) => (
  <svg {...svg}>
    <rect x="3" y="7" width="10" height="7" rx="1" />
    <path d={open ? 'M5 7V5a3 3 0 0 1 6 0' : 'M5 7V5a3 3 0 0 1 6 0v2'} />
  </svg>
);
const TrashIcon = () => (
  <svg {...svg}>
    <path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10" />
  </svg>
);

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
      className="min-h-6 min-w-16 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm hover:border-slate-300 dark:hover:border-slate-600"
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
      {/* The labels name the action, and the icon shows the current state, so there is no aria-pressed to contradict them. */}
      <IconButton
        label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
        title={layer.visible ? 'Hide layer' : 'Show layer'}
        icon={layer.visible ? <EyeIcon /> : <EyeOffIcon />}
        onClick={() => engine.setLayerVisible(layer.id, !layer.visible)}
      />
      <IconButton
        label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
        title={layer.locked ? 'Unlock layer' : 'Lock layer'}
        icon={<LockIcon open={!layer.locked} />}
        onClick={() => engine.setLayerLocked(layer.id, !layer.locked)}
      />
      <NameField key={`${layer.id}:${layer.name}`} name={layer.name} onCommit={(v) => engine.renameLayer(layer.id, v)} />
      <IconButton
        variant="danger"
        label={`Delete ${layer.name}`}
        title="Delete layer (it must be empty)"
        icon={<TrashIcon />}
        onClick={() => window.confirm(`Delete layer "${layer.name}"? A layer that still holds shapes cannot be deleted.`) && controller.removeLayer(layer.id)}
      />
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
        <Button onClick={() => controller.addLayer()} title="Add a layer">
          + Add
        </Button>
      </div>
      <ul className="space-y-1">
        {[...layers].reverse().map((layer) => (
          <LayerRow key={layer.id} layer={layer} active={layer.id === activeId} engine={engine} controller={controller} />
        ))}
      </ul>
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Move selection to
        <Select
          aria-label="Move selection to layer"
          value=""
          disabled={selectionCount === 0}
          onChange={(e) => e.target.value && controller.moveSelectionToLayer(e.target.value)}
          className="w-full"
        >
          <option value="">Choose layer…</option>
          {layers.map((l) => (
            <option key={l.id} value={l.id} disabled={l.locked || !l.visible}>
              {l.name}
            </option>
          ))}
        </Select>
      </label>
    </aside>
  );
}
