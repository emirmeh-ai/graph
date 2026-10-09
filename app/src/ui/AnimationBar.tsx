import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { TimelineClock } from '../anim/clock';
import { LEGACY_FLOW_ID, MAX_FLOWS_PER_EDGE, legacyClear, migrateLegacyChange, readFlows, removeFlowChange, setFlowChange, type Flow, type FlowDirection, type FlowStyle } from '../anim/flows';
import { MODE_ATTR, type AnimationOverlay, type FlowMode } from '../anim/overlay';
import { FLOW_PALETTE } from '../anim/palette';
import { effectiveFlowRate } from '../anim/rate';
import { speedOf } from '../engine/linkSpeed';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { Button, Input, Select } from './controls';
import { SegmentedTabs, tabId, tabPanelId } from './SegmentedTabs';
import { newFlowFor } from './properties';

/** Length of the scrub bar in seconds; the clock itself is not limited. */
const SCRUB_SECONDS = 60;

/** Range slider skin from semantic tokens only: a border-strong track (>= 3:1 on the card) and an accent-text thumb (accent itself is 2.93:1 on dark raised), in both themes. */
const SLIDER_TRACK =
  '[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-pill [&::-webkit-slider-runnable-track]:bg-border-strong [&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-pill [&::-moz-range-track]:bg-border-strong';
const SLIDER_THUMB =
  '[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-raised [&::-webkit-slider-thumb]:bg-accent-text [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-raised [&::-moz-range-thumb]:bg-accent-text';

export interface AnimationSession {
  clock: TimelineClock;
  overlay: AnimationOverlay;
}

function Transport({ anim }: { anim: AnimationSession }) {
  const { clock, overlay } = anim;
  const [playing, setPlaying] = useState(clock.playing);
  const [time, setTime] = useState(clock.time);
  const shown = useRef(0);

  useEffect(() => {
    overlay.onFrame = (t) => {
      // The bar updates about 10 times a second; the animation itself runs every frame.
      if (Math.abs(t - shown.current) >= 0.1) {
        shown.current = t;
        setTime(t);
      }
    };
    return () => {
      overlay.onFrame = undefined;
    };
  }, [overlay]);

  // The clock can also be driven from outside the bar, so the label follows the clock itself.
  useEffect(() => clock.subscribe(() => setPlaying(clock.playing)), [clock]);

  const toggle = () => (clock.playing ? clock.pause() : clock.play());
  const seek = (t: number) => {
    clock.seek(t);
    shown.current = t;
    setTime(t);
  };

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" onClick={toggle} aria-label={playing ? 'Pause animation' : 'Play animation'}>
        {playing ? 'Pause' : 'Play'}
      </Button>
      <Button variant="outline" onClick={() => seek(0)} aria-label="Rewind animation">
        Rewind
      </Button>
      <input
        type="range"
        aria-label="Animation time"
        min={0}
        max={SCRUB_SECONDS}
        step={0.1}
        value={Math.min(time, SCRUB_SECONDS)}
        onChange={(e) => seek(Number(e.target.value))}
        aria-valuetext={`${time.toFixed(1)} seconds`}
        className={`min-h-6 min-w-24 max-w-md flex-1 appearance-none bg-transparent accent-accent pointer-coarse:min-h-11 ${SLIDER_TRACK} ${SLIDER_THUMB}`}
      />
      <span className="w-14 font-mono text-small tabular-nums text-text-muted">{time.toFixed(1)} s</span>
    </div>
  );
}

function NumberField({ label, value, min, onCommit, disabled, describedBy }: { label: string; value: number; min: number; onCommit: (n: number) => void; disabled?: boolean; describedBy?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n >= min && (min > 0 ? n > 0 : true) && n !== value) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <label className="text-small text-text-muted">
      {label}{' '}
      <Input
        aria-label={label}
        aria-describedby={describedBy}
        disabled={disabled}
        type="number"
        value={draft}
        min={min}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="w-16 font-mono"
      />
    </label>
  );
}

const MATCH_TIP = 'Scales dot speed and spacing to the link speed. This is the nominal capacity of the link, not live traffic.';

