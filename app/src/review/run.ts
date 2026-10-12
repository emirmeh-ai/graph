import type { CellInfo } from '../engine/DiagramEngine';
import { buildGraph } from './graph';
import { RULES } from './rules';
import { levelRank, type Finding, type ReviewResult } from './types';

const BASE_LIMITS = [
  'The check reads only what is drawn. Redundancy, firewalls and traffic that live outside the diagram are invisible to it.',
  'A finding is a question to settle, not proof of an outage.',
];

/** Runs every rule over the diagram. Pure: the same cells give the same findings in the same order. */
export function runReview(cells: readonly CellInfo[]): ReviewResult {
  const g = buildGraph(cells);
  const findings: Finding[] = RULES.flatMap((rule) => rule(g));
  findings.sort((a, b) => levelRank(a.severity) - levelRank(b.severity) || levelRank(a.confidence) - levelRank(b.confidence) || a.id.localeCompare(b.id));

  const limitations = [...BASE_LIMITS];
  const unknown = [...g.nodes.values()].filter((n) => n.guess.role === 'unknown').length;
  if (unknown) limitations.push(`${unknown} of ${g.nodes.size} devices have no role the check could read, so rules that depend on roles skip them. Set a role in the properties panel.`);
  const unspeeded = g.edges.filter((e) => e.bps === null).length;
  if (g.edges.length && unspeeded) limitations.push(`${unspeeded} of ${g.edges.length} links have no link speed; speed checks skip the devices around them.`);
  return { findings, limitations, stats: { devices: g.nodes.size, links: g.edges.length }, names: new Map([...g.nodes].map(([id, n]) => [id, n.name])) };
}
