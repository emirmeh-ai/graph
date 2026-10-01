import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { EditorController } from '../state/editor';
import { IconButton } from './controls';

/** Info toasts go away on their own. */
const INFO_NOTICE_MS = 8000;

/**
 * The notice toast (visual only: Notices announces the text through its persistent live regions, so the toast itself is not
 * one, or the message would be read twice). It floats above the status pill, so a message never shifts the canvas. Errors stay until dismissed; info
 * notices dismiss themselves after a while, but the timer is paused while the pointer is over the toast or focus is inside it
 * (WCAG 2.2.1), and restarts in full when that ends.
 */
export function NoticeToast({ notice, onDismiss, durationMs = INFO_NOTICE_MS }: { notice: { kind: 'error' | 'info'; text: string }; onDismiss: () => void; durationMs?: number }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (notice.kind === 'error' || paused) return;
    const t = setTimeout(() => dismiss.current(), durationMs);
    return () => clearTimeout(t);
  }, [notice, paused, durationMs]);
  return (
    <div
      data-kind={notice.kind}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      className={`pointer-events-auto flex w-fit max-w-[min(34rem,calc(100vw-1.5rem))] items-start gap-2 rounded-field border bg-raised py-1.5 pl-3 pr-1.5 text-body text-text shadow-float ${
        notice.kind === 'error' ? 'border-danger' : 'border-border'
      }`}
    >
      <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notice.kind === 'error' ? 'bg-danger' : 'bg-accent'}`} />
      <span className="min-w-0 flex-1 py-0.5">{notice.text}</span>
      <IconButton label="Dismiss message" icon="close" onClick={onDismiss} />
    </div>
  );
}

/** Delay between emptying a live region and filling it, so a repeat of the same text is announced again. */
const REANNOUNCE_MS = 50;

/**
 * A live region that is always mounted (a region inserted together with its text is often not announced). Its text follows the
 * notice: emptied and then refilled for every new notice object, so the same sentence twice in a row is read twice.
 */
function LiveRegion({ role, notice }: { role: 'status' | 'alert'; notice: { text: string } | null }) {
  const [text, setText] = useState('');
  useEffect(() => {
    setText('');
    if (!notice) return;
    const t = setTimeout(() => setText(notice.text), REANNOUNCE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  return (
    <div role={role} className="sr-only">
      {text}
    </div>
  );
}

/**
 * Renders the controller's current notice as a toast, and announces it: info notices politely (role=status), errors
 * assertively (role=alert). The toast is keyed by text so a new message restarts the timer.
 */
export function Notices({ controller }: { controller: EditorController }) {
  const notice = useStore(controller.store, (s) => s.notice);
  return (
    <>
      <LiveRegion role="status" notice={notice?.kind === 'info' ? notice : null} />
      <LiveRegion role="alert" notice={notice?.kind === 'error' ? notice : null} />
      {notice && <NoticeToast key={notice.text} notice={notice} onDismiss={() => controller.dismissNotice()} />}
    </>
  );
}
