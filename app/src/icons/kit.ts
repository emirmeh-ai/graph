/** Shared drawing helpers for the built-in icon sets: 48x48 viewBox, white glyph on a rounded color tile, original geometry only. */
import type { IconCategory, IconDef } from './types';

export const STROKE = '#ffffff';
export const FILL = `fill="${STROKE}" fill-opacity="0.3"`;

/** Tile color per segment: network blue, compute indigo, storage teal, security red, endpoints green. */
const TILE: Record<IconCategory, string> = {
  Network: '#2f6fed',
  'Cloud networking': '#2f6fed',
  'Edge & IoT': '#7a5af8',
  'Compute & storage': '#0e9384',
  'Cloud compute': '#5b50e0',
  'Cloud architecture': '#0e87c9',
  'Cloud data & storage': '#0e9384',
  Datacenter: '#475467',
  Security: '#d92d20',
  'Cloud security & ops': '#d9480f',
  'Cloud integration': '#b54708',
  'Cloud analytics & AI': '#7a3ee0',
  Endpoints: '#2e9a4b',
  'Endpoints & telecom': '#c2410c',
};

export const svg = (body: string, category: IconCategory) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48"><rect width="48" height="48" rx="11" fill="${TILE[category]}"/><g transform="translate(8 8) scale(.667)" fill="none" stroke="${STROKE}" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;

export const icon = (id: string, label: string, category: IconCategory, tags: string[], body: string, role?: string): IconDef => ({
  id,
  label,
  category,
  tags,
  ...(role ? { role } : {}),
  svg: svg(body, category),
});

export const cylinder = (top: number, bottom: number) =>
  `<path ${FILL} d="M9 ${top}v${bottom - top}c0 3 6.7 5 15 5s15-2 15-5V${top}"/><ellipse ${FILL} cx="24" cy="${top}" rx="15" ry="5"/>`;
