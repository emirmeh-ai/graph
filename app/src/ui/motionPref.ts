import { useCallback, useState } from 'react';

/**
 * Per-user preference (not saved in the diagram file): keep animations playing although the system asks for reduced motion. The
 * default follows the system: with reduced motion on, the animation starts paused and Present shows each scene still.
 */
export const KEEP_MOTION_KEY = 'graph.view.keepMotion';

/** localStorage can throw (private mode, quota, disabled storage); the preference then stays off for the session. */
export function readKeepMotion(): boolean {
  try {
    return localStorage.getItem(KEEP_MOTION_KEY) === 'on';
  } catch {
    return false;
  }
}

export function writeKeepMotion(on: boolean): void {
  try {
    localStorage.setItem(KEEP_MOTION_KEY, on ? 'on' : 'off');
  } catch {
    /* not persisted */
  }
}

/** True when the system asks for reduced motion and the user has not chosen to keep animations on. Read when a show or page starts. */
export function shouldReduceMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && !readKeepMotion();
}

export function useKeepMotionPref(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readKeepMotion);
  const set = useCallback((v: boolean) => {
    setOn(v);
    writeKeepMotion(v);
  }, []);
  return [on, set];
}
