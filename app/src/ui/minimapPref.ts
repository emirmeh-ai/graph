import { useCallback, useState } from 'react';

/** Per-user view preference: show the minimap (md and up). Default on. */
export const MINIMAP_KEY = 'graph.minimap.open';

/** localStorage can throw (private mode, quota, disabled storage); the preference then just stays on for the session. */
export function readMinimapPref(): boolean {
  try {
    return localStorage.getItem(MINIMAP_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeMinimapPref(open: boolean): void {
  try {
    localStorage.setItem(MINIMAP_KEY, open ? 'on' : 'off');
  } catch {
    /* not persisted */
  }
}

export function useMinimapPref(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(readMinimapPref);
  const set = useCallback((v: boolean) => {
    setOpen(v);
    writeMinimapPref(v);
  }, []);
  return [open, set];
}
