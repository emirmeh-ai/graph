import type { IconDef } from './types';

/** Lower case, accents removed, every run of other characters one space: "Pub/Sub", "pub-sub" and "pub sub" read the same. */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Provider names in front of a service name ("azure functions", "aws lambda"): the icons are vendor-neutral, so they carry no brand word. */
const PROVIDER_WORDS = new Set(['aws', 'amazon', 'azure', 'microsoft', 'gcp', 'google', 'cloudflare', 'ibm', 'oracle', 'alibaba']);

/**
 * Whether an icon answers a search. Every word the user typed must appear somewhere in the icon's label, category or tags, in any
 * order, and inside a word is enough ("bal" finds "balancer"). A name typed without spaces ("route53") finds its spaced form. A
 * provider word typed with other words ("azure functions") is ignored unless the icon carries it. An empty query matches everything.
 */
export function matchesIcon(icon: Pick<IconDef, 'label' | 'category' | 'tags'>, query: string): boolean {
  const typed = normalizeSearch(query).split(' ').filter(Boolean);
  if (!typed.length) return true;
  const haystack = ` ${normalizeSearch(`${icon.label} ${icon.category} ${icon.tags.join(' ')}`)} `;
  const squashed = haystack.replace(/ /g, '');
  const rest = typed.filter((w) => !PROVIDER_WORDS.has(w) || haystack.includes(` ${w}`));
  const words = typed.length > 1 && rest.length ? rest : typed;
  return words.every((w) => haystack.includes(w) || squashed.includes(w));
}
