import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CellInfo, ExportArea, AlignMode, ArrangeDirection, DistributeAxis, ConnectorType, DiagramEngine, EdgePreset, ShapeKind, Theme, Tool } from '../engine/DiagramEngine';
import { ICON_SIZE, type IconDef } from '../icons/types';
import { loadIcons } from '../icons';
import { parseDrawioFile, type DrawioFile } from '@graph/drawio';
import { validateModelXml } from '../io/validateModel';
import { newDocument, openDocument, openImported, saveDocument, type OpenDocument } from '../io/document';
import { detectImporter, importerById, type ImportInput, type ImportKind } from '../interop/registry';
import { ALL, buildSchedule, scheduleToCsv, selectionScope, usableScope, type ScheduleRow, type ScheduleScope } from '../schedule/schedule';
import type { AutosaveStorage, RecoveryRecord } from '../io/autosave';
import {
  MAX_FRAGMENT_CHARS,
  MAX_STENCILS,
  MAX_TOTAL_CHARS,
  MAX_THUMB_CHARS,
  cleanName,
  memoryStencilStore,
  parseStencilFile,
  serializeStencilFile,
  sizeOf,
  summarise,
  type Stencil,
  type StencilStore,
  type StencilSummary,
} from '../io/stencils';
import { sanitizeSvg } from '../icons/packs/sanitizeSvg';
import { exportTerraform } from '../io/tfExport';
import { MAX_IMAGE_BYTES, fitImage, readImage } from '../io/images';
import { buildPortableHtml, checkViewerScript } from '../io/embed';
import { SHARE_MAX_BYTES, SHARE_WARN_BYTES, decodeShare, encodeShare } from '../io/share';
import { ScreenRecording, type ScreenApi } from '../export/screenRecord';
import { MAX_IMPORT_BYTES, sizeRefusal, type FileAccess, type FileHandle } from '../io/files';

export interface EditorState {
  fileName: string;
  dirty: boolean;
  tool: Tool;
  theme: Theme;
  edgePreset: EdgePreset;
  /** Connector type for the selected edges and new edges; null = none. */
  connectorType: ConnectorType | null;
  lineJumps: boolean;
  /** What PNG, SVG and PDF export and the copy actions cover. */
  exportArea: ExportArea;
  canUndo: boolean;
  canRedo: boolean;
  selectionCount: number;
  selectedIds: string[];
  /** The selection contains an avoid edge whose waypoints were set by hand (see unpinSelection). */
  hasPinnedSelection: boolean;
  /** Bumps on every edit and every load; views that read the diagram recompute when it changes. */
  revision: number;
  scheduleOpen: boolean;
  /** The design check panel is open. */
  reviewOpen: boolean;
  /** Which cables the schedule panel, its CSV and the PDF list. Back to all on open and new. */
  scheduleScope: ScheduleScope;
  /** An arrange is running (ELK is loading or laying out); the Arrange control is disabled meanwhile. */
  arranging: boolean;
  /** Layer that new shapes go into (mirrors the engine, which does not emit for it). */
  activeLayerId: string;
  /** Last user-visible message: a failure, or a note such as "Recovered from autosave". */
  notice: { kind: 'error' | 'info'; text: string } | null;
  /** How many earlier copies are kept for File > Recover earlier copy. */
  recoveryCount: number;
  /** The saved stencils, oldest first (the fragments stay in storage until one is inserted). */
  stencils: StencilSummary[];
  /** Autosave is off in this tab because another tab saved a newer copy; see EditorController.resumeAutosave. */
  autosavePaused: boolean;
  /** A screen recording is running (File > Export > Record screen). */
  recording: boolean;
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
    exportArea: 'diagram',
    canUndo: false,
    canRedo: false,
    selectionCount: 0,
    selectedIds: [],
    hasPinnedSelection: false,
    revision: 0,
    scheduleOpen: false,
    reviewOpen: false,
    scheduleScope: ALL,
    arranging: false,
    activeLayerId: '',
    notice: null,
    recoveryCount: 0,
    stencils: [],
    autosavePaused: false,
    recording: false,
  }));
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The browser refused a write because the storage is full (the name differs between browsers). */
export const isQuotaError = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && ((e as { name?: string }).name === 'QuotaExceededError' || (e as { name?: string }).name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test((e as { message?: string }).message ?? ''));

/** Fraction of the site's storage that is used before a warning is shown. */
const STORAGE_WARN_FRACTION = 0.9;

/** Wires the engine, the open document, file access and autosave to the store the UI reads. */
/** A diagram file read for comparison: its first page's cells now, any other page's on request. */
export interface Baseline {
  name: string;
  pageNames: string[];
  cells: CellInfo[];
  cellsOf(page: number): CellInfo[];
}

