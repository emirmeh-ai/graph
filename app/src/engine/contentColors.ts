/**
 * Dark-theme handling of diagram content. Colours the author set are content and never change with the theme.
 * Only cells without an explicit fill, stroke or font colour take the theme default. A label or stroke with no
 * explicit colour on an explicit fill gets black or white by the fill's luminance (draw.io "automatic").
 */
export interface ThemeDefaults {
  fill: string;
  stroke: string;
  text: string;
}

type ColourStyle = { fillColor?: unknown; strokeColor?: unknown; fontColor?: unknown };

/** #rgb or #rrggbb to relative luminance (WCAG); null for anything else (none, default, named colours). */
export function luminanceOf(colour: unknown): number | null {
  if (typeof colour !== 'string') return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const lin = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** Black or white, whichever contrasts more with the fill. */
export function autoInk(fill: string): '#000000' | '#ffffff' | null {
  const l = luminanceOf(fill);
  if (l === null) return null;
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#000000' : '#ffffff';
}

/**
 * Resolved style of a cell in the dark theme. `merged` is the style with the theme defaults applied, `authored` the
 * same cell's style resolved without defaults (so a key is present only when the file set it).
 */
export function applyContentColours<T extends ColourStyle>(merged: T, authored: ColourStyle, dark: ThemeDefaults, isEdge: boolean): T {
  const fillKey = authored.fillColor !== undefined;
  const ink = !isEdge && fillKey && typeof authored.fillColor === 'string' ? autoInk(authored.fillColor) : null;
  const out = { ...merged };
  if (!isEdge) out.fillColor = fillKey ? authored.fillColor : dark.fill;
  if (authored.strokeColor === undefined) out.strokeColor = ink ?? dark.stroke;
  else out.strokeColor = authored.strokeColor;
  if (authored.fontColor === undefined) out.fontColor = ink ?? dark.text;
  else out.fontColor = authored.fontColor;
  // The stylesheet merge drops an explicit "none"; do the same so both themes resolve alike.
  for (const k of ['fillColor', 'strokeColor', 'fontColor'] as const) if (out[k] === 'none') delete out[k];
  return out;
}

/**
 * Light theme: the stylesheet default label colour is dark, which is unreadable on an authored dark fill. Where the file
 * gives a fill but no font colour, use black or white by the fill's luminance, as the dark theme does, so the screen and the
 * SVG export (always rendered light) agree. Light fills still resolve to black.
 */
export function applyLightInk<T extends ColourStyle>(merged: T, authored: ColourStyle): T {
  if (authored.fontColor !== undefined || typeof authored.fillColor !== 'string') return merged;
  const ink = autoInk(authored.fillColor);
  return ink ? { ...merged, fontColor: ink } : merged;
}
