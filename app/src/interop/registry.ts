/**
 * The importers, by id. Each loads lazily, so a format's parser (and its dependencies) is only fetched when used.
 * An importer turns raw input into finished draw.io pages plus warnings; it never touches the editor.
 */

export type ImportKind = 'mermaid' | 'terraform' | 'neighbors' | 'vsdx' | 'lucid' | 'trace';

export interface ImportInput {
  /** File name, or a label such as "pasted text"; used for sniffing and messages. */
  name: string;
  text?: string;
  bytes?: Uint8Array;
  /** Importer-specific settings, for example the local device name for CDP/LLDP output. */
  options?: Record<string, string>;
}

export interface ImportedPage {
  name: string;
  /** A complete `<mxGraphModel>`. */
  modelXml: string;
}

export interface ImportOutput {
  pages: ImportedPage[];
  /** Things skipped or approximated; shown to the user after the import. */
  warnings: string[];
}

export interface Importer {
  import(input: ImportInput): Promise<ImportOutput>;
}

export interface ImporterEntry {
  id: ImportKind;
  label: string;
  /** Lower-case, with the dot. */
  extensions: string[];
  /** True when the input is bytes (a zip) rather than text. */
  binary: boolean;
  /** Cheap content check on the first part of the input; must not throw. */
  sniff(head: string): boolean;
  load(): Promise<Importer>;
}

const notImplemented = (id: string): Importer => ({
  import: () => Promise.reject(new Error(`${id} import: not implemented`)),
});

/** Each `load` is replaced by a dynamic `import()` of the real importer when that work package lands. */
export const IMPORTERS: readonly ImporterEntry[] = [
  {
    id: 'mermaid',
    label: 'Mermaid',
    extensions: ['.mmd', '.mermaid'],
    binary: false,
    sniff: (head) => /^\s*(?:%%[^\n]*\n\s*)*(?:graph|flowchart)\s+(?:TB|TD|BT|RL|LR)\b/i.test(head),
    load: async () => (await import('./mermaid')).mermaidImporter,
  },
  {
    id: 'terraform',
    label: 'Terraform (terraform show -json)',
    extensions: ['.json'],
    binary: false,
    sniff: (head) => /"format_version"\s*:/.test(head) && /"terraform_version"|"planned_values"|"values"/.test(head),
    load: async () => (await import('./terraform')).terraformImporter,
  },
  {
    id: 'neighbors',
    label: 'CDP/LLDP neighbours',
    extensions: ['.txt', '.log'],
    binary: false,
    sniff: (head) => /Device ID\s*:|System Name\s*:|Local Intf|Local Port/i.test(head),
    load: async () => (await import('./neighbors')).neighborsImporter,
  },
  {
    id: 'vsdx',
    label: 'Visio (.vsdx)',
    extensions: ['.vsdx'],
    binary: true,
    // A zip: "PK\x03\x04". The head of a binary file is passed through latin1.
    sniff: (head) => head.startsWith('PK\u0003\u0004'),
    load: async () => (await import('./vsdx')).vsdxImporter,
  },
  {
    id: 'lucid',
    label: 'Lucidchart CSV',
    extensions: ['.csv'],
    binary: false,
    sniff: (head) => /line ?source/i.test(head) && /line ?destination/i.test(head),
    load: async () => (await import('./lucid')).lucidImporter,
  },
  {
    // The head is read as latin1, so a UTF-8 byte order mark shows as three characters before the brace.
    id: 'trace',
    label: 'Request trace (HAR or OpenTelemetry JSON)',
    extensions: ['.har', '.json'],
    binary: false,
    sniff: (head) => /^(?:\u00ef\u00bb\u00bf)?\s*\{\s*"log"\s*:/.test(head) || /"resourceSpans"\s*:/.test(head),
    load: async () => (await import('./trace')).traceImporter,
  },
];

export function importerById(id: ImportKind): ImporterEntry {
  const entry = IMPORTERS.find((i) => i.id === id);
  if (!entry) throw new Error(`Unknown importer "${id}"`);
  return entry;
}

/** Picks an importer for a file: content first (specific), then the extension. Undefined when nothing fits. */
export function detectImporter(name: string, head: string): ImporterEntry | undefined {
  const bySniff = IMPORTERS.find((i) => i.sniff(head));
  if (bySniff) return bySniff;
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  const byExt = IMPORTERS.filter((i) => i.extensions.includes(ext));
  return byExt.length === 1 ? byExt[0] : undefined;
}

/** Every extension an import file picker should accept. */
export const IMPORT_EXTENSIONS: readonly string[] = [...new Set(IMPORTERS.flatMap((i) => i.extensions))];