export class EditorController {
  private doc: OpenDocument;
  private handle?: FileHandle;
  private timer?: ReturnType<typeof setTimeout>;
  private unsubscribe: () => void;
  private importing = false;
  /**
   * Set by the UI: asks which pages of a multi-page import to keep. Resolves the 0-based indexes, or null when the user cancels.
   * Without it (tests, headless) every page is kept.
   */
  pagePicker?: (names: string[]) => Promise<number[] | null>;
  /** Counts loads and user edits (not router writes), so an import can tell the diagram changed under it. */
  private edits = 0;
  /** Replacing the open document (share link, recovered copy) runs one at a time, so each keeps the diagram that is really open. */
  private replacing: Promise<void> = Promise.resolve();
  private recorder?: ScreenRecording;
  private recordingStarting = false;
  private disposed = false;
  /** Orders autosave writes: a write that finished its check after a newer one was requested is dropped. */
  private autosaveSeq = 0;
  private autosaveSkipNoted = false;
  /** Names this browser tab in the autosave record; another tab's newer record means two tabs are editing the same copy. */
  private readonly tabId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `tab-${Math.random().toString(36).slice(2)}`;
  /** The `savedAt` of the newest autosave this tab wrote or restored; a newer one from another tab pauses autosave here. */
  private lastKnownWrite = 0;
  private storageFullNoted = false;
  /** True once the user has changed the diagram in this tab (or replaced it); a restored tab that has only re-routed edges has not. */
  private userEdited = false;
  /** The text of the last notice autosave itself put up, so a later successful save can take it down again. */
  private autosaveNotice: string | null = null;
  private storageWarned = false;
  private storageProbeAt = 0;
  /** How full the browser's storage for this site is; replaced in tests. Undefined when the browser cannot say. */
  storageEstimate: () => Promise<{ usage: number; quota: number } | undefined> = async () => {
    const est = typeof navigator !== 'undefined' ? await navigator.storage?.estimate?.() : undefined;
    return est && typeof est.usage === 'number' && typeof est.quota === 'number' ? { usage: est.usage, quota: est.quota } : undefined;
  };
  /** Changes to the stencil store run one at a time, so the limits are checked against what is really stored. */
  private stencilQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly engine: DiagramEngine,
    private readonly files: FileAccess,
    private readonly autosave: AutosaveStorage,
    readonly store: EditorStore,
    private readonly autosaveDelayMs = 1000,
    private readonly stencilStore: StencilStore = memoryStencilStore(),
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
        this.userEdited = true;
        this.set({ dirty: true, revision: this.store.getState().revision + 1, hasPinnedSelection: engine.hasPinnedSelection(), activeLayerId: engine.activeLayerId() });
        this.scheduleAutosave();
      } else if (e.type === 'refused') this.set({ notice: { kind: 'error', text: e.text } });
      else if (e.type === 'load') {
        this.edits++;
        // A new document leaves the design check card describing one that is gone: close it (its baseline and blast result with it).
        this.set({ revision: this.store.getState().revision + 1, activeLayerId: engine.activeLayerId(), reviewOpen: false });
      } else if (e.type === 'history') this.set({ canUndo: e.canUndo, canRedo: e.canRedo });
      else if (e.type === 'selection') this.set({ selectionCount: e.ids.length, selectedIds: e.ids, hasPinnedSelection: engine.hasPinnedSelection() });
    });
  }

  /** Restores the last autosave if there is one. */
  async restore(): Promise<void> {
    await this.refreshRecovery();
    await this.refreshStencils();
    let rec: Awaited<ReturnType<AutosaveStorage['read']>>;
    try {
      rec = await this.autosave.read();
      if (!rec) return;
      this.lastKnownWrite = rec.savedAt;
      this.doc = await openDocument(this.engine, rec.text);
      this.handle = undefined;
      this.set({
        fileName: rec.name,
        dirty: true,
        scheduleScope: ALL,
        notice: { kind: 'info', text: `Recovered "${rec.name}" from autosave. Save it to keep it.` },
      });
    } catch (e) {
      // Keep the unreadable copy aside (and clear it, so it does not fail again on every start) instead of losing it.
      let kept = false;
      if (rec) {
        try {
          await this.autosave.pushRecovery({ ...rec, reason: 'Could not be opened at start' });
          await this.autosave.clear();
          kept = true;
          await this.refreshRecovery();
        } catch {
          // Storage itself is failing; the error below is still the thing to report.
        }
      }
      this.set({ notice: { kind: 'error', text: `Could not restore autosave: ${message(e)}${kept ? ' A copy was kept: File > Recover earlier copy.' : ''}` } });
    }
  }

  private async refreshStencils(): Promise<void> {
    try {
      this.set({ stencils: (await this.stencilStore.list()).map(summarise) });
    } catch {
      // Stencils are a convenience; the editor starts without them rather than not at all.
    }
  }

  private queueStencils<T>(task: () => Promise<T>): Promise<T> {
    const run = this.stencilQueue.then(task, task);
    this.stencilQueue = run.catch(() => undefined);
    return run;
  }

  /** Saves the selected shapes (and the connectors between them) as a stencil. Returns whether it was saved. */
  saveStencil(name: string): Promise<boolean> {
    // The selection is read now, not when the queue gets to it.
    const piece = this.engine.exportSelectionFragment();
    return this.queueStencils(() => this.doSaveStencil(name, piece));
  }

  private async doSaveStencil(name: string, piece: ReturnType<DiagramEngine['exportSelectionFragment']>): Promise<boolean> {
    try {
      const clean = cleanName(name);
      if (!clean) {
        this.set({ notice: { kind: 'error', text: 'Give the stencil a name.' } });
        return false;
      }
      if (!piece) {
        this.set({ notice: { kind: 'error', text: 'Select one or more shapes to save as a stencil.' } });
        return false;
      }
      if (piece.xml.length > MAX_FRAGMENT_CHARS) throw new Error('the selection is too large for a stencil');
      const existing = await this.stencilStore.list();
      if (existing.length >= MAX_STENCILS) throw new Error(`there is room for ${MAX_STENCILS} stencils; delete one first`);
      if (sizeOf(existing) + piece.xml.length > MAX_TOTAL_CHARS) throw new Error('the stencils use all the space set aside for them; delete one first');
      let thumb = '';
      try {
        const svg = this.engine.renderFragmentSvg(piece.xml);
        const safe = svg ? sanitizeSvg(svg.svg) : null;
        if (safe && safe.length <= MAX_THUMB_CHARS) thumb = safe;
      } catch {
        // No preview is not a reason to refuse the stencil.
      }
      await this.stencilStore.put({ id: crypto.randomUUID(), name: clean, createdAt: Date.now(), fragment: piece.xml, w: piece.w, h: piece.h, thumb });
      await this.refreshStencils();
      this.set({ notice: { kind: 'info', text: `Saved the stencil "${clean}".` } });
      return true;
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not save the stencil: ${message(e)}` } });
      return false;
    }
  }

  /** Adds a stencil to the active layer: at the view centre, or with its centre on `client` (a viewport point) when dropped. */
  async insertStencil(id: string, client?: { x: number; y: number }): Promise<void> {
    try {
      const stencil = await this.stencilStore.get(id);
      if (!stencil) throw new Error('that stencil is no longer there');
      let at: { x: number; y: number } | undefined;
      if (client) {
        const p = this.engine.clientToGraph(client);
        if (!p) return;
        at = { x: p.x - stencil.w / 2, y: p.y - stencil.h / 2 };
      }
      if (this.engine.insertFragment(stencil.fragment, stencil, at) === null) {
        this.set({ notice: { kind: 'error', text: 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.' } });
      }
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not add the stencil: ${message(e)}` } });
    }
  }

  deleteStencil(id: string): Promise<void> {
    return this.queueStencils(async () => {
      try {
        await this.stencilStore.remove(id);
        await this.refreshStencils();
      } catch (e) {
        this.set({ notice: { kind: 'error', text: `Could not delete the stencil: ${message(e)}` } });
      }
    });
  }

  /** Writes every stencil to a `.json` file download. */
  async exportStencils(): Promise<void> {
    try {
      const all = await this.stencilStore.list();
      if (!all.length) {
        this.set({ notice: { kind: 'error', text: 'There are no stencils to export.' } });
        return;
      }
      this.files.download(serializeStencilFile(all), 'stencils.json', 'application/json');
      this.set({ notice: { kind: 'info', text: `Exported ${all.length} stencil${all.length === 1 ? '' : 's'}.` } });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not export the stencils: ${message(e)}` } });
    }
  }

  /** Picks a stencil file and adds its stencils to the ones already saved; entries that are not valid are skipped and counted. */
  async importStencils(): Promise<void> {
    // The picker waits for the user, so it is not inside the queue; only the reading of the store and the writes are.
    let text: string;
    try {
      const picked = await this.files.openBinary();
      if (!picked) return;
      if (picked.bytes.byteLength > MAX_TOTAL_CHARS) throw new Error('the file is too large');
      text = new TextDecoder().decode(picked.bytes);
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not import stencils: ${message(e)}` } });
      return;
    }
    await this.queueStencils(() => this.doImportStencils(text));
  }

  private async doImportStencils(text: string): Promise<void> {
    try {
      const { stencils, skipped } = parseStencilFile(text);
      const existing = await this.stencilStore.list();
      let total = sizeOf(existing);
      let count = existing.length;
      const added: Stencil[] = [];
      let refused = 0;
      for (const s of stencils) {
        const size = s.fragment.length + s.thumb.length;
        if (count >= MAX_STENCILS || total + size > MAX_TOTAL_CHARS) {
          refused++;
          continue;
        }
        added.push(s);
        count++;
        total += size;
      }
      try {
        for (const s of added) await this.stencilStore.put(s);
      } finally {
        await this.refreshStencils(); // part of the file may be stored even when a write fails
      }
      const left = skipped + refused;
      this.set({
        notice: {
          kind: added.length ? 'info' : 'error',
          text: `Imported ${added.length} stencil${added.length === 1 ? '' : 's'}${left ? `; ${left} could not be added (not valid, or no room left)` : ''}.`,
        },
      });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not import stencils: ${message(e)}` } });
    }
  }

  private async refreshRecovery(): Promise<void> {
    try {
      this.set({ recoveryCount: (await this.autosave.listRecovery()).length });
    } catch {
      // Recovery copies are a safety net; not being able to count them must not stop the editor starting.
    }
  }

  /** The kept earlier copies, newest first. */
  listRecovery(): Promise<RecoveryRecord[]> {
    return this.autosave.listRecovery();
  }

  private serial(task: () => Promise<void>): Promise<void> {
    const run = this.replacing.then(task, task);
    this.replacing = run.catch(() => undefined);
    return run;
  }

  /** Opens a kept copy as a new untitled, unsaved document. The open diagram is first kept as a copy when it has unsaved changes. */
  openRecovery(savedAt: number): Promise<void> {
    return this.serial(() => this.doOpenRecovery(savedAt));
  }

  private async doOpenRecovery(savedAt: number): Promise<void> {
    try {
      const rec = (await this.autosave.listRecovery()).find((r) => r.savedAt === savedAt);
      if (!rec) throw new Error('that copy is no longer there');
      const file = await parseDrawioFile(rec.text);
      for (const page of file.pages) validateModelXml(page.modelXml);
      await this.keepOpenDiagram('Replaced by a recovered copy');
      this.doc = openImported(this.engine, file);
      this.handle = undefined;
      this.engine.zoomFit();
      this.set({ fileName: UNTITLED, dirty: true, scheduleScope: ALL, notice: { kind: 'info', text: `Opened a recovered copy of "${rec.name}" as a new untitled document. Save it to keep it.` } });
      this.queueAutosaveNow();
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not open the copy: ${message(e)}` } });
    }
  }

  /**
   * Puts the open diagram into the recovery ring when it has unsaved changes, so a replacement never destroys it. Throws when it
   * cannot, and the caller then does not replace anything: unsaved work is never dropped silently.
   */
  private async keepOpenDiagram(reason: string): Promise<void> {
    if (!this.store.getState().dirty) return;
    // Read before any await: the record is what is open now, not what a concurrent change makes of it.
    const record = { name: this.store.getState().fileName, text: saveDocument(this.engine, this.doc), savedAt: Date.now(), reason };
    try {
      await this.autosave.pushRecovery(record);
    } catch (e) {
      throw new Error(`your unsaved changes could not be kept first (${message(e)}), so nothing was replaced`);
    }
    await this.refreshRecovery();
  }

  /**
   * Builds a share link for the open diagram (`baseUrl` plus a fragment holding the whole diagram, compressed) and hands it to
   * `copy`. The fragment never reaches a server. Says so, and warns when the link is long; refuses past SHARE_MAX_BYTES.
   */
  async copyShareLink(baseUrl: string, copy: (text: string) => Promise<void>): Promise<void> {
    try {
      const { fragment, bytes } = encodeShare(saveDocument(this.engine, this.doc));
      if (bytes > SHARE_MAX_BYTES) {
        this.set({ notice: { kind: 'error', text: `This diagram is too big for a link (${Math.round(bytes / 1024)} KB, the limit is ${Math.round(SHARE_MAX_BYTES / 1024)} KB). Use Save and send the file.` } });
        return;
      }
      await copy(baseUrl + fragment);
      const long = bytes > SHARE_WARN_BYTES ? ` It is long (${Math.round(bytes / 1024)} KB): some chat apps and mail clients cut long links.` : '';
      this.set({ notice: { kind: 'info', text: `Link copied. The whole diagram is inside the link, nothing is uploaded, and anyone with it can open it.${long}` } });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not copy the link: ${message(e)}` } });
    }
  }

  /**
   * Opens the diagram inside a share fragment as a new untitled, unsaved document (like an import). Everything is read and
   * validated first, so a bad link leaves the open diagram untouched. Unsaved work is kept as a recovery copy before it is replaced;
   * the caller asks the user first.
   */
  openShared(hash: string): Promise<void> {
    return this.serial(() => this.doOpenShared(hash));
  }

  private async doOpenShared(hash: string): Promise<void> {
    try {
      const file = await parseDrawioFile(decodeShare(hash));
      if (!file.pages.length) throw new Error('the link has no diagram in it');
      for (const page of file.pages) validateModelXml(page.modelXml);
      await this.keepOpenDiagram('Replaced by a share link');
      this.doc = openImported(this.engine, file);
      this.handle = undefined;
      this.engine.zoomFit();
      this.set({ fileName: UNTITLED, dirty: true, scheduleScope: ALL, notice: { kind: 'info', text: 'Opened a shared diagram as a new untitled document. Save it to keep it.' } });
      this.queueAutosaveNow();
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not open the link: ${message(e)}` } });
    }
  }

  /** Keeps unsaved work in the recovery list as a diagram is replaced by a synchronous action; says so if it could not be kept. */
  private keepBeforeReplace(reason: string): void {
    // The copy is taken before the first await inside, so it is what is open now.
    void this.keepOpenDiagram(reason).catch((e) => this.set({ notice: { kind: 'error', text: `Your unsaved changes could not be kept as a recovery copy (${message(e)}).` } }));
  }

  newFile(): void {
    this.keepBeforeReplace('Replaced by a new diagram');
    this.doc = newDocument(this.engine);
    this.handle = undefined;
    this.set({ fileName: UNTITLED, dirty: false, notice: null, scheduleScope: ALL });
    this.queueAutosaveNow();
  }

  /**
   * Starts a new untitled, unsaved document from a template's `<mxGraphModel>`. It is validated first, so a bad model leaves the
   * open diagram untouched. The caller has already asked about unsaved changes (`confirmDiscard`).
   */
  newFromTemplate(modelXml: string): void {
    try {
      validateModelXml(modelXml);
      this.keepBeforeReplace('Replaced by a template');
      const file: DrawioFile = { fileAttrs: {}, pages: [{ name: 'Page-1', modelXml, modelAttrs: {} }] };
      const snapshot = this.engine.serialize();
      try {
        this.doc = openImported(this.engine, file);
      } catch (loadError) {
        try {
          this.engine.load(snapshot);
        } catch {
          // Restoring failed too: the original error is the one worth reporting.
        }
        throw loadError;
      }
      this.handle = undefined;
      this.engine.zoomFit();
      this.set({ fileName: UNTITLED, dirty: true, scheduleScope: ALL, notice: null });
      this.queueAutosaveNow();
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not start from the template: ${message(e)}` } });
    }
  }

  async open(): Promise<void> {
    try {
      const picked = await this.files.open();
      if (!picked) return;
      if (picked.text.length > MAX_IMPORT_BYTES) throw new Error(sizeRefusal(picked.text.length));
      // Parse first (a bad file throws before anything changes), then keep unsaved work aside before it is replaced.
      await parseDrawioFile(picked.text);
      await this.keepOpenDiagram('Replaced by an opened file');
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
        this.set({ notice: { kind: 'error', text: `Could not import ${picked.name}: ${sizeRefusal(picked.bytes.byteLength)}.` } });
        return;
      }
      const head = new TextDecoder('latin1').decode(picked.bytes.subarray(0, 4096));
      const entry = detectImporter(picked.name, head);
      if (!entry) {
        this.set({ notice: { kind: 'error', text: `Could not import ${picked.name}: the format is not recognised. Use Mermaid, Terraform JSON, CDP/LLDP text, .vsdx, a Lucidchart CSV, or a HAR or OpenTelemetry trace.` } });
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
      if (out.pages.length > 1 && this.pagePicker) {
        const picked = await this.pagePicker(out.pages.map((p) => p.name));
        if (!picked || picked.length === 0) {
          this.set({ notice: { kind: 'info', text: 'Import cancelled. Nothing was changed.' } });
          return;
        }
        const keep = new Set(picked);
        out.pages = out.pages.filter((_, i) => keep.has(i));
      }
      if (this.edits !== edits) {
        this.set({ notice: { kind: 'error', text: 'The diagram changed while importing, so the import was dropped. Try again.' } });
        return;
      }
      const file: DrawioFile = { fileAttrs: {}, pages: out.pages.map((p) => ({ name: p.name, modelXml: p.modelXml, modelAttrs: {} })) };
      for (const page of file.pages) validateModelXml(page.modelXml);
      // Unsaved work is kept as a recovery copy before the import replaces it; if that cannot be done nothing is replaced.
      await this.keepOpenDiagram('Replaced by an import');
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
      // VSDX is built from the model, not the picture, so the area setting does not apply to it.
      const area = kind === 'vsdx' ? 'diagram' : this.store.getState().exportArea;
      const diagram = this.engine.exportSvg(undefined, { area });
      if (!diagram && kind !== 'pdf') {
        this.set({ notice: { kind: 'error', text: this.nothingToExport(area) } });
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
          this.set({ notice: { kind: 'error', text: this.nothingToExport(area) } });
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

  private nothingToExport(area: ExportArea): string {
    return area === 'view' ? 'Nothing to export: no part of the diagram is in view. Switch the export area to Whole diagram or scroll to it.' : 'Nothing to export: the diagram is empty.';
  }

  /**
   * Copies the diagram (in the chosen export area) to the clipboard: `png` as an image, `svg` as markup text (browsers do not take
   * SVG as a clipboard image). `io` is the browser clipboard, passed in so tests need none. Failures show as a notice.
   */
  async copyDiagram(kind: 'png' | 'svg', io: { writeText: (t: string) => Promise<void>; writeImage: (png: Promise<Blob>) => Promise<void> }): Promise<boolean> {
    try {
      const area = this.store.getState().exportArea;
      const diagram = this.engine.exportSvg(undefined, { area });
      if (!diagram) {
        this.set({ notice: { kind: 'error', text: this.nothingToExport(area) } });
        return false;
      }
      if (kind === 'svg') await io.writeText(diagram.svg);
      else {
        // The clipboard call is made first and given the pending image: Safari only accepts a write started inside the click.
        await io.writeImage(import('../export/png').then(({ svgToPng }) => svgToPng(diagram)));
      }
      this.set({ notice: { kind: 'info', text: kind === 'png' ? 'Copied the diagram as a PNG image.' : 'Copied the diagram as SVG text.' } });
      return true;
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not copy the ${kind.toUpperCase()}: ${message(e)}` } });
      return false;
    }
  }

  /** The open diagram as text for embed code: the whole file, plus the 0-based page the viewer should show. */
  embedSource(): { text: string; page: number } {
    return { text: saveDocument(this.engine, this.doc), page: this.doc.activeIndex };
  }

  /**
   * Downloads one self-contained HTML page with the viewer and the open diagram inside it. `loadViewer` returns the viewer
   * script text (the build served beside the editor); it is checked before use. Routed edges keep the waypoints stored in the
   * model, so the page needs no routing worker.
   */
  async exportPortableHtml(loadViewer: () => Promise<string>): Promise<boolean> {
    try {
      if (!this.engine.exportSvg()) {
        this.set({ notice: { kind: 'error', text: 'Nothing to export: the diagram is empty.' } });
        return false;
      }
      const viewerScript = checkViewerScript(await loadViewer());
      const { text, page } = this.embedSource();
      const base = this.baseName();
      this.files.download(await buildPortableHtml({ title: base, text, page, viewerScript }), `${base}.html`, 'text/html');
      return true;
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not export the web page: ${message(e)}` } });
      return false;
    }
  }

  /** Downloads a Terraform / OpenTofu scaffold of the shapes that carry a Terraform type. Says so, and writes nothing, when none do. */
  exportTerraform(): boolean {
    const result = exportTerraform(this.engine.getCells(), this.baseName());
    if (!result.exported) {
      this.set({ notice: { kind: 'error', text: 'No shape carries a Terraform type, so there is nothing to export. Import a Terraform plan or state file (File > Import) to get shapes that do.' } });
      return false;
    }
    this.files.download(result.text, `${this.baseName()}.tf`, 'text/plain');
    this.set({ notice: { kind: 'info', text: `Exported ${result.exported} resource${result.exported === 1 ? '' : 's'} as a ${this.baseName()}.tf scaffold (beta: review it before use).${result.skipped ? ` ${result.skipped} other shape${result.skipped === 1 ? ' was' : 's were'} left out.` : ''}` } });
    return true;
  }

  /** Saves an exported animation (video or GIF) next to the other exports, named after the document. */
  saveAnimation(blob: Blob, ext: string, mime: string): void {
    this.files.download(blob, `${this.baseName()}.${ext}`, mime);
  }

  exportSchedule(kind: 'csv'): void {
    void kind;
    const rows = this.scheduleRows();
    this.files.download(scheduleToCsv(rows), `${this.baseName()}-cable-schedule.csv`, 'text/csv');
  }

  /** Hands the user the design check as a Markdown or CSV file. The text is built by the caller from what the panel shows. */
  exportReview(format: 'md' | 'csv', text: string): void {
    this.files.download(text, `${this.baseName()}-design-check.${format}`, format === 'md' ? 'text/markdown' : 'text/csv');
  }

  /**
   * Reads a diagram file to compare against. It is parsed in a scratch engine, so the open diagram, its autosave and its
   * file handle are not touched. Null when the user cancels or the file cannot be read (a notice says why).
   */
  async readBaseline(): Promise<Baseline | null> {
    try {
      const picked = await this.files.open();
      if (!picked) return null;
      if (picked.text.length > MAX_IMPORT_BYTES) throw new Error(sizeRefusal(picked.text.length));
      const file = await parseDrawioFile(picked.text);
      if (!file.pages.length) throw new Error('the file has no pages');
      const cellsOf = (page: number) => this.engine.cellsOfModel(file.pages[page]!.modelXml);
      return { name: picked.name, pageNames: file.pages.map((p, i) => p.name || `Page ${i + 1}`), cells: cellsOf(0), cellsOf };
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not read the baseline file: ${message(e)}` } });
      return null;
    }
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
    // The schedule and the design check are both tall bottom cards: one at a time.
    this.set(open ? { scheduleOpen: true, reviewOpen: false } : { scheduleOpen: false });
  }

  toggleReview(open = !this.store.getState().reviewOpen): void {
    this.set(open ? { reviewOpen: true, scheduleOpen: false } : { reviewOpen: false });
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

  /**
   * Starts recording a screen, window or tab chosen in the browser's picker. A second call while recording stops it and saves the
   * file. Cancelling the picker is not an error. `api` is null where the browser cannot capture the screen.
   */
  async toggleScreenRecording(api: ScreenApi | null): Promise<void> {
    if (this.recorder) {
      await this.finishRecording(this.recorder);
      return;
    }
    if (!api) {
      this.set({ notice: { kind: 'error', text: 'This browser cannot record the screen.' } });
      return;
    }
    if (this.recordingStarting) return;
    this.recordingStarting = true;
    try {
      const rec = await ScreenRecording.start(api);
      if (this.disposed) {
        void rec.stop().catch(() => undefined);
        return;
      }
      this.recorder = rec;
      this.set({ recording: true, notice: { kind: 'info', text: 'Recording. Choose Export > Stop recording, or stop sharing in the browser bar, to save the video.' } });
      // The browser's own "Stop sharing" ends the recording without a menu click.
      void rec.result.then(
        () => this.recorder === rec && void this.finishRecording(rec),
        () => this.recorder === rec && void this.finishRecording(rec),
      );
    } catch (e) {
      const denied = e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'AbortError');
      if (!denied) this.set({ notice: { kind: 'error', text: `Could not start recording: ${message(e)}` } });
    } finally {
      this.recordingStarting = false;
    }
  }

  private async finishRecording(rec: ScreenRecording): Promise<void> {
    if (this.recorder !== rec) return;
    this.recorder = undefined;
    this.set({ recording: false });
    try {
      const out = await rec.stop();
      this.files.download(out.blob, `${this.baseName()}-recording.${out.ext}`, out.mime);
      this.set({ notice: { kind: 'info', text: `Saved the recording as ${this.baseName()}-recording.${out.ext}.` } });
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not save the recording: ${message(e)}` } });
    }
  }

  setExportArea(exportArea: ExportArea): void {
    this.set({ exportArea });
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

  /**
   * Inserts a picture file (PNG, JPEG or SVG) as an image shape: at `client` (a viewport point, centred on it) for a drop, else at
   * the view centre. A refused file (wrong type, too big, unusable SVG) or a locked layer leaves the diagram alone and says why.
   */
  insertImage(bytes: Uint8Array, client?: { x: number; y: number }): boolean {
    try {
      const img = readImage(bytes);
      const size = fitImage(img.width, img.height);
      let at: { x: number; y: number } | undefined;
      if (client) {
        const p = this.engine.clientToGraph(client);
        if (!p) return false; // dropped outside the canvas
        at = { x: p.x - size.w / 2, y: p.y - size.h / 2 };
      }
      if (this.engine.addImage(img.uri, size, at) === null) {
        this.set({ notice: { kind: 'error', text: 'The active layer is locked or hidden. Choose an unlocked, visible layer to draw on.' } });
        return false;
      }
      return true;
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not insert the picture: ${message(e)}.` } });
      return false;
    }
  }

  /** insertImage for a File: the size is checked before the bytes are read, so a huge file never gets loaded into memory. */
  async insertImageFile(file: File, client?: { x: number; y: number }): Promise<boolean> {
    if (file.size > MAX_IMAGE_BYTES) {
      this.set({ notice: { kind: 'error', text: `Could not insert the picture: the file is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` } });
      return false;
    }
    try {
      return this.insertImage(new Uint8Array(await file.arrayBuffer()), client);
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not insert the picture: ${message(e)}.` } });
      return false;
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
    this.disposed = true;
    const rec = this.recorder;
    this.recorder = undefined;
    if (rec) void rec.stop().catch(() => undefined);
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
    // Every caller has just replaced the diagram on purpose.
    this.userEdited = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    void this.writeAutosave();
  }

  private async writeAutosave(): Promise<void> {
    const seq = ++this.autosaveSeq;
    if (this.store.getState().autosavePaused) return;
    try {
      const text = saveDocument(this.engine, this.doc);
      const name = this.store.getState().fileName;
      // Never overwrite a good autosave with text that could not be read back.
      try {
        const file = await parseDrawioFile(text);
        for (const page of file.pages) validateModelXml(page.modelXml);
      } catch (unreadable) {
        // Said once, not on every timer tick; the user needs to know the current work is not being protected.
        if (!this.autosaveSkipNoted) {
          this.autosaveSkipNoted = true;
          this.autosaveNote(`Autosave skipped: the diagram could not be read back (${message(unreadable)}). The last good autosave is kept, but your current changes are not protected: use Save.`);
        }
        return;
      }
      this.autosaveSkipNoted = false;
      // A newer write was requested while this one was checking; it carries newer text, so this one must not land after it.
      if (seq !== this.autosaveSeq) return;
      // Another tab saved since this tab last did: writing now would replace its work with this tab's copy.
      const last = this.autosave.readStamp ? await this.autosave.readStamp() : await this.autosave.read();
      if (seq !== this.autosaveSeq) return;
      if (last?.tab && last.tab !== this.tabId && last.savedAt > this.lastKnownWrite) {
        // A restored tab that only re-routed edges has nothing of its own to protect: leave the other tab's copy alone, quietly.
        if (this.userEdited) await this.pauseAutosave();
        return;
      }
      const savedAt = Math.max(Date.now(), this.lastKnownWrite + 1);
      await this.autosave.write({ name, text, savedAt, tab: this.tabId });
      this.lastKnownWrite = savedAt;
      this.storageFullNoted = false;
      this.clearAutosaveNotice();
      void this.probeStorage();
    } catch (e) {
      if (isQuotaError(e)) {
        // Said once per run of failures; the next success clears it.
        if (!this.storageFullNoted) {
          this.storageFullNoted = true;
          this.autosaveNote("Autosave failed: this browser's storage for the site is full, so your changes are not being saved automatically. Use File > Save to keep the diagram as a file, and free up space (other tabs, saved stencils, site data) to turn autosave back on.");
        }
      } else this.autosaveNote(`Autosave failed: ${message(e)}`);
    }
  }

  /** Puts up an autosave problem and remembers it, so the next successful save can take it down again. */
  private autosaveNote(text: string): void {
    this.autosaveNotice = text;
    this.set({ notice: { kind: 'error', text } });
  }

  private clearAutosaveNotice(): void {
    const note = this.autosaveNotice;
    this.autosaveNotice = null;
    if (note && this.store.getState().notice?.text === note) this.set({ notice: null });
  }

  /** Warns once, at the first look and then at most once a minute, when the browser says its storage for this site is almost full. */
  private async probeStorage(): Promise<void> {
    const now = Date.now();
    if (now - this.storageProbeAt < 60_000 && this.storageProbeAt !== 0) return;
    this.storageProbeAt = now;
    try {
      const est = await this.storageEstimate();
      if (!est || !(est.quota > 0)) return;
      const used = est.usage / est.quota;
      if (used >= STORAGE_WARN_FRACTION && !this.storageWarned && !this.store.getState().notice) {
        this.storageWarned = true;
        this.set({ notice: { kind: 'error', text: `This browser's storage for the site is ${Math.round(used * 100)}% full. Autosave will stop working when it is full: use File > Save to keep your work as a file, and clear space.` } });
      }
    } catch {
      // A storage estimate is only advice; not having one is fine.
    }
  }

  private async pauseAutosave(): Promise<void> {
    if (this.store.getState().autosavePaused) return;
    this.set({ autosavePaused: true });
    let kept = true;
    try {
      // This tab's copy goes into the recovery list, so pausing does not cost the work done so far.
      await this.keepOpenDiagram('Autosave paused: the diagram was changed in another tab');
    } catch {
      kept = false;
    }
    const head = 'Autosave is paused: this diagram was changed in another tab, and saving here would overwrite that work.';
    const tail = 'Changes made in this tab from now on are not saved automatically: use Save to keep them as a file, or File > Resume autosave here to let this tab replace the other tab\'s copy.';
    this.set({ notice: { kind: 'error', text: kept ? `${head} This tab's changes up to now are kept under File > Recover earlier copy. ${tail}` : `${head} A copy of this tab's changes could not be kept. ${tail}` } });
  }

  /** Turns autosave back on in this tab, replacing the other tab's copy with this tab's. */
  async resumeAutosave(): Promise<void> {
    if (!this.store.getState().autosavePaused) return;
    try {
      const stamp = this.autosave.readStamp ? await this.autosave.readStamp() : await this.autosave.read();
      this.lastKnownWrite = stamp?.savedAt ?? 0;
    } catch (e) {
      this.set({ notice: { kind: 'error', text: `Could not turn autosave back on: ${message(e)}` } });
      return;
    }
    this.set({ autosavePaused: false, notice: { kind: 'info', text: 'Autosave is on again in this tab.' } });
    this.userEdited = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    await this.writeAutosave();
  }

  /**
   * Called when the tab comes back into view: if the other tab's copy is gone or is no newer than what this tab knows, the pause has
   * no reason left and autosave resumes by itself. Otherwise the pause stays until the user resumes it.
   */
  async recheckAutosave(): Promise<void> {
    if (!this.store.getState().autosavePaused) return;
    try {
      const stamp = this.autosave.readStamp ? await this.autosave.readStamp() : await this.autosave.read();
      if (!stamp || !stamp.tab || stamp.tab === this.tabId || stamp.savedAt <= this.lastKnownWrite) await this.resumeAutosave();
    } catch {
      // Not being able to look is not a reason to resume.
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
