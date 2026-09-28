import {
  ConnectionHandler,
  Graph,
  InternalEvent,
  ImageExport,
  ModelXmlSerializer,
  RubberBandHandler,
  SvgCanvas2D,
  UndoManager,
  getDefaultPlugins,
  type CellStyle,
  type FitPlugin,
} from '@maxgraph/core';
import { exportDrawioModel } from '@graph/drawio/export';
import type {
  AttributeChange,
  CellInfo,
  DiagramEngine,
  EdgePreset,
  EngineEvent,
  Point,
  ShapeKind,
  SvgExport,
  Theme,
  Tool,
} from './DiagramEngine';
import { htmlToText } from './htmlText';
import { attrsOf, labelOf, withAttributes, withLabel } from './cellValue';
import { EDGE_PRESETS, EDGE_PRESET_KEYS, SHAPE_SIZES, SHAPE_STYLES } from './presets';

const GRID = 10;

/** SVG canvas for export: HTML labels become plain multi-line text, since there is no foreignObject to render them. */
class ExportCanvas extends SvgCanvas2D {
  override text(...args: Parameters<SvgCanvas2D['text']>): void {
    const [x, y, w, h, str, align, valign, wrap, format, overflow, clip, rotation, dir] = args;
    if (format === 'html' && !this.foEnabled) {
      super.text(x, y, w, h, htmlToText(str, true), align, valign, wrap, '', overflow, clip, rotation, dir);
    } else super.text(...args);
  }
}

const PALETTE: Record<Theme, { background: string; fill: string; stroke: string; text: string }> = {
  light: { background: '#ffffff', fill: '#ffffff', stroke: '#000000', text: '#000000' },
  dark: { background: '#111827', fill: '#1f2937', stroke: '#9ca3af', text: '#e5e7eb' },
};

export interface MaxGraphEngineOptions {
  /** Without a container the engine runs headless: model, selection and undo work, nothing renders. */
  container?: HTMLElement;
}

export class MaxGraphEngine implements DiagramEngine {
  private readonly graph: Graph;
  private readonly container?: HTMLElement;
  private readonly undoManager = new UndoManager();
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private edgePreset: EdgePreset = 'orthogonal';
  private theme: Theme = 'light';
  private loading = false;
  private added = 0;

  constructor({ container }: MaxGraphEngineOptions = {}) {
    this.container = container;
    this.graph = new Graph(container, undefined, container ? [...getDefaultPlugins(), RubberBandHandler] : []);
    const graph = this.graph;

    graph.setGridEnabled(true);
    graph.setGridSize(GRID);
    graph.setHtmlLabels(true);
    graph.setAllowDanglingEdges(false);
    graph.setConnectable(false);

    // maxGraph's defaults show an <object> cell's tag name ("object") as its label and, on edit, replace
    // the element with a string, which would drop the cell's metadata. Read and write the label attribute instead.
    graph.convertValueToString = (cell) => labelOf(cell.getValue());
    graph.cellLabelChanged = (cell, value, autoSize = false) => {
      graph.batchUpdate(() => {
        graph.getDataModel().setValue(cell, withLabel(cell.getValue(), String(value ?? '')));
        if (autoSize) graph.cellSizeUpdated(cell, false);
      });
    };

    if (container) {
      InternalEvent.disableContextMenu(container);
      const connections = graph.getPlugin<ConnectionHandler>('ConnectionHandler');
      if (connections) {
        // The connect tool drags from anywhere on a shape, so the whole shape is the hotspot.
        connections.marker.hotspot = 1;
        connections.insertEdge = (parent, id, value, source, target) =>
          graph.insertEdge({ parent, id: id || undefined, value, source, target, style: { ...EDGE_PRESETS[this.edgePreset] } });
      }
    }

    const model = graph.getDataModel();
    const record = (_: unknown, evt: { getProperty(name: string): unknown }) => {
      if (!this.loading) this.undoManager.undoableEditHappened(evt.getProperty('edit') as never);
    };
    model.addListener(InternalEvent.UNDO, record);
    graph.getView().addListener(InternalEvent.UNDO, record);
    this.undoManager.addListener(InternalEvent.UNDO, () => this.emitHistory());
    this.undoManager.addListener(InternalEvent.REDO, () => this.emitHistory());
    this.undoManager.addListener(InternalEvent.ADD, () => this.emitHistory());
    model.addListener(InternalEvent.CHANGE, () => {
      if (!this.loading) this.emit({ type: 'change' });
    });
    graph.getSelectionModel().addListener(InternalEvent.CHANGE, () =>
      this.emit({ type: 'selection', ids: this.selectionIds() }),
    );

    this.setTheme('light');
  }

