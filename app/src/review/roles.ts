import type { CellInfo } from '../engine/DiagramEngine';
import type { Level } from './types';

/**
 * What a device does in the design, as far as the check can tell. Roles in real files are free text ("leaf", "spine",
 * "wan"), so both the `role` attribute and the label are matched against word lists. A role read from the attribute is
 * `high` confidence, one guessed from the label `medium`, none `low`.
 */
export type Role = 'wan' | 'firewall' | 'router' | 'core' | 'distribution' | 'access' | 'switch' | 'server' | 'workstation' | 'unknown';

export interface RoleGuess {
  role: Role;
  confidence: Level;
  source: 'attribute' | 'label' | 'none';
}

// Order matters: the first match wins ("Core Switch" is core, not switch).
const WORDS: ReadonlyArray<[Role, RegExp]> = [
  ['firewall', /fire ?wall|\bfw\b|\basa\b|palo ?alto|fortigate/],
  ['core', /\bcore\b|\bspine\b|backbone/],
  ['distribution', /distribution|aggregat|\bdist\b|\bagg\b/],
  ['access', /\baccess\b|\bleaf\b|\btor\b|\bedge switch\b/],
  // A device word beats a place word: "Public Web Server" is a server, "Cloud Storage" is storage.
  ['server', /server|\bsrv\b|database|\bdb\b|storage|\bnas\b|\bsan\b|vmware|esxi/],
  ['wan', /\bwan\b|internet|\bisp\b/],
  ['router', /router|\brtr\b|gateway/],
  ['switch', /switch|\bsw\b/],
  ['workstation', /\bpc\b|workstation|laptop|desktop|printer|\bphone\b/],
  ['wan', /\bexternal\b|\bpublic\b|\bcloud\b/],
];

function match(text: string): Role | null {
  const t = text.toLowerCase();
  for (const [role, re] of WORDS) if (re.test(t)) return role;
  return null;
}

export function guessRole(cell: CellInfo, name: string): RoleGuess {
  const fromAttr = match(cell.attrs.role ?? '');
  if (fromAttr) return { role: fromAttr, confidence: 'high', source: 'attribute' };
  const fromLabel = match(`${cell.attrs.hostname ?? ''} ${name}`);
  if (fromLabel) return { role: fromLabel, confidence: 'medium', source: 'label' };
  return { role: 'unknown', confidence: 'low', source: 'none' };
}

/** Position in a three-tier design, smaller is closer to the outside world; null when the role says nothing about it. */
export const TIER: Partial<Record<Role, number>> = { wan: 0, firewall: 1, router: 1, core: 1, distribution: 2, access: 3 };
