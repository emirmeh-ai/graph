/** Shared by the importers: the `link_speed` attributes for an edge, built the same way the editor writes them. */
import { speedChange } from '../engine/linkSpeed';

/** Both link speed attributes for `text` (canonical form when it parses), or `{}` for blank text. Never contains nulls. */
export function speedAttrs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(speedChange('', text).attrs)) if (v) out[k] = v;
  return out;
}
