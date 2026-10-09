import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { LayersPanel } from './LayersPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { ScenesPanel } from './ScenesPanel';
import { SegmentedTabs, tabId, tabPanelId } from './SegmentedTabs';

export type InspectorTab = 'design' | 'layers' | 'scenes';

const TABS = [
  { id: 'design', label: 'Design' },
  { id: 'layers', label: 'Layers' },
  { id: 'scenes', label: 'Scenes' },
];
/** Cable schedule is not a tab: it is a wide table and lives in its own card above the status pill. */
const BASE = 'inspector';

/**
 * Contents of the right inspector card: the shared segmented tabs over the current panel. The panels are plain divs, not landmarks: the
 * drawer around them is the complementary region and the tab names the tabpanel.
 */
export function InspectorBody({
  engine,
  controller,
  tab,
  onTab,
  onPresent,
}: {
  engine: DiagramEngine;
  controller: EditorController;
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  onPresent?: () => void;
}) {
  return (
    <>
      <SegmentedTabs tabs={TABS} value={tab} onChange={(t) => onTab(t as InspectorTab)} base={BASE} label="Inspector" className="m-2 mb-0 shrink-0" />
      <div
        id={tabPanelId(BASE, tab)}
        role="tabpanel"
        aria-labelledby={tabId(BASE, tab)}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {tab === 'design' ? (
          <PropertiesPanel engine={engine} controller={controller} />
        ) : tab === 'layers' ? (
          <LayersPanel engine={engine} controller={controller} />
        ) : (
          <ScenesPanel engine={engine} controller={controller} onPresent={onPresent} />        )}
      </div>
    </>
  );
}