function FlowRow({ edgeId, attrs, flow, engine }: { edgeId: string; attrs: Record<string, string>; flow: Flow; engine: DiagramEngine }) {
  const write = (patch: Partial<Flow>) =>
    engine.updateAttributes([
      flow.id === LEGACY_FLOW_ID ? migrateLegacyChange(edgeId, attrs, { ...flow, ...patch }) : setFlowChange(edgeId, { ...flow, ...patch }),
    ]);
  const remove = () =>
    engine.updateAttributes([flow.id === LEGACY_FLOW_ID ? { id: edgeId, attrs: legacyClear(attrs) } : removeFlowChange(edgeId, flow.id)]);
  const inPalette = FLOW_PALETTE.some((p) => p.hex === flow.color);
  const hintId = useId();
  const tipId = useId();
  const hasSpeed = speedOf(attrs).bps !== null;
  const rate = effectiveFlowRate(flow, attrs);
  // A flow that already follows a speed the edge no longer has can still be switched off.
  const canMatch = hasSpeed || flow.followLink;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="flow-row">
      <Select aria-label="Flow colour" value={flow.color} onChange={(e) => write({ color: e.target.value })}>
        {FLOW_PALETTE.map((p) => (
          <option key={p.hex} value={p.hex}>
            {p.name}
          </option>
        ))}
        {!inPalette && <option value={flow.color}>{flow.color}</option>}
      </Select>
      <label className="inline-flex min-h-7 items-center gap-1 text-small text-text-muted pointer-coarse:min-h-11" title={MATCH_TIP}>
        <input
          type="checkbox"
          checked={flow.followLink}
          disabled={!canMatch}
          aria-describedby={`${tipId}${hasSpeed ? '' : ` ${hintId}`}`}
          onChange={(e) => write({ followLink: e.target.checked })}
          className="size-4 accent-accent pointer-coarse:size-6"
        />
        Match link speed
      </label>
      <span id={tipId} className="sr-only">
        {MATCH_TIP}
      </span>
      {!hasSpeed && (
        <span id={hintId} className="text-small text-text-muted">
          Set a link speed on this connector to match it.
        </span>
      )}
      <NumberField
        label="Speed"
        value={rate.followed ? Math.round(rate.speed) : flow.speed}
        min={1}
        disabled={rate.followed}
        describedBy={rate.followed ? tipId : undefined}
        onCommit={(speed) => write({ speed })}
      />
      <Select aria-label="Flow direction" value={flow.direction} onChange={(e) => write({ direction: e.target.value as FlowDirection })}>
        <option value="forward">Forward</option>
        <option value="reverse">Reverse</option>
        <option value="both">Both</option>
      </Select>
      <Select aria-label="Flow style" value={flow.style} onChange={(e) => write({ style: e.target.value as FlowStyle })}>
        <option value="particle">Particles</option>
        <option value="dash">Dashes</option>
      </Select>
      <NumberField label="Start (s)" value={flow.offset} min={0} onCommit={(offset) => write({ offset })} />
      <Button variant="outline" onClick={remove}>
        Remove
      </Button>
    </div>
  );
}

function FlowEditor({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  const edge = useMemo(() => {
    void revision;
    if (selectedIds.length !== 1) return null;
    return engine.getCells().find((c) => c.id === selectedIds[0] && c.kind === 'edge' && !c.free) ?? null;
  }, [engine, revision, selectedIds]);

  if (!edge) return <div className="text-small text-text-muted">Select one connector to edit its flows.</div>;
  const flows = readFlows(edge.attrs);
  return (
    <div className="flex flex-col gap-1">
      {flows.map((f) => (
        <FlowRow key={`${edge.id}:${f.id}:${JSON.stringify(f)}`} edgeId={edge.id} attrs={edge.attrs} flow={f} engine={engine} />
      ))}
      <div>
        <Button
          variant="outline"
          disabled={flows.length >= MAX_FLOWS_PER_EDGE}
          onClick={() => engine.updateAttributes([setFlowChange(edge.id, newFlowFor(edge.attrs))])}
        >
          Add flow
        </Button>
      </div>
    </div>
  );
}

/** Continuous (every flow plays at once) or Causal (waves cross the diagram in order). Saved with the diagram. */
function ModeSwitch({ engine }: { engine: DiagramEngine }) {
  const base = useId();
  const read = (): FlowMode => (engine.documentAttr?.(MODE_ATTR) === 'causal' ? 'causal' : 'continuous');
  const [mode, setMode] = useState<FlowMode>(read);
  // The mode is part of the document: a load, an undo or a redo can change it from outside this control.
  useEffect(() => {
    setMode(read());
    return engine.subscribe?.((e) => (e.type === 'change' || e.type === 'load') && setMode(read()));
  }, [engine]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-small text-text-muted">Flow</span>
      <SegmentedTabs
        base={base}
        label="Flow mode"
        value={mode}
        tabs={[
          { id: 'continuous', label: 'Continuous', ariaLabel: 'Continuous: every connection flows at once' },
          { id: 'causal', label: 'Causal', ariaLabel: 'Causal: data ripples through in order' },
        ]}
        onChange={(id) => engine.setDocumentAttr(MODE_ATTR, id === 'causal' ? 'causal' : null)}
      />
      <span role="tabpanel" id={tabPanelId(base, mode)} aria-labelledby={tabId(base, mode)} className="text-small text-text-muted">
        {mode === 'causal' ? 'Waves cross the diagram in order, then repeat.' : 'Every connection flows at once.'}
      </span>
    </div>
  );
}

export function AnimationBar({ engine, controller, anim }: { engine: DiagramEngine; controller: EditorController; anim: AnimationSession }) {
  return (
    <div className="flex flex-col gap-2 border-t border-border bg-raised px-2 py-1 text-text" data-testid="animation-bar">
      <Transport anim={anim} />
      <ModeSwitch engine={engine} />
      <FlowEditor engine={engine} controller={controller} />
    </div>
  );
}
