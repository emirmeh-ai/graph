import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { Button, IconButton, Input, Select, type ButtonVariant } from '../controls';
import { ICON_NAMES, Icon } from '../Icon';
import { MenuButton, MenuList, type MenuEntry } from '../MenuButton';

/**
 * Dev-only visual sheet: every Button variant x state, fields, icon buttons, menus, tooltip and the icon set, in light and dark
 * side by side. Open /sheet.html while `npm run dev` runs. Not part of the production build (see sheet.html).
 *
 * Hover and active cannot be forced from script, so those two columns carry the same token classes the real
 * `enabled:hover:` / `enabled:active:` rules apply (keep in sync with VARIANTS in controls.tsx); move the pointer over the
 * first column to see the real thing. Focus is drawn with the same outline rule index.css applies to :focus-visible.
 */
const VARIANTS: ButtonVariant[] = ['ghost', 'outline', 'primary', 'danger'];
const HOVER: Record<ButtonVariant, string> = { ghost: 'bg-panel', outline: 'bg-panel', primary: 'brightness-110', danger: 'bg-danger/10' };
const ACTIVE: Record<ButtonVariant, string> = { ghost: 'bg-border', outline: 'bg-border', primary: 'brightness-90', danger: 'bg-danger/20' };
const FOCUS = 'outline-2 outline-offset-1 outline-ring';

const MENU: MenuEntry[] = [
  { value: 'new', label: 'New', shortcut: 'Ctrl+N' },
  { value: 'open', label: 'Open...', shortcut: 'Ctrl+O' },
  { separator: true },
  { value: 'grid', label: 'Show grid', checked: true, shortcut: 'G' },
  { value: 'snap', label: 'Snap to grid', checked: false },
  { separator: true },
  { value: 'del', label: 'Delete (disabled)', disabled: true, shortcut: 'Del' },
];

function Cell({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      {children}
      {label && <span className="text-micro text-text-muted">{label}</span>}
    </div>
  );
}

function Board({ dark }: { dark: boolean }) {
  return (
    <section className={`${dark ? 'dark' : ''} min-w-0 flex-1 bg-canvas p-6 text-text`} aria-label={dark ? 'Dark theme' : 'Light theme'}>
      <h2 className="mb-4 text-title font-semibold">{dark ? 'Dark' : 'Light'}</h2>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Buttons: variant x state</h3>
      <div className="mb-6 grid grid-cols-[auto_repeat(7,auto)] items-center gap-x-3 gap-y-3 rounded-card border border-border bg-raised p-4 shadow-float">
        {['', 'rest', 'hover', 'active', 'pressed', 'focus-visible', 'disabled', 'loading'].map((h) => (
          <span key={h} className="text-micro text-text-muted">
            {h}
          </span>
        ))}
        {VARIANTS.map((v) => (
          <Row key={v} v={v} />
        ))}
      </div>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Icon buttons (hover or focus for the tooltip)</h3>
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-card border border-border bg-raised p-4 shadow-float">
        <IconButton label="Undo" icon="undo" title="Undo (Ctrl+Z)" />
        <IconButton label="Redo" icon="redo" title="Redo (Ctrl+Y)" />
        <IconButton label="Select" icon="select" title="Select (V)" active />
        <IconButton label="Connect" icon="connect" title="Connect (C)" />
        <IconButton label="Export" icon="download" variant="primary" title="Export" />
        <IconButton label="Delete" icon="trash" variant="danger" title="Delete selection (Del)" />
        <IconButton label="Disabled" icon="lock" disabled title="Disabled" />
        <IconButton label="Busy" icon="play" loading title="Busy" />
      </div>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Fields</h3>
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-card border border-border bg-raised p-4 shadow-float">
        <Input aria-label="Text field" placeholder="Search" />
        <Input aria-label="Numeric field" className="w-20 font-mono" defaultValue="128" />
        <Input aria-label="Disabled field" disabled defaultValue="Disabled" />
        <Select aria-label="Select">
          <option>Orthogonal</option>
          <option>Straight</option>
        </Select>
      </div>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Menu (live button, static list)</h3>
      <div className="mb-6 flex flex-wrap items-start gap-6 rounded-card border border-border bg-raised p-4 shadow-float">
        <Cell label="live: click, arrows, Escape">
          <MenuButton
            label="File"
            onSelect={() => undefined}
            items={MENU}
            title="File actions"
          >
            File
          </MenuButton>
        </Cell>
        <Cell label="28px rows, check column, mono shortcuts, 9px separators">
          <MenuList label="Static preview" items={MENU} onPick={() => undefined} />
        </Cell>
        <Cell label="highlighted row (hover/focus look)">
          <div className="rounded-field border border-border bg-raised p-1 text-body">
            <div className="flex h-7 min-w-44 items-center gap-2 rounded-control bg-accent-soft px-2 text-accent-text">
              <span className="flex-1">Highlighted</span>
              <kbd className="font-mono text-micro text-text-muted">Ctrl+H</kbd>
            </div>
          </div>
        </Cell>
      </div>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Tooltip chip (static copy of the real classes)</h3>
      <div className="mb-6 flex gap-4 rounded-card border border-border bg-raised p-4 shadow-float">
        <span className="flex items-center gap-2 rounded-control bg-text px-2 py-1 text-small text-canvas shadow-float">
          <span>Undo</span>
          <kbd className="font-mono text-micro font-medium opacity-80">Ctrl+Z</kbd>
        </span>
        <span className="flex items-center gap-2 rounded-control bg-text px-2 py-1 text-small text-canvas shadow-float">
          <span>Fit to window</span>
        </span>
      </div>

      <h3 className="mb-2 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Icon set (placeholder artwork)</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 rounded-card border border-border bg-raised p-4 shadow-float">
        {ICON_NAMES.map((n) => (
          <div key={n} className="flex flex-col items-center gap-1 text-micro text-text-muted">
            <Icon name={n} size={20} className="text-text" />
            {n}
          </div>
        ))}
      </div>
    </section>
  );
}

function Row({ v }: { v: ButtonVariant }) {
  return (
    <>
      <span className="text-small font-medium">{v}</span>
      <Button variant={v} title="Real hover tooltip (Ctrl+K)">
        Label
      </Button>
      <Button variant={v} className={HOVER[v]} tabIndex={-1}>
        Label
      </Button>
      <Button variant={v} className={ACTIVE[v]} tabIndex={-1}>
        Label
      </Button>
      <Button variant={v} active>
        Label
      </Button>
      <Button variant={v} className={FOCUS} tabIndex={-1}>
        Label
      </Button>
      <Button variant={v} disabled>
        Label
      </Button>
      <Button variant={v} loading>
        Label
      </Button>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="h-full overflow-auto">
      <div className="flex min-h-full flex-col md:flex-row">
        <Board dark={false} />
        <Board dark />
      </div>
    </div>
  </StrictMode>,
);
