import { useCallback, useEffect, useState } from 'react';
import type { CanvasBackground, DiagramEngine } from '../engine/DiagramEngine';

/** Per-user view preferences (not saved in the diagram file): the canvas pattern and snapping to the grid. */
export const BACKGROUND_KEY = 'graph.view.background';
export const SNAP_KEY = 'graph.view.snap';
/** Editing default kept with the view preferences: new connectors start with an animated flow. Default off. */
export const DEFAULT_FLOW_KEY = 'graph.edit.defaultFlow';

export const BACKGROUNDS: { value: CanvasBackground; label: string }[] = [
  { value: 'lines', label: 'Lines' },
  { value: 'dots', label: 'Dots' },
  { value: 'cross', label: 'Crosses' },
  { value: 'none', label: 'None' },
];

const isBackground = (v: unknown): v is CanvasBackground => BACKGROUNDS.some((b) => b.value === v);

/** localStorage can throw (private mode, quota, disabled storage); the preference then just keeps its default for the session. */
export function readBackgroundPref(): CanvasBackground {
  try {
    const v = localStorage.getItem(BACKGROUND_KEY);
    return isBackground(v) ? v : 'lines';
  } catch {
    return 'lines';
  }
}

export function readSnapPref(): boolean {
  try {
    return localStorage.getItem(SNAP_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function readDefaultFlowPref(): boolean {
  try {
    return localStorage.getItem(DEFAULT_FLOW_KEY) === 'on';
  } catch {
    return false;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not persisted */
  }
}

/** The two preferences as state plus setters that persist them; both are pushed to the engine whenever it or a value changes. */
export function useCanvasPrefs(engine: DiagramEngine | undefined) {
  const [background, setBackgroundState] = useState(readBackgroundPref);
  const [snap, setSnapState] = useState(readSnapPref);
  const [defaultFlow, setDefaultFlowState] = useState(readDefaultFlowPref);
  const setBackground = useCallback((v: CanvasBackground) => {
    setBackgroundState(v);
    write(BACKGROUND_KEY, v);
  }, []);
  const setSnap = useCallback((v: boolean) => {
    setSnapState(v);
    write(SNAP_KEY, v ? 'on' : 'off');
  }, []);
  useEffect(() => engine?.setCanvasBackground(background), [engine, background]);
  const setDefaultFlow = useCallback((v: boolean) => {
    setDefaultFlowState(v);
    write(DEFAULT_FLOW_KEY, v ? 'on' : 'off');
  }, []);
  useEffect(() => engine?.setSnapToGrid(snap), [engine, snap]);
  useEffect(() => engine?.setDefaultFlowForNewEdges(defaultFlow), [engine, defaultFlow]);
  return { background, setBackground, snap, setSnap, defaultFlow, setDefaultFlow };
}
