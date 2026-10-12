import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import type { CellInfo, DiagramEngine } from '../engine/DiagramEngine';
import { blastRadius, type BlastMode } from '../review/blast';
import { compareDiagrams, type Change } from '../review/diff';
import { reviewToCsv, reviewToMarkdown } from '../review/export';
import { runReview } from '../review/run';
import { LENSES, type Finding, type Lens, type Level } from '../review/types';
import type { Baseline, EditorController } from '../state/editor';
import { Button, Select } from './controls';
import { focusCanvas } from './focusCanvas';
import { SegmentedTabs, tabId, tabPanelId } from './SegmentedTabs';

type TabId = 'overview' | Lens;

const SEVERITY_TEXT: Record<Level, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const SEVERITY_CLASS: Record<Level, string> = {
  high: 'text-danger ring-danger',
  medium: 'text-warning-text ring-warning',
  low: 'text-text-muted ring-border-strong',
};

const MODES: { id: BlastMode; label: string }[] = [
  { id: 'downstream', label: 'Downstream' },
  { id: 'upstream', label: 'Upstream' },
  { id: 'both', label: 'Both' },
];

function Chip({ level, prefix }: { level: Level; prefix: string }) {
  // The word is always there, so the level never depends on the colour.
  return <span className={`rounded-pill px-2 text-micro font-semibold uppercase tracking-[0.04em] ring-1 ring-inset ${SEVERITY_CLASS[level]}`}>{`${prefix} ${SEVERITY_TEXT[level]}`}</span>;
}

