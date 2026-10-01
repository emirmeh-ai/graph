import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AlignMode, ArrangeDirection, DistributeAxis, ConnectorType, DiagramEngine, EdgePreset, ShapeKind, Theme, Tool } from '../engine/DiagramEngine';
import { ICON_SIZE, type IconDef } from '../icons/types';
import { loadIcons } from '../icons';
import type { DrawioFile } from '@graph/drawio';
import { validateModelXml } from '../io/validateModel';
import { newDocument, openDocument, openImported, saveDocument, type OpenDocument } from '../io/document';
import { detectImporter, importerById, type ImportInput, type ImportKind } from '../interop/registry';
import { ALL, buildSchedule, scheduleToCsv, selectionScope, usableScope, type ScheduleRow, type ScheduleScope } from '../schedule/schedule';
import type { AutosaveStorage } from '../io/autosave';
import { MAX_IMPORT_BYTES, type FileAccess, type FileHandle } from '../io/files';

export interface EditorState {
  fileName: string;
  dirty: boolean;
  tool: Tool;
  theme: Theme;
  edgePreset: EdgePreset;
  /** Connector type for the selected edges and new edges; null = none. */
  connectorType: ConnectorType | null;
  lineJumps: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selectionCount: number;
  selectedIds: string[];
  /** The selection contains an avoid edge whose waypoints were set by hand (see unpinSelection). */
  hasPinnedSelection: boolean;
  /** Bumps on every edit and every load; views that read the diagram recompute when it changes. */
  revision: number;
  scheduleOpen: boolean;
  /** Which cables the schedule panel, its CSV and the PDF list. Back to all on open and new. */
  scheduleScope: ScheduleScope;
  /** An arrange is running (ELK is loading or laying out); the Arrange control is disabled meanwhile. */
  arranging: boolean;
  /** Layer that new shapes go into (mirrors the engine, which does not emit for it). */
  activeLayerId: string;
  /** Last user-visible message: a failure, or a note such as "Recovered from autosave". */
  notice: { kind: 'error' | 'info'; text: string } | null;
}

export type EditorStore = StoreApi<EditorState>;

export const UNTITLED = 'Untitled.drawio';

export { MAX_IMPORT_BYTES };
/** How many warnings the notice spells out; the rest are counted. */
const MAX_WARNINGS_SHOWN = 4;

