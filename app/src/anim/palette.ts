/**
 * Flow colours that keep 3:1 contrast against the canvas in both themes (checked in test/anim-contrast.test.ts).
 * Canvas backgrounds are the ones the engine paints: light `#ffffff`, dark `#111827`.
 */
export const CANVAS_BACKGROUND = { light: '#ffffff', dark: '#111827' } as const;

export const FLOW_PALETTE: readonly { name: string; hex: string }[] = [
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Green', hex: '#15803d' },
  { name: 'Orange', hex: '#c2410c' },
  { name: 'Purple', hex: '#9333ea' },
  { name: 'Teal', hex: '#0e7490' },
  { name: 'Pink', hex: '#db2777' },
];
