import { guard, quote } from '../schedule/schedule';
import type { Comparison } from './diff';
import type { ReviewResult } from './types';
import { LENSES } from './types';

/** Device names and findings come from the user's file, so anything that could be read as Markdown syntax is escaped. */
const md = (s: string): string =>
  s
    .replace(/\r?\n/g, ' ')
    .replace(/[\\`*_{}[\]<>|#~!&]/g, '\\$&')
    // A name that starts like a list item, rule or ordered list, or holds a bare URL, must stay plain text.
    .replace(/^(\s*)([-+=]|\d+\.)/, '$1\\$2')
    .replace(/:\/\//g, ':\\//');

const LENS_LABEL = new Map(LENSES.map((l) => [l.id, l.label]));

/** The design check as a Markdown report: findings by severity, what the check could not see, optionally a comparison. */
export function reviewToMarkdown(result: ReviewResult, title: string, compare?: { baselineName: string; diff: Comparison }): string {
  const out: string[] = [`# Design check: ${md(title)}`, '', `${result.stats.devices} devices, ${result.stats.links} links, ${result.findings.length} findings.`, ''];
  if (result.findings.length === 0) out.push('Nothing to report. That only means the rules found nothing in what is drawn.', '');
  for (const f of result.findings) {
    out.push(`## ${md(f.title)}`, '', `- Lens: ${LENS_LABEL.get(f.lens)}`, `- Severity: ${f.severity}`, `- Confidence: ${f.confidence}`, '', md(f.detail), '', `Investigate: ${md(f.investigate)}`, '');
    if (f.evidence.length) out.push('Evidence:', ...f.evidence.map((e) => `- ${md(e)}`), '');
  }
  out.push('## Evidence limitations', '', ...result.limitations.map((l) => `- ${md(l)}`), '');
  if (compare) {
    const { diff } = compare;
    const list = (label: string, items: Comparison['added']) => (items.length ? [`### ${label}`, '', ...items.map((c) => `- ${c.kind === 'link' ? 'Link' : 'Device'} ${md(c.name)}${c.what.length ? `: ${md(c.what.join('; '))}` : ''}`), ''] : []);
    out.push(`## Compared with ${md(compare.baselineName)}`, '', ...list('Added', diff.added), ...list('Removed', diff.removed), ...list('Changed', diff.changed));
    if (!diff.added.length && !diff.removed.length && !diff.changed.length) out.push('No differences in devices or links.', '');
    out.push(...(diff.newFindings.length ? ['### New findings', '', ...diff.newFindings.map((f) => `- ${md(f.title)}`), ''] : []), ...(diff.resolvedFindings.length ? ['### Resolved findings', '', ...diff.resolvedFindings.map((f) => `- ${md(f.title)}`), ''] : []));
  }
  return out.join('\n');
}

/** One row per finding. Cells that start like a formula are prefixed so a spreadsheet shows them as text. */
export function reviewToCsv(result: ReviewResult): string {
  const rows = [['Lens', 'Severity', 'Confidence', 'Title', 'Detail', 'Investigate', 'Evidence'], ...result.findings.map((f) => [LENS_LABEL.get(f.lens) ?? f.lens, f.severity, f.confidence, f.title, f.detail, f.investigate, f.evidence.join('; ')])];
  return rows.map((r) => r.map((v) => quote(guard(v))).join(',')).join('\r\n') + '\r\n';
}