  load(modelXml: string): void {
    this.loading = true;
    try {
      this.graph.clearSelection();
      new ModelXmlSerializer(this.graph.getDataModel()).import(modelXml);
    } finally {
      this.loading = false;
    }
    this.undoManager.clear();
    this.emitHistory();
    this.emit({ type: 'selection', ids: [] });
    this.emit({ type: 'load' });
  }

  serialize(): string {
    return exportDrawioModel(this.graph.getDataModel());
  }

  addShape(kind: ShapeKind, at?: Point): string {
    const { width, height } = SHAPE_SIZES[kind];
    const p = at ?? this.nextInsertPoint(width, height);
    const cell = this.graph.insertVertex({
      parent: this.graph.getDefaultParent(),
      position: [this.snap(p.x), this.snap(p.y)],
      size: [width, height],
      value: '',
      style: { ...SHAPE_STYLES[kind] } as CellStyle,
    });
    this.graph.setSelectionCell(cell);
    return cell.getId() as string;
  }

  deleteSelection(): number {
    const cells = this.graph.getSelectionCells();
    if (!cells.length) return 0;
    this.graph.removeCells(cells, true);
    return cells.length;
  }

  selectionIds(): string[] {
    return this.graph.getSelectionCells().map((c) => c.getId() as string);
  }

  getCells(): CellInfo[] {
    const out: CellInfo[] = [];
    const walk = (cell: ReturnType<typeof this.graph.getDefaultParent>) => {
      for (const child of cell.getChildren()) {
        if (child.isVertex() || child.isEdge()) {
          out.push({
            id: child.getId() as string,
            kind: child.isEdge() ? 'edge' : 'vertex',
            label: labelOf(child.getValue()),
            source: child.source?.getId() ?? undefined,
            target: child.target?.getId() ?? undefined,
            attrs: attrsOf(child.getValue()),
          });
        }
        walk(child);
      }
    };
    walk(this.graph.getDataModel().getRoot()!);
    return out;
  }

  updateAttributes(changes: AttributeChange[]): void {
    const model = this.graph.getDataModel();
    // Resolve every change first so a bad id or name throws before anything is applied.
    // Several changes to one cell build on each other.
    const prepared = new Map<NonNullable<ReturnType<typeof model.getCell>>, Element>();
    for (const { id, attrs } of changes) {
      const cell = model.getCell(id);
      if (!cell) throw new Error(`No cell with id "${id}"`);
      prepared.set(cell, withAttributes(prepared.get(cell) ?? cell.getValue(), attrs));
    }
    model.beginUpdate();
    try {
      for (const [cell, value] of prepared) model.setValue(cell, value);
    } finally {
      model.endUpdate();
    }
  }

  select(ids: string[]): void {
    const model = this.graph.getDataModel();
    this.graph.setSelectionCells(ids.map((id) => model.getCell(id)).filter((c): c is NonNullable<typeof c> => !!c));
  }

