import type { EditorController } from '../state/editor';
import type { ShapeKind } from '../engine/DiagramEngine';
import { Button } from './controls';
import { FloatingCard } from './FloatingCard';
import { Icon, type IconName } from './Icon';
import { focusCanvas } from './focusCanvas';
import { StencilsSection } from './StencilsSection';
import { pickImageFile } from '../io/images';

/** What the left flyout shows. Layers lives in the inspector and Schedule is the bottom card, so neither has flyout content. */
export type FlyoutPanel = 'shapes' | 'icons';

const BASIC_SHAPES: { kind: ShapeKind; label: string; icon: IconName }[] = [
  { kind: 'rectangle', label: 'Rectangle', icon: 'rectangle' },
  { kind: 'rounded', label: 'Rounded', icon: 'rounded' },
  { kind: 'ellipse', label: 'Ellipse', icon: 'ellipse' },
  { kind: 'diamond', label: 'Diamond', icon: 'diamond' },
  { kind: 'triangle', label: 'Triangle', icon: 'triangle' },
  { kind: 'hexagon', label: 'Hexagon', icon: 'hexagon' },
  { kind: 'cylinder', label: 'Cylinder', icon: 'cylinder' },
  { kind: 'note', label: 'Note', icon: 'note' },
  { kind: 'text', label: 'Text', icon: 'text' },
];

const RAIL_BUTTON = 'h-9 w-9 rounded-field px-0 pointer-coarse:h-11 pointer-coarse:w-11';

/**
 * The floating 44px rail (md and up): Shapes and Icons open the flyout beside it, Layers opens the inspector on its Layers tab,
 * Schedule toggles the cable schedule card. Below md the rail is not shown; the left drawer has its own tab row.
 */
export function LeftRail({
  flyout,
  layersOpen,
  scheduleOpen,
  reviewOpen,
  onFlyout,
  onLayers,
  onSchedule,
  onReview,
}: {
  flyout: FlyoutPanel | null;
  layersOpen: boolean;
  scheduleOpen: boolean;
  reviewOpen: boolean;
  onFlyout: (panel: FlyoutPanel) => void;
  onLayers: () => void;
  onSchedule: () => void;
  onReview: () => void;
}) {
  return (
    // The nav is a zero-size landmark wrapper (hidden below md with the rail); the absolute card positions itself against the same ancestor as before.
    <nav aria-label="Panels" className="hidden md:block">
    <FloatingCard
      zone="left"
      id="tool-rail"
      // 44px wide with 36px buttons; on a coarse pointer the buttons are 44px, so the rail grows to 56px (App moves the flyout over by the same 12px).
      className="absolute left-3 top-[68px] hidden w-11 flex-col items-center gap-1 p-1 pointer-coarse:w-14 md:flex"
    >
      <Button tooltipSide="right" className={RAIL_BUTTON} aria-label="Shapes" title="Shapes" active={flyout === 'shapes'} aria-controls="panel-left" aria-pressed={undefined} aria-expanded={flyout === 'shapes'} onClick={() => onFlyout('shapes')}>
        <Icon name="shapes" size={18} />
      </Button>
      <Button tooltipSide="right" className={RAIL_BUTTON} aria-label="Icons" title="Icons" active={flyout === 'icons'} aria-controls="panel-left" aria-pressed={undefined} aria-expanded={flyout === 'icons'} onClick={() => onFlyout('icons')}>
        <Icon name="icons" size={18} />
      </Button>
      <Button tooltipSide="right" className={RAIL_BUTTON} aria-label="Layers" title="Layers" active={layersOpen} aria-controls="panel-right" aria-pressed={undefined} aria-expanded={layersOpen} onClick={onLayers}>
        <Icon name="layers" size={18} />
      </Button>
      <Button tooltipSide="right" className={RAIL_BUTTON} aria-label="Schedule" title="Cable schedule" active={scheduleOpen} aria-pressed={undefined} aria-expanded={scheduleOpen} aria-controls={scheduleOpen ? 'schedule-card' : undefined} onClick={onSchedule}>
        <Icon name="schedule" size={18} />
      </Button>
      <Button tooltipSide="right" className={RAIL_BUTTON} aria-label="Design check" title="Design check" active={reviewOpen} aria-pressed={undefined} aria-expanded={reviewOpen} aria-controls={reviewOpen ? 'review-card' : undefined} onClick={onReview}>
        <Icon name="review" size={18} />
      </Button>
    </FloatingCard>
    </nav>
  );
}

/** Asks for a picture file and inserts it; a refused file shows the controller's notice. */
export async function insertPictureFromDisk(controller: EditorController): Promise<void> {
  const file = await pickImageFile();
  if (!file) return;
  controller.insertImage(new Uint8Array(await file.arrayBuffer()));
  focusCanvas();
}

/** The "Shapes" flyout content: basic shapes as icon + caption tiles. */
export function ShapesPanel({ controller }: { controller: EditorController }) {
  return (
    <section aria-label="Shapes" className="p-2">
      <h3 className="px-1 pb-1.5 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Basic</h3>
      <div className="grid grid-cols-3 gap-1.5">
        {BASIC_SHAPES.map(({ kind, label, icon }) => (
          <Button
            key={kind}
            variant="ghost"
            wrapperClassName="w-full"
            className="h-16 w-full flex-col gap-1 rounded-field border border-border px-1 text-small"
            title={`Add ${label.toLowerCase()}`}
            aria-label={`Add ${label.toLowerCase()}`}
            onClick={() => (controller.addShape(kind), focusCanvas())}
          >
            <Icon name={icon} size={22} />
            {label}
          </Button>
        ))}
      </div>
      <h3 className="px-1 pb-1.5 pt-3 text-micro font-semibold uppercase tracking-[0.04em] text-text-muted">Picture</h3>
      <Button
        variant="outline"
        className="w-full"
        title="Insert a PNG, JPEG or SVG picture (you can also drop one on the canvas)"
        onClick={() => void insertPictureFromDisk(controller)}
      >
        Insert picture…
      </Button>
      <StencilsSection controller={controller} />
    </section>
  );
}