export function createEditorStore(theme: Theme): EditorStore {
  return createStore<EditorState>(() => ({
    fileName: UNTITLED,
    dirty: false,
    tool: 'select',
    theme,
    edgePreset: 'orthogonal',
    connectorType: null,
    lineJumps: false,
    canUndo: false,
    canRedo: false,
    selectionCount: 0,
    selectedIds: [],
    hasPinnedSelection: false,
    revision: 0,
    scheduleOpen: false,
    scheduleScope: ALL,
    arranging: false,
    activeLayerId: '',
    notice: null,
  }));
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Wires the engine, the open document, file access and autosave to the store the UI reads. */
export class EditorController {
  private doc: OpenDocument;
  private handle?: FileHandle;
  private timer?: ReturnType<typeof setTimeout>;
  private unsubscribe: () => void;
  private importing = false;
  /** Counts loads and user edits (not router writes), so an import can tell the diagram changed under it. */
  private edits = 0;

  constructor(
    private readonly engine: DiagramEngine,
    private readonly files: FileAccess,
    private readonly autosave: AutosaveStorage,
    readonly store: EditorStore,
    private readonly autosaveDelayMs = 1000,
  ) {
    this.doc = newDocument(engine);
    engine.setTheme(store.getState().theme);
    this.set({ activeLayerId: engine.activeLayerId() });
    this.unsubscribe = engine.subscribe((e) => {
      if (e.type === 'change' && e.derived) {
        // Route waypoints follow from the geometry; recomputing them after a load is not a user edit.
        this.set({ revision: this.store.getState().revision + 1, hasPinnedSelection: engine.hasPinnedSelection() });
        // A full-tier route can land after the debounced save; save again so the autosave holds it.
        if (this.store.getState().dirty) this.scheduleAutosave();
      } else if (e.type === 'change') {
        this.edits++;
        this.set({ dirty: true, revision: this.store.getState().revision + 1, hasPinnedSelection: engine.hasPinnedSelection(), activeLayerId: engine.activeLayerId() });
        this.scheduleAutosave();
      } else if (e.type === 'refused') this.set({ notice: { kind: 'error', text: e.text } });
      else if (e.type === 'load') {
        this.edits++;
        this.set({ revision: this.store.getState().revision + 1, activeLayerId: engine.activeLayerId() });
      } else if (e.type === 'history') this.set({ canUndo: e.canUndo, canRedo: e.canRedo });
      else if (e.type === 'selection') this.set({ selectionCount: e.ids.length, selectedIds: e.ids, hasPinnedSelection: engine.hasPinnedSelection() });
    });
  }

  /** Restores the last autosave if there is one. */
  async restore(): Promise<void> {
    try {
      const rec = await this.autosave.read();
      if (!rec) return;
      this.doc = await openDocument(this.engine, rec.text);
      this.handle = undefined;
      this.set({
        fileName: rec.name,
        dirty: true,
        scheduleScope: ALL,
        notice: { kind: 'info', text: `Recovered "${rec.name}" from autosave. Save it to keep it.` },
      });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not restore autosave: ${message(e)}` } });
    }
  }

  newFile(): void {
    this.doc = newDocument(this.engine);
    this.handle = undefined;
    this.set({ fileName: UNTITLED, dirty: false, notice: null, scheduleScope: ALL });
    this.queueAutosaveNow();
  }

  async open(): Promise<void> {
    try {
      const picked = await this.files.open();
      if (!picked) return;
      this.doc = await openDocument(this.engine, picked.text);
      this.handle = picked.handle;
      this.set({ fileName: picked.name, dirty: false, notice: null, scheduleScope: ALL });
      this.queueAutosaveNow();
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not open file: ${message(e)}` } });
    }
  }

  /**
   * Picks a file and imports it (Mermaid, Terraform JSON, CDP/LLDP text or `.vsdx`, told apart by content, then extension).
   * The result opens as a new untitled document; see `runImport`.
   */
  async importFile(): Promise<void> {
    try {
      const picked = await this.files.openBinary();
      if (!picked) return;
      if (picked.bytes.byteLength > MAX_IMPORT_BYTES) {
        this.set({ notice: { kind: 'error', text: `Could not import ${picked.name}: the file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB.` } });
        return;
      }
      const head = new TextDecoder('latin1').decode(picked.bytes.subarray(0, 4096));
      const entry = detectImporter(picked.name, head);
      if (!entry) {
        this.set({ notice: { kind: 'error', text: `Could not import ${picked.name}: the format is not recognised. Use Mermaid, Terraform JSON, CDP/LLDP text or .vsdx.` } });
        return;
      }
      const input: ImportInput = entry.binary ? { name: picked.name, bytes: picked.bytes } : { name: picked.name, text: new TextDecoder().decode(picked.bytes) };
      await this.runImport(entry.id, input);
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not import file: ${message(e)}` } });
    }
  }

  /** Imports pasted text of a known kind (a Mermaid source, CDP/LLDP output). Same landing as `importFile`. */
  importText(kind: ImportKind, text: string, options?: Record<string, string>): Promise<void> {
    return this.runImport(kind, { name: 'pasted text', text, options });
  }

  /**
   * Runs an importer to completion first, then opens the result as a NEW untitled, unsaved document (dirty, no file handle),
   * so an import never merges into or silently replaces a saved file. Any failure leaves the open diagram untouched and
   * says why. Warnings from the importer come back as an info notice. One import at a time; if the diagram changed while it ran, it is dropped.
   */
  private async runImport(kind: ImportKind, input: ImportInput): Promise<void> {
    if (this.importing) {
      this.set({ notice: { kind: 'error', text: 'An import is already running. Wait for it to finish, then import again.' } });
      return;
    }
    this.importing = true;
    const edits = this.edits;
    try {
      const entry = importerById(kind);
      const out = await (await entry.load()).import(input);
      if (!out.pages.length) throw new Error('nothing was found to import');
      if (this.edits !== edits) {
        this.set({ notice: { kind: 'error', text: 'The diagram changed while importing, so the import was dropped. Try again.' } });
        return;
      }
      const file: DrawioFile = { fileAttrs: {}, pages: out.pages.map((p) => ({ name: p.name, modelXml: p.modelXml, modelAttrs: {} })) };
      for (const page of file.pages) validateModelXml(page.modelXml);
      // The engine's loader can still fail part-way; put the open diagram back so nothing is half-replaced.
      const snapshot = this.engine.serialize();
      let doc: OpenDocument;
      try {
        doc = openImported(this.engine, file);
      } catch (loadError) {
        try {
          this.engine.load(snapshot);
        } catch {
          // Restoring failed too: the original error is the one worth reporting.
        }
        throw loadError;
      }
      this.doc = doc;
      this.handle = undefined;
      this.engine.zoomFit();
      const shown = out.warnings.slice(0, MAX_WARNINGS_SHOWN).join(' ');
      const more = out.warnings.length > MAX_WARNINGS_SHOWN ? ` (+${out.warnings.length - MAX_WARNINGS_SHOWN} more)` : '';
      const head = `Imported ${entry.label} into a new untitled document. Save it to keep it.`;
      this.set({
        fileName: UNTITLED,
        dirty: true,
        scheduleScope: ALL,
        notice: { kind: 'info', text: out.warnings.length ? `${head} ${out.warnings.length} note${out.warnings.length === 1 ? '' : 's'}: ${shown}${more}` : head },
      });
      this.queueAutosaveNow();
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not import: ${message(e)}` } });
    } finally {
      this.importing = false;
    }
  }

  save(): Promise<void> {
    return this.write(this.handle);
  }

  saveAs(): Promise<void> {
    return this.write(undefined);
  }

  /** Writes the pending autosave immediately (call when the tab is hidden or closing). */
  async flushAutosave(): Promise<void> {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.writeAutosave();
  }

  /** SVG, PNG or a PDF (diagram page plus the cable schedule). Saved through a download. */
  async exportDiagram(kind: 'svg' | 'png' | 'pdf' | 'vsdx'): Promise<void> {
    const base = this.baseName();
    try {
      const diagram = this.engine.exportSvg();
      if (!diagram && kind !== 'pdf') {
        this.set({ notice: { kind: 'error', text: 'Nothing to export: the diagram is empty.' } });
        return;
      }
      if (kind === 'vsdx') {
        const { exportVsdx } = await import('../interop/vsdxExport');
        const { bytes, warnings } = await exportVsdx({ name: base, drawio: saveDocument(this.engine, this.doc), geometry: this.engine.modelGeometry(), activePage: this.doc.activeIndex });
        this.files.download(new Blob([bytes as BlobPart], { type: 'application/vnd.ms-visio.drawing' }), `${base}.vsdx`, 'application/vnd.ms-visio.drawing');
        if (warnings.length) this.set({ notice: { kind: 'info', text: `Exported ${base}.vsdx with approximations: ${warnings.join('; ')}.` } });
      } else if (kind === 'svg') this.files.download(diagram!.svg, `${base}.svg`, 'image/svg+xml');
      else if (kind === 'png') {
        const { svgToPng } = await import('../export/png');
        this.files.download(await svgToPng(diagram!), `${base}.png`, 'image/png');
      } else {
        const schedule = this.scheduleRows();
        if (!diagram && !schedule.length) {
          this.set({ notice: { kind: 'error', text: 'Nothing to export: the diagram is empty.' } });
          return;
        }
        const { buildPdf } = await import('../export/pdf');
        const pdf = await buildPdf({ title: base, diagram, schedule, scheduleNote: this.scheduleNote() });
        this.files.download(pdf, `${base}.pdf`, 'application/pdf');
      }
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not export ${kind.toUpperCase()}: ${message(e)}` } });
    }
  }

  exportSchedule(kind: 'csv'): void {
    void kind;
    const rows = this.scheduleRows();
    this.files.download(scheduleToCsv(rows), `${this.baseName()}-cable-schedule.csv`, 'text/csv');
  }

  /** The schedule in the current scope: what the panel shows and what CSV and PDF export. */
  scheduleRows(): ScheduleRow[] {
    return buildSchedule(this.engine.getCells(), this.scheduleScope());
  }

  /** The stored scope, or the whole diagram when it names a layer that is hidden or gone (see usableScope). */
  scheduleScope(): ScheduleScope {
    return usableScope(this.store.getState().scheduleScope, this.engine.listLayers());
  }

  /** How the PDF heading names a scope other than the whole diagram. */
  scheduleNote(): string | undefined {
    const scope = this.scheduleScope();
    if (scope.kind === 'selection') return 'selection';
    if (scope.kind === 'layer') return `layer ${this.engine.listLayers().find((l) => l.id === scope.layerId)?.name ?? scope.layerId}`;
    return undefined;
  }

  /** 'selection' snapshots the current selection; a layer scope names the layer. */
  setScheduleScope(scope: 'all' | 'selection' | ScheduleScope): void {
    const next = scope === 'all' ? ALL : scope === 'selection' ? selectionScope(this.store.getState().selectedIds) : scope;
    this.set({ scheduleScope: next });
  }

  toggleSchedule(open = !this.store.getState().scheduleOpen): void {
    this.set({ scheduleOpen: open });
  }

  setTool(tool: Tool): void {
    this.engine.setTool(tool);
    this.set({ tool });
  }

  setTheme(theme: Theme): void {
    this.engine.setTheme(theme);
    this.set({ theme });
  }

  setEdgePreset(edgePreset: EdgePreset): void {
    this.engine.setEdgePreset(edgePreset);
    this.set({ edgePreset });
  }

  setConnectorType(connectorType: ConnectorType | null): void {
    // The toolbar sets the default for new edges only; the properties panel edits the selection.
    this.engine.setConnectorType(connectorType, { defaultOnly: true });
    this.set({ connectorType });
  }

  /** Sets the type of the selected edges only; the default for new edges (the toolbar's) is left alone. */
  setSelectionConnectorType(type: ConnectorType | null): void {
    this.engine.setConnectorType(type, { selectionOnly: true });
  }

  setLineJumps(lineJumps: boolean): void {
    this.engine.setLineJumps(lineJumps);
    this.set({ lineJumps });
  }

  /** Un-pins the selected edges so they are auto-routed again. Returns how many were un-pinned. */
  unpinSelection(): number {
    return this.engine.unpinSelection();
  }

  /** Auto-layout of the selected shapes (all when none is selected); says so when it fails or there is nothing to lay out. */
  async arrange(direction: ArrangeDirection): Promise<void> {
    if (this.store.getState().arranging) return;
    this.set({ arranging: true, notice: null });
    try {
      // A refusal (diagram changed mid-arrange) arrives as its own notice; only an empty result with no notice means nothing to lay out.
      const before = this.store.getState().revision;
      const n = await this.engine.arrange(direction);
      // Arranged shapes can land outside the view; fit it, but only when something actually moved.
      if (n > 0 && this.store.getState().revision !== before) this.engine.zoomFit();
      if (n === 0 && !this.store.getState().notice) this.set({ notice: { kind: 'info', text: 'Nothing to arrange: add shapes first.' } });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not arrange: ${message(e)}` } });
    } finally {
      this.set({ arranging: false });
    }
  }

  /** Aligns the selection; says so when it was already aligned. */
  alignSelection(mode: AlignMode): void {
    if (this.engine.alignSelection(mode) === 0) this.set({ notice: { kind: 'info', text: 'Nothing to align: the selected shapes are already in line.' } });
    else this.set({ notice: null });
  }

  /** Spaces the selection evenly; says so when it already was. */
  distributeSelection(axis: DistributeAxis): void {
    if (this.engine.distributeSelection(axis) === 0) this.set({ notice: { kind: 'info', text: 'Nothing to space: the selected shapes are already evenly spaced.' } });
    else this.set({ notice: null });
  }

  addLayer(): void {
    this.engine.addLayer();
    this.set({ activeLayerId: this.engine.activeLayerId() });
  }

  setActiveLayer(id: string): void {
    if (this.engine.setActiveLayer(id)) this.set({ activeLayerId: id, notice: null });
    else this.set({ notice: { kind: 'error', text: 'Unlock and show the layer before drawing on it.' } });
  }

  /** Adds a shape to the active layer; says so (and adds nothing) when that layer is locked or hidden. */
  addShape(kind: ShapeKind): void {
    if (this.engine.addShape(kind) === null) {
      this.set({ notice: { kind: 'error', text: 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.' } });
    }
  }

  /** Adds an icon to the active layer at the view centre; says so (and adds nothing) when that layer is locked or hidden. */
  addIcon(icon: IconDef): void {
    if (this.engine.addIcon(icon) === null) {
      this.set({ notice: { kind: 'error', text: 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.' } });
    }
  }

  /**
   * Adds the icon dragged from the palette, centred on the drop point (a viewport point). Nothing happens for a drop
   * outside the canvas or an unknown icon id; a locked or hidden active layer gets the same notice as addIcon.
   */
  async dropIcon(iconId: string, client: { x: number; y: number }): Promise<void> {
    const at = this.engine.clientToGraph(client);
    if (!at) return;
    const icon = (await loadIcons()).icons.find((i) => i.id === iconId);
    if (!icon) return;
    if (this.engine.addIcon(icon, { x: at.x - ICON_SIZE / 2, y: at.y - ICON_SIZE / 2 }) === null) {
      this.set({ notice: { kind: 'error', text: 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.' } });
    }
  }

  moveSelectionToLayer(id: string): void {
    const result = this.engine.moveSelectionToLayer(id);
    if (!result.ok) {
      this.set({ notice: { kind: 'error', text: `Cannot move to a ${result.reason} layer. Unlock and show it first.` } });
    }
  }

  /** Removes an empty layer; otherwise says why not. */
  removeLayer(id: string): void {
    const result = this.engine.removeLayer(id);
    if (result.ok) this.set({ notice: null });
    else {
      const text = result.reason === 'last' ? 'A diagram needs at least one layer.' : 'Move or delete the layer’s cells before removing it.';
      this.set({ notice: { kind: 'error', text } });
    }
  }

  dispose(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.unsubscribe();
  }

  private baseName(): string {
    return this.store.getState().fileName.replace(/.(drawio|xml)$/i, '');
  }

  private async write(handle: FileHandle | undefined): Promise<void> {
    try {
      const saved = await this.files.save(saveDocument(this.engine, this.doc), this.store.getState().fileName, handle);
      if (!saved) return;
      this.handle = saved.handle;
      this.set({ fileName: saved.name, dirty: false, notice: null });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not save: ${message(e)}` } });
    }
  }

  private scheduleAutosave() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.writeAutosave();
    }, this.autosaveDelayMs);
  }

  private queueAutosaveNow() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    void this.writeAutosave();
  }

  private async writeAutosave(): Promise<void> {
    try {
      await this.autosave.write({
        name: this.store.getState().fileName,
        text: saveDocument(this.engine, this.doc),
        savedAt: Date.now(),
      });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Autosave failed: ${message(e)}` } });
    }
  }

  /** Hides the current notice banner. */
  /** Puts a short confirmation in the notice region (role=status) so screen reader users hear what a menu action did. */
  announce(text: string) {
    this.set({ notice: { kind: 'info', text } });
  }

  dismissNotice() {
    if (this.store.getState().notice) this.set({ notice: null });
  }

  private set(patch: Partial<EditorState>) {
    this.store.setState(patch);
  }
}
