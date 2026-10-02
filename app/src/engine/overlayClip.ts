const NS = 'http://www.w3.org/2000/svg';
const BIG = 1e6;

/** A rectangle in the coordinate space of `overlayHost()`. */
export interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let counter = 0;

/**
 * Clips `g` so nothing it draws shows inside `rects` (even-odd: one huge rectangle minus the label boxes), which lets an
 * edge-label pill hide the animation dots and badges under it. No rects: no clip at all. Cheap to call repeatedly; the
 * path is only rewritten when it changes.
 */
export function applyLabelClip(g: SVGGElement, rects: readonly LabelRect[]): void {
  let clip = g.querySelector(':scope > clipPath[data-label-clip]') as SVGClipPathElement | null;
  if (rects.length === 0) {
    if (clip) {
      clip.remove();
      g.removeAttribute('clip-path');
    }
    return;
  }
  if (!clip) {
    clip = document.createElementNS(NS, 'clipPath') as SVGClipPathElement;
    clip.setAttribute('data-label-clip', '');
    clip.setAttribute('id', `label-clip-${++counter}`);
    clip.appendChild(document.createElementNS(NS, 'path'));
    g.prepend(clip);
    g.setAttribute('clip-path', `url(#${clip.getAttribute('id')})`);
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  let d = `M${-BIG} ${-BIG}H${BIG}V${BIG}H${-BIG}Z`;
  for (const r of rects) d += `M${r1(r.x)} ${r1(r.y)}h${r1(r.w)}v${r1(r.h)}h${r1(-r.w)}Z`;
  const path = clip.firstChild as SVGPathElement;
  path.setAttribute('clip-rule', 'evenodd');
  if (path.getAttribute('d') !== d) path.setAttribute('d', d);
}
