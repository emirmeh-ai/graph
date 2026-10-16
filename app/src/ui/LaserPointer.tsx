import { useEffect, useRef } from 'react';

/** Dots in the fading tail, and how far apart in time (ms) the tail samples are. */
const TAIL = 8;
const TAIL_MS = 28;

/**
 * A red laser dot that follows the pointer, with a short fading tail. It covers the presentation, ignores the pointer itself
 * (clicks still reach the surface below, so a click still steps on) and hides the system cursor. The dots are plain elements
 * moved from one animation-frame loop, which stops when the pointer has not moved for a moment.
 */
export function LaserPointer() {
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  useEffect(() => {
    const trail: { x: number; y: number; t: number }[] = [];
    let raf = 0;
    let idle = 0;
    const paint = () => {
      raf = 0;
      const now = performance.now();
      const head = trail[trail.length - 1];
      dots.current.forEach((el, i) => {
        if (!el) return;
        // i = 0 is the head; later dots lag behind by TAIL_MS each.
        const at = now - i * TAIL_MS;
        const p = [...trail].reverse().find((s) => s.t <= at) ?? head;
        if (!p) {
          el.style.opacity = '0';
          return;
        }
        el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
        el.style.opacity = String(Math.max(0, 1 - i / TAIL) * (i === 0 ? 1 : 0.55));
      });
      if (head && now - head.t < TAIL * TAIL_MS + 60) raf = requestAnimationFrame(paint);
    };
    const move = (e: PointerEvent) => {
      trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (trail.length > 64) trail.shift();
      if (!raf) raf = requestAnimationFrame(paint);
      window.clearTimeout(idle);
    };
    window.addEventListener('pointermove', move, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(idle);
    };
  }, []);
  return (
    <div aria-hidden data-testid="laser" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {Array.from({ length: TAIL }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            dots.current[i] = el;
          }}
          className="absolute left-0 top-0 rounded-full bg-red-600 opacity-0"
          style={{ width: i === 0 ? 14 : 10 - i, height: i === 0 ? 14 : 10 - i, boxShadow: i === 0 ? '0 0 10px 3px rgba(220,38,38,0.7)' : undefined }}
        />
      ))}
    </div>
  );
}
