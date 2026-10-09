import { useEffect, useRef, useState } from 'react';
import { Button } from './controls';

/** Set once the note is dismissed. localStorage can throw (private mode, disabled storage); the note then shows each session. */
export const WELCOME_KEY = 'graph.welcome.dismissed';

export function readWelcomeDismissed(): boolean {
  try {
    return localStorage.getItem(WELCOME_KEY) === '1';
  } catch {
    return false;
  }
}

function writeWelcomeDismissed(): void {
  try {
    localStorage.setItem(WELCOME_KEY, '1');
  } catch {
    /* not persisted */
  }
}

/** One-time, non-modal note about where the work lives. Same placement and chrome contract as UpdatePrompt. */
export function WelcomeNote({ onShownChange }: { onShownChange?: (shown: boolean) => void }) {
  const [dismissed, setDismissed] = useState(readWelcomeDismissed);
  const shown = !dismissed;
  const report = useRef(onShownChange);
  report.current = onShownChange;
  useEffect(() => {
    report.current?.(shown);
  }, [shown]);

  if (!shown) return null;
  return (
    <div
      role="region"
      aria-label="Welcome"
      data-chrome="bottom"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-border bg-raised px-3 py-1 text-body text-text md:rounded-card md:border"
    >
      <span>Your work is saved in this browser only, with no account and no server. Use Save to keep a .drawio file.</span>
      <Button
        variant="outline"
        onClick={() => {
          writeWelcomeDismissed();
          setDismissed(true);
        }}
      >
        Dismiss
      </Button>
    </div>
  );
}
