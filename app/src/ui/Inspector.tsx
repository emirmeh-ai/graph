import type { KeyboardEvent } from 'react';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { LayersPanel } from './LayersPanel';
import { PropertiesPanel } from './PropertiesPanel';

export type InspectorTab = 'design' | 'layers';

const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'design', label: 'Design' },
  { id: 'layers', label: 'Layers' },
];

/** The segmented tab track. Cable schedule is not a tab: it is a wide table and lives in its own card above the status pill. */
function SegmentedTabs({ tab, onTab }: { tab: InspectorTab; onTab: (t: InspectorTab) => void }) {
  const move = (e: KeyboardEvent, dir: number) => {
    e.preventDefault();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + dir + TABS.length) % TABS.length]!.id;
    onTab(next);
    requestAnimationFrame(() => document.getElementById(`inspector-tab-${next}`)?.focus());
  };
  return (
    <div role="tablist" aria-label="Inspector" className="m-2 mb-0 flex shrink-0 gap-0.5 rounded-field bg-panel p-0.5">
      {TABS.map((t) => (
        <button
          key={t.id}
          id={`inspector-tab-${t.id}`}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          aria-controls="inspector-tabpanel"
          tabIndex={tab === t.id ? 0 : -1}
          onClick={() => onTab(t.id)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') move(e, 1);
            else if (e.key === 'ArrowLeft') move(e, -1);
          }}
          className={`min-h-7 flex-1 rounded-control px-2 text-body font-medium transition-colors duration-150 motion-reduce:transition-none pointer-coarse:min-h-11 ${
            tab === t.id ? 'bg-raised text-text shadow-sm ring-1 ring-inset ring-border' : 'text-text-muted hover:text-text'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Contents of the right inspector card: segmented tabs over the current panels. The panels keep their own props and markup; the
 * wrapper flattens their old column chrome (width, border, background) so they sit inside the card.
 */
export function InspectorBody({ engine, controller, tab, onTab }: { engine: DiagramEngine; controller: EditorController; tab: InspectorTab; onTab: (t: InspectorTab) => void }) {
  return (
    <>
      <SegmentedTabs tab={tab} onTab={onTab} />
      <div
        id="inspector-tabpanel"
        role="tabpanel"
        aria-labelledby={`inspector-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto [&_aside]:max-h-none [&_aside]:w-full [&_aside]:border-0 [&_aside]:bg-transparent"
      >
        {tab === 'design' ? <PropertiesPanel engine={engine} controller={controller} /> : <LayersPanel engine={engine} controller={controller} />}
      </div>
    </>
  );
}