function FindingCard({ f, onFocus }: { f: Finding; onFocus: (f: Finding) => void }) {
  return (
    <li className="rounded-card border border-border bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip level={f.severity} prefix="Severity" />
        <Chip level={f.confidence} prefix="Confidence" />
      </div>
      <h3 className="mt-2 text-body font-semibold text-text">{f.title}</h3>
      <p className="mt-1 text-body text-text">{f.detail}</p>
      <p className="mt-1 text-body text-text-muted">
        <span className="font-medium">Investigate:</span> {f.investigate}
      </p>
      <details className="mt-1 text-small text-text-muted">
        <summary className="cursor-pointer">Evidence</summary>
        <ul className="mt-1 list-disc pl-5">
          {f.evidence.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      </details>
      <Button variant="outline" className="mt-2" onClick={() => onFocus(f)} title="Select the devices and links this finding is about">
        Focus affected
      </Button>
    </li>
  );
}

/** The design check: findings by lens, what the check could not see, and where a failure would reach. */
export function ReviewPanel({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  // `revision` is the change signal for the engine's contents, so it is a dependency although not read.
  const live = useMemo(() => engine.getCells(), [engine, revision]);
  void revision;
  // Deferred so a drag stays smooth while the panel is open: the check catches up between frames.
  const cells = useDeferredValue(live);
  const result = useMemo(() => runReview(cells), [cells]);
  const names = result.names;

  const [tab, setTab] = useState<TabId>('overview');
  const [mode, setMode] = useState<BlastMode>('downstream');
  const [ignoreDirection, setIgnoreDirection] = useState(false);
  const [blast, setBlast] = useState<{ from: string[]; reached: [string, number][] } | null>(null);
  const base = useId();
  const radioName = useId();
  const compareId = useId();
  const [baseline, setBaseline] = useState<(Baseline & { page: number; pageCells: CellInfo[] }) | null>(null);
  const diff = useMemo(() => (baseline ? compareDiagrams(baseline.pageCells, cells) : null), [baseline, cells]);

  // A result describes the diagram it was computed from; after an edit it would show stale or deleted devices.
  useEffect(() => setBlast(null), [cells]);

  const byLens = (lens: Lens) => result.findings.filter((f) => f.lens === lens);
  const count = (l: Level) => result.findings.filter((f) => f.severity === l).length;
  const tabs = [{ id: 'overview', label: 'Overview' }, ...LENSES.map((l) => ({ id: l.id, label: `${l.label} (${byLens(l.id).length})`, ariaLabel: l.label }))];
  // Selecting from a button must leave focus on the canvas, or Delete would be ignored (see focusCanvas).
  const selectOnCanvas = (ids: string[]) => {
    engine.select(ids);
    focusCanvas();
  };
  const focus = (f: Finding) => selectOnCanvas(f.cellIds);

  const analyse = () => {
    const r = blastRadius(cells, selectedIds, mode, ignoreDirection);
    setBlast({ from: selectedIds, reached: [...r.reached].sort((a, b) => a[1] - b[1] || (names.get(a[0]) ?? '').localeCompare(names.get(b[0]) ?? '')) });
  };

  const shown = tab === 'overview' ? result.findings.slice(0, 3) : byLens(tab);

  return (
    <div className="flex flex-col gap-2 p-3">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-body font-semibold text-text">
          Design check
        </h2>
        <span className="text-small text-text-muted">
          {result.stats.devices} devices, {result.stats.links} links
        </span>
        <Button variant="outline" className="ml-auto" onClick={() => controller.exportReview('md', reviewToMarkdown(result, controller.store.getState().fileName, baseline && diff ? { baselineName: baseline.name, diff } : undefined))} title="Save the findings, and the comparison when one is shown, as a Markdown report">
          Export Markdown
        </Button>
        <Button variant="outline" disabled={result.findings.length === 0} onClick={() => controller.exportReview('csv', reviewToCsv(result))} title="Save one row per finding as CSV">
          Export CSV
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            controller.toggleReview(false);
            // The card is gone with this button; put focus back on the control that opened it.
            requestAnimationFrame(() => document.querySelector<HTMLElement>('button[aria-label="Design check"], button[title="Design check"]')?.focus());
          }}
        >
          Close
        </Button>
      </header>

      <SegmentedTabs tabs={tabs} value={tab} onChange={(t) => setTab(t as TabId)} base={base} label="Design check lenses" />

      <div id={tabPanelId(base, tab)} role="tabpanel" aria-labelledby={tabId(base, tab)} className="flex flex-col gap-2">
        {tab === 'overview' && (
          <p className="text-body text-text">
            {result.findings.length === 0
              ? 'Nothing to report. That only means the rules found nothing in what is drawn.'
              : `${result.findings.length} findings: ${count('high')} high, ${count('medium')} medium, ${count('low')} low severity.${result.findings.length > 3 ? ' The three most important are below.' : ''}`}
          </p>
        )}
        {tab !== 'overview' && shown.length === 0 && <p className="text-body text-text-muted">No findings in this lens.</p>}
        {shown.length > 0 && (
          <ul className="flex flex-col gap-2">
            {shown.map((f) => (
              <FindingCard key={f.id} f={f} onFocus={focus} />
            ))}
          </ul>
        )}
      </div>

      <section aria-labelledby={compareId} className="rounded-card border border-border p-3">
        <h3 id={compareId} className="text-body font-semibold text-text">
          Compare
        </h3>
        <p className="text-small text-text-muted">Pick an earlier or proposed diagram file. It is read in memory; your open diagram and its autosave are not touched.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              const picked = await controller.readBaseline();
              if (picked) setBaseline({ ...picked, page: 0, pageCells: picked.cells });
            }}
          >
            {baseline ? 'Pick another file' : 'Compare with a file'}
          </Button>
          {baseline && (
            <>
              <span className="text-small text-text-muted">Baseline: {baseline.name}</span>
              {baseline.pageNames.length > 1 && (
                <label className="flex items-center gap-1 text-small text-text">
                  Page
                  <Select value={baseline.page} onChange={(e) => setBaseline({ ...baseline, page: Number(e.target.value), pageCells: baseline.cellsOf(Number(e.target.value)) })}>
                    {baseline.pageNames.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <Button variant="outline" onClick={() => setBaseline(null)}>
                Stop comparing
              </Button>
            </>
          )}
        </div>
        {diff && (
          <p role="status" className="mt-2 text-body text-text">
            {diff.added.length} added, {diff.removed.length} removed, {diff.changed.length} changed; {diff.newFindings.length} new and {diff.resolvedFindings.length} resolved findings.
          </p>
        )}
        {diff && <DiffView diff={diff} onFocus={selectOnCanvas} />}
      </section>

      <details className="rounded-card border border-border p-3 text-small text-text-muted" open>
        <summary className="cursor-pointer font-medium text-text">Evidence limitations</summary>
        <ul className="mt-1 list-disc pl-5">
          {result.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>

      <section aria-label="Blast radius" className="rounded-card border border-border p-3">
        <h3 className="text-body font-semibold text-text">Blast radius</h3>
        <p className="text-small text-text-muted">Select devices or links on the canvas, then see what a failure there could reach.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <fieldset className="flex items-center gap-3">
            <legend className="sr-only">Direction</legend>
            {MODES.map((m) => (
              <label key={m.id} className="flex items-center gap-1 text-small text-text">
                <input type="radio" name={radioName} checked={mode === m.id} onChange={() => setMode(m.id)} />
                {m.label}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-1 text-small text-text">
            <input type="checkbox" checked={ignoreDirection} onChange={(e) => setIgnoreDirection(e.target.checked)} />
            Ignore link direction
          </label>
          <Button variant="outline" disabled={selectedIds.length === 0} onClick={analyse}>
            Analyse
          </Button>
        </div>
        {selectedIds.length === 0 && <p className="mt-1 text-small text-text-muted">Nothing selected.</p>}
        <div className="mt-2 text-body text-text" aria-live="polite">
          {blast &&
            (blast.reached.length === 0 ? (
              <p>Nothing else is reached from the selection in this direction.</p>
            ) : (
              <>
                <p>
                  {blast.reached.length} {blast.reached.length === 1 ? 'device is' : 'devices are'} reached.
                </p>
                <ul className="mt-1 max-h-32 list-disc overflow-auto pl-5 text-small">
                  {blast.reached.map(([id, hops]) => (
                    <li key={id}>
                      {names.get(id) ?? id} <span className="text-text-muted">({hops} {hops === 1 ? 'link' : 'links'} away)</span>
                    </li>
                  ))}
                </ul>
                <Button variant="outline" className="mt-2" onClick={() => selectOnCanvas([...blast.from, ...blast.reached.map(([id]) => id)])}>
                  Select what is reached
                </Button>
              </>
            ))}
        </div>
      </section>
    </div>
  );
}

function ChangeList({ title, items, onFocus, canFocus }: { title: string; items: Change[]; onFocus: (ids: string[]) => void; canFocus: boolean }) {
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <h4 className="text-small font-semibold text-text">
        {title} ({items.length})
      </h4>
      <ul className="max-h-32 list-disc overflow-auto pl-5 text-small text-text">
        {items.map((c) => (
          <li key={`${c.kind}-${c.id}`}>
            {c.kind === 'link' ? 'Link' : 'Device'} {c.name}
            {c.what.length > 0 && <span className="text-text-muted">: {c.what.join('; ')}</span>}{' '}
            {canFocus && (
              <button type="button" className="underline" aria-label={`Focus ${c.name}`} onClick={() => onFocus([c.id])}>
                Focus
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DiffView({ diff, onFocus }: { diff: ReturnType<typeof compareDiagrams>; onFocus: (ids: string[]) => void }) {
  const none = !diff.added.length && !diff.removed.length && !diff.changed.length;
  return (
    <div className="mt-2 text-body text-text">
      {none ? <p>No differences in devices or links.</p> : null}
      <ChangeList title="Added" items={diff.added} onFocus={onFocus} canFocus />
      <ChangeList title="Changed" items={diff.changed} onFocus={onFocus} canFocus />
      {/* A removed item exists only in the baseline, so there is nothing on the canvas to focus. */}
      <ChangeList title="Removed" items={diff.removed} onFocus={onFocus} canFocus={false} />
      {diff.newFindings.length > 0 && (
        <div className="mt-2">
          <h4 className="text-small font-semibold text-text">New findings ({diff.newFindings.length})</h4>
          <ul className="list-disc pl-5 text-small">
            {diff.newFindings.map((f) => (
              <li key={f.id}>{f.title}</li>
            ))}
          </ul>
        </div>
      )}
      {diff.resolvedFindings.length > 0 && (
        <div className="mt-2">
          <h4 className="text-small font-semibold text-text">Resolved findings ({diff.resolvedFindings.length})</h4>
          <ul className="list-disc pl-5 text-small">
            {diff.resolvedFindings.map((f) => (
              <li key={f.id}>{f.title}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
