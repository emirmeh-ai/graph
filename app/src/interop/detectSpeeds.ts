/**
 * "Detect speeds from labels": for connectors whose label states one speed ("10G fibre", "1000BASE-T uplink",
 * "100 Mbps"), set the link speed. Pure; the caller supplies the cells and applies the changes.
 *
 * Rules, deliberately conservative:
 *  - only edges that have no link speed yet (nothing typed is overwritten);
 *  - the label must hold exactly one distinct speed. "10G fibre / 1G backup" is skipped, as is a label with no speed;
 *  - a bare unit letter counts only for G and T ("10G"); M and k need a "b" ("100Mb", "100 Mbps"), because "10M" is as
 *    likely to be ten metres of cable; "10GB" is bytes and does not count;
 *  - interface names in a label ("Gi0/1") are ports, not a statement of the link speed, and are ignored.
 *
 * Exported:
 *   detectSpeedChanges(cells): { changes: AttributeChange[]; count: number }   pure
 *   detectSpeedsFromLabels(engine): number                                      applies as ONE undo step; returns the count
 */
import type { AttributeChange, CellInfo, DiagramEngine } from '../engine/DiagramEngine';
import { htmlToText } from '../engine/htmlText';
import { LINK_SPEED_ATTR, LINK_SPEED_BPS_ATTR, parseSpeed, speedChange } from '../engine/linkSpeed';

const MAX_LABEL = 500;
// Number, optional space, then G/T alone or any of k/M/G/T followed by a bit unit. Linear: bounded repeats, no nesting.
const RATE = /(?<![\w.,])(\d{1,4}(?:[.,]\d{1,3})? ?(?:[kKmMgGtT](?:[Bb]its?\/s|[Bb]its?|[Bb]ps|[Bb]\/s|[Bb])|[GT]))(?![\w])/g;
const MEDIA = /(?<!\w)(\d{1,4}(?:\.\d)?[Gg]?BASE-[A-Za-z0-9./-]{1,24})/gi;

/** The single speed a label states, as its token text, or null when it states none or more than one. */
export function singleSpeedIn(label: string): string | null {
  const text = label.slice(0, MAX_LABEL);
  let token: string | null = null;
  let bps = 0;
  for (const re of [RATE, MEDIA]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const p = parseSpeed(m[1]);
      if (!p) continue;
      if (token !== null && p.bps !== bps) return null;
      token ??= m[1];
      bps = p.bps;
    }
  }
  return token;
}

export function detectSpeedChanges(cells: readonly CellInfo[]): { changes: AttributeChange[]; count: number } {
  const changes: AttributeChange[] = [];
  for (const c of cells) {
    if (c.kind !== 'edge' || c.free || c.attrs[LINK_SPEED_ATTR] || c.attrs[LINK_SPEED_BPS_ATTR]) continue;
    const token = singleSpeedIn(htmlToText(c.label.slice(0, 4 * MAX_LABEL), false));
    if (token) changes.push(speedChange(c.id, token));
  }
  return { changes, count: changes.length };
}

/** Menu action: detects and writes in one `updateAttributes` call (one undo step). Returns how many connectors were set. */
export function detectSpeedsFromLabels(engine: Pick<DiagramEngine, 'getCells' | 'updateAttributes'>): number {
  const { changes, count } = detectSpeedChanges(engine.getCells());
  if (count) engine.updateAttributes(changes);
  return count;
}
