import { useCallback, useEffect, useState } from 'react';
import type { DiagramEngine } from '../engine/DiagramEngine';

/** Per-user view preference (not saved in the diagram file): draw the link speed badge on connectors. Default on. */
export const SPEED_BADGES_KEY = 'graph.view.speedBadges';

/** localStorage can throw (private mode, quota, disabled storage); the preference then just stays on for the session. */
export function readSpeedBadgesPref(): boolean {
  try {
    return localStorage.getItem(SPEED_BADGES_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeSpeedBadgesPref(visible: boolean): void {
  try {
    localStorage.setItem(SPEED_BADGES_KEY, visible ? 'on' : 'off');
  } catch {
    /* not persisted */
  }
}

/** The engine method the badge layer adds; optional so the UI works before and without it. */
type BadgeEngine = DiagramEngine & { setSpeedBadgesVisible?: (visible: boolean) => void };

/** The preference as state plus a setter that also persists it, and pushes it to the engine whenever the engine or value changes. */
export function useSpeedBadgesPref(engine: DiagramEngine | undefined): [boolean, (visible: boolean) => void] {
  const [visible, setVisible] = useState(readSpeedBadgesPref);
  const set = useCallback((v: boolean) => {
    setVisible(v);
    writeSpeedBadgesPref(v);
  }, []);
  useEffect(() => {
    (engine as BadgeEngine | undefined)?.setSpeedBadgesVisible?.(visible);
  }, [engine, visible]);
  return [visible, set];
}
