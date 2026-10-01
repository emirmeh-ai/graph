import { useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { DiagramEngine, LayerInfo } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, IconButton, Select } from './controls';
import { Icon } from './Icon';
import { shouldCommit } from './properties';
import { composing } from './scheduleKeys';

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
      className="min-h-6 min-w-16 flex-1 rounded-control border border-transparent bg-transparent px-1 py-0.5 text-body text-text hover:border-border-strong pointer-coarse:min-h-11"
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
    // The active layer carries accent-soft plus an accent outline (never a fill alone); the radio keeps the semantics.
    <li className={`flex items-center gap-0.5 rounded-field px-1 ${active ? 'bg-accent-soft text-accent-text ring-1 ring-inset ring-accent-text' : 'text-text'}`}>
      <label className="flex min-h-6 min-w-6 shrink-0 items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        <input
          type="radio"
          name="active-layer"
          aria-label={`Draw on ${layer.name}`}
          title={layer.locked || !layer.visible ? 'Unlock and show the layer to draw on it' : 'New shapes go on this layer'}
          checked={active}
          disabled={layer.locked || !layer.visible}
          onChange={() => controller.setActiveLayer(layer.id)}
          className="h-4 w-4 accent-accent"
        />
      </label>
      {/* The labels name the action, and the icon shows the current state, so there is no aria-pressed to contradict them. */}
      <IconButton
        label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
        title={layer.visible ? 'Hide layer' : 'Show layer'}
        icon={layer.visible ? 'eye' : 'eye-off'}
        onClick={() => engine.setLayerVisible(layer.id, !layer.visible)}
      />
      <IconButton
        label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
        title={layer.locked ? 'Unlock layer' : 'Lock layer'}
        icon={layer.locked ? 'lock' : 'unlock'}
        onClick={() => engine.setLayerLocked(layer.id, !layer.locked)}
      />
      <NameField key={`${layer.id}:${layer.name}`} name={layer.name} onCommit={(v) => engine.renameLayer(layer.id, v)} />
      <IconButton
        variant="danger"
        label={`Delete ${layer.name}`}
        title="Delete layer (it must be empty)"
        icon="trash"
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
    <aside aria-label="Layers" className="min-h-0 w-full space-y-2 overflow-auto bg-raised p-2 text-text">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-title font-semibold">Layers</h2>
        <Button variant="outline" onClick={() => controller.addLayer()} title="Add a layer">
          <Icon name="plus" size={14} />
          Add
        </Button>
      </div>
      <ul className="space-y-0.5">
        {[...layers].reverse().map((layer) => (
          <LayerRow key={layer.id} layer={layer} active={layer.id === activeId} engine={engine} controller={controller} />
        ))}
      </ul>
      <label className="block px-1 text-small text-text-muted">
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
      {selectionCount === 0 && <p className="px-1 text-small text-text-muted">Select shapes on the canvas to move them to another layer.</p>}
    </aside>
  );
}
