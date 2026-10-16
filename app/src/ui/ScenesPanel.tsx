import { useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { readFlows } from '../anim/flows';
import { MAX_CAPTION, MAX_NAME, MAX_SCENES, MAX_DURATION, MIN_DURATION, SCENES_ATTR, parseScenes, serializeScenes, type Scene } from '../anim/scenes';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, IconButton, Input } from './controls';
import { Icon } from './Icon';

/** Connector label as plain text for a checkbox: labels may hold HTML, which React would print as text anyway, but tags are noise. */
const plain = (label: string) => label.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function toggled(list: string[], ref: string, on: boolean): string[] {
  return on ? (list.includes(ref) ? list : [...list, ref]) : list.filter((r) => r !== ref);
}

function DurationField({ value, onCommit }: { value: number | null; onCommit: (v: number | null) => void }) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() === '') onCommit(null);
    else if (Number.isFinite(n)) onCommit(Math.min(MAX_DURATION, Math.max(MIN_DURATION, n)));
    else setDraft(value === null ? '' : String(value));
  };
  return (
    <label className="flex items-center gap-1 text-small text-text-muted">
      Seconds
      <Input
        aria-label="Scene duration in seconds"
        type="number"
        min={MIN_DURATION}
        max={MAX_DURATION}
        placeholder="Manual"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="w-20 font-mono"
      />
    </label>
  );
}

function SceneRow({
  scene,
  index,
  last,
  layers,
  edges,
  onChange,
  onMove,
  onRemove,
}: {
  scene: Scene;
  index: number;
  last: boolean;
  layers: { id: string; name: string }[];
  edges: { id: string; name: string; flows: string[] }[];
  onChange: (s: Scene) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(scene.name);
  const check = (kind: 'flows' | 'layers', ref: string, label: string, indent = false) => (
    <label key={`${kind}:${ref}`} className={`flex min-h-6 items-center gap-1 text-small text-text pointer-coarse:min-h-11 ${indent ? 'pl-5' : ''}`}>
      <input type="checkbox" checked={scene[kind].includes(ref)} onChange={(e) => onChange({ ...scene, [kind]: toggled(scene[kind], ref, e.target.checked) })} className="size-4 accent-accent" />
      <span className="truncate">{label}</span>
    </label>
  );
  return (
    <li className="rounded-field border border-border p-1" data-testid="scene-row">
      <div className="flex items-center gap-0.5">
        <span className="w-5 text-center font-mono text-small text-text-muted">{index + 1}</span>
        <Input
          aria-label="Scene name"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== scene.name && onChange({ ...scene, name })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="min-w-16 flex-1"
        />
        <IconButton label={`Move scene ${index + 1} up`} icon="chevron-up" disabled={index === 0} onClick={() => onMove(-1)} />
        <IconButton label={`Move scene ${index + 1} down`} icon="chevron-down" disabled={last} onClick={() => onMove(1)} />
        <IconButton variant="danger" label={`Delete scene ${index + 1}`} icon="trash" onClick={onRemove} />
      </div>
      <div className="px-1 pt-1">
        <label className="block text-small text-text-muted">
          Caption
          <textarea
            aria-label="Scene caption"
            placeholder="What you say on this step (shown under the controls)"
            maxLength={MAX_CAPTION}
            defaultValue={scene.caption ?? ''}
            rows={2}
            onBlur={(e) => e.target.value.trim() !== (scene.caption ?? '') && onChange({ ...scene, caption: e.target.value.trim() || undefined })}
            className="mt-0.5 w-full resize-y rounded-field border border-border-strong bg-panel p-1 text-body text-text placeholder:text-text-muted"
          />
        </label>
      </div>
      <div className="px-1 pt-1">
        <DurationField key={String(scene.duration)} value={scene.duration} onCommit={(duration) => onChange({ ...scene, duration })} />
      </div>
      <details className="px-1 pt-1">
        <summary className="cursor-pointer text-small text-text-muted">
          Shows {scene.flows.length + scene.layers.length === 0 ? 'everything' : `${scene.layers.length} layers, ${scene.flows.length} connectors`}
        </summary>
        <fieldset className="mt-1">
          <legend className="text-small font-medium text-text">Layers</legend>
          {layers.map((l) => check('layers', l.id, l.name))}
        </fieldset>
        <fieldset className="mt-1">
          <legend className="text-small font-medium text-text">Connectors with flows</legend>
          {edges.length === 0 && <p className="text-small text-text-muted">No connector has a flow yet.</p>}
          {edges.map((e) => [
            check('flows', e.id, e.name),
            ...(e.flows.length > 1 ? e.flows.map((f) => check('flows', `${e.id}:${f}`, `Flow ${f}`, true)) : []),
          ])}
        </fieldset>
      </details>
    </li>
  );
}

/** Scenes for presentation mode: which layers and connectors each one shows, how long it stays, and the order. Saved with the diagram. */
export function ScenesPanel({ engine, controller, onPresent }: { engine: DiagramEngine; controller: EditorController; onPresent?: () => void }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const scenes = useMemo(() => {
    void revision;
    return parseScenes(engine.documentAttr(SCENES_ATTR));
  }, [engine, revision]);
  const layers = useMemo(() => {
    void revision;
    return engine.listLayers();
  }, [engine, revision]);
  const edges = useMemo(() => {
    void revision;
    return engine
      .getCells()
      .filter((c) => c.kind === 'edge' && !c.free)
      .map((c) => ({ id: c.id, name: plain(c.label) || `Connector ${c.id}`, flows: readFlows(c.attrs).map((f) => f.id) }))
      .filter((c) => c.flows.length > 0);
  }, [engine, revision]);

  const commit = (next: Scene[]) => engine.setDocumentAttr(SCENES_ATTR, serializeScenes(next));
  const replace = (i: number, s: Scene) => commit(scenes.map((o, k) => (k === i ? s : o)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...scenes];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    commit(next);
  };

  return (
    <div data-panel="Scenes" className="min-h-0 w-full space-y-2 overflow-auto bg-transparent p-2 text-text">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="sr-only">Scenes</h2>
        <Button variant="outline" onClick={() => commit([...scenes, { name: `Scene ${scenes.length + 1}`, flows: [], layers: [], duration: null }])} disabled={scenes.length >= MAX_SCENES} title="Add a scene">
          <Icon name="plus" size={14} />
          Add
        </Button>
        {onPresent && (
          <Button variant="primary" onClick={onPresent} title="Present full screen: arrow keys or Space step, Esc ends">
            <Icon name="play" size={14} />
            Present
          </Button>
        )}
      </div>
      {scenes.length === 0 && <p className="px-1 text-small text-text-muted">No scenes. Presenting then shows the whole animation on one screen.</p>}
      <ul className="space-y-1">
        {scenes.map((s, i) => (
          <SceneRow
            key={`${i}:${JSON.stringify(s)}`}
            scene={s}
            index={i}
            last={i === scenes.length - 1}
            layers={layers}
            edges={edges}
            onChange={(n) => replace(i, n)}
            onMove={(d) => move(i, d)}
            onRemove={() => commit(scenes.filter((_, k) => k !== i))}
          />
        ))}
      </ul>
      <p className="px-1 text-small text-text-muted">A scene with no layers or connectors ticked shows everything. Ticking both shows the union.</p>
    </div>
  );
}
