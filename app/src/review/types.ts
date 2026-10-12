export type Lens = 'reliability' | 'security' | 'performance' | 'network';
export type Level = 'high' | 'medium' | 'low';

/** One thing the design check noticed. Prose is for people; `id` and `ruleId` are stable and are what tests compare. */
export interface Finding {
  /** `ruleId:` plus the sorted cell ids, so the same problem keeps its id between runs. */
  id: string;
  ruleId: string;
  lens: Lens;
  severity: Level;
  /** How sure the rule is that this is a real problem, given how it learned the roles and speeds it used. */
  confidence: Level;
  title: string;
  detail: string;
  /** What a person should look at to settle it. */
  investigate: string;
  /** Cells the finding is about (devices and links); Focus selects these. */
  cellIds: string[];
  /** The facts the rule used, one short line each (attribute, role source, numbers). */
  evidence: string[];
}

export interface ReviewResult {
  findings: Finding[];
  /** Why the findings cannot be taken as proof; always shown with them. */
  limitations: string[];
  stats: { devices: number; links: number };
  /** Device id to the name shown for it, so views need no second pass over the diagram. */
  names: Map<string, string>;
}

export const LENSES: { id: Lens; label: string }[] = [
  { id: 'reliability', label: 'Reliability' },
  { id: 'network', label: 'Network' },
  { id: 'performance', label: 'Performance' },
  { id: 'security', label: 'Security' },
];

const LEVEL_RANK: Record<Level, number> = { high: 0, medium: 1, low: 2 };
export const levelRank = (l: Level): number => LEVEL_RANK[l];
