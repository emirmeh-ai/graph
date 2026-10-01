import type { HTMLAttributes, Ref } from 'react';

/**
 * The surface of every floating chrome piece (toolbar groups, rail, flyout, inspector, status pill). The layout wrapper is
 * pointer-events-none so the canvas below stays usable; a card turns pointer events back on for itself.
 *
 * `flatBelowMd`: the toolbar groups are cards from md up and plain, in-flow toolbar content below md (no floating on phones).
 * `data-chrome` marks where a card sits ("top" | "left" | "right" | "bottom"); useFreeArea measures those to find the free canvas area.
 */
export type ChromeZone = 'top' | 'left' | 'right' | 'bottom';

export function FloatingCard({
  pill,
  flatBelowMd,
  zone,
  className = '',
  ref,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { pill?: boolean; flatBelowMd?: boolean; zone?: ChromeZone; ref?: Ref<HTMLDivElement> }) {
  // Full class names written out so Tailwind's scanner sees them.
  const surface = flatBelowMd
    ? `md:pointer-events-auto md:border md:border-border md:bg-raised md:shadow-float ${pill ? 'md:rounded-pill' : 'md:rounded-card'}`
    : `pointer-events-auto border border-border bg-raised shadow-float ${pill ? 'rounded-pill' : 'rounded-card'}`;
  return <div ref={ref} data-chrome={zone} className={`${surface} ${className}`} {...rest} />;
}