  exportSvg(margin = 10): SvgExport | null {
    const graph = this.graph;
    const view = graph.getView();
    // Cells that use the default colours would come out light-on-dark in the dark theme; export in the light palette.
    const theme = this.theme;
    if (theme !== 'light') this.setTheme('light');
    try {
      const bounds = graph.getGraphBounds();
      const state = view.getState(graph.getDataModel().getRoot()!);
      if (!state || !bounds.width || !bounds.height) return null;
      const scale = view.scale;
      const w = Math.ceil(bounds.width + 2 * margin * scale);
      const h = Math.ceil(bounds.height + 2 * margin * scale);
      const doc = document.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
      const root = doc.documentElement as unknown as SVGElement;
      root.setAttribute('width', `${w / scale}px`);
      root.setAttribute('height', `${h / scale}px`);
      root.setAttribute('viewBox', `0 0 ${w} ${h}`);
      root.setAttribute('version', '1.1');
      const canvas = new ExportCanvas(root, false);
      canvas.foEnabled = false; // plain <text>: renders anywhere and converts to PDF
      canvas.translate(Math.floor(margin * scale - bounds.x), Math.floor(margin * scale - bounds.y));
      new ImageExport().drawState(state, canvas);
      return { svg: new XMLSerializer().serializeToString(root), width: w / scale, height: h / scale };
    } finally {
      if (theme !== 'light') this.setTheme(theme);
    }
  }

  undo(): void {
    this.graph.stopEditing(true);
    if (this.undoManager.canUndo()) this.undoManager.undo();
  }

  redo(): void {
    this.graph.stopEditing(true);
    if (this.undoManager.canRedo()) this.undoManager.redo();
  }

  canUndo = () => this.undoManager.canUndo();
  canRedo = () => this.undoManager.canRedo();

  setTool(tool: Tool): void {
    this.graph.setConnectable(tool === 'connect');
    if (this.container) this.container.style.cursor = tool === 'connect' ? 'crosshair' : '';
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    const c = PALETTE[theme];
    const stylesheet = this.graph.getStylesheet();
    Object.assign(stylesheet.getDefaultVertexStyle(), { fillColor: c.fill, strokeColor: c.stroke, fontColor: c.text });
    Object.assign(stylesheet.getDefaultEdgeStyle(), { strokeColor: c.stroke, fontColor: c.text });
    if (this.container) this.container.style.background = c.background;
    this.graph.refresh();
  }

  setEdgePreset(preset: EdgePreset): void {
    this.edgePreset = preset;
    const model = this.graph.getDataModel();
    const edges = this.graph.getSelectionCells().filter((c) => c.isEdge());
    if (!edges.length) return;
    model.beginUpdate();
    try {
      for (const edge of edges) {
        const style: Record<string, unknown> = { ...(edge.getStyle() as Record<string, unknown>) };
        for (const key of EDGE_PRESET_KEYS) delete style[key];
        model.setStyle(edge, { ...style, ...EDGE_PRESETS[preset] } as CellStyle);
      }
    } finally {
      model.endUpdate();
    }
  }

  zoomIn = () => void this.graph.zoomIn();
  zoomOut = () => void this.graph.zoomOut();
  zoomReset = () => void this.graph.zoomActual();
  zoomFit = () => void this.graph.getPlugin<FitPlugin>('fit')?.fit();

  subscribe(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.listeners.clear();
    this.graph.destroy();
  }

  private emit(event: EngineEvent) {
    for (const l of this.listeners) l(event);
  }

  private emitHistory() {
    this.emit({ type: 'history', canUndo: this.undoManager.canUndo(), canRedo: this.undoManager.canRedo() });
  }

  private snap(v: number) {
    return Math.round(v / GRID) * GRID;
  }

  /** Centre of the visible area, nudged for each shape added so they do not stack exactly. */
  private nextInsertPoint(width: number, height: number): Point {
    const nudge = (this.added++ % 8) * 40;
    const c = this.container;
    if (!c) return { x: 40 + nudge, y: 40 + nudge };
    const view = this.graph.getView();
    const s = view.scale;
    return {
      x: (c.scrollLeft + c.clientWidth / 2) / s - view.translate.x - width / 2 + nudge,
      y: (c.scrollTop + c.clientHeight / 2) / s - view.translate.y - height / 2 + nudge,
    };
  }
}

