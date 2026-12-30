import {
  resolveFontScale,
  resolveUiDensity,
} from '../constants/appearance/uiScale.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { selectionCardRoom } from '../utils/visuals/chartLine.ts';

/**
 * The px a tracker plot keeps free at its top, so `TrackerSelectionCard` never
 * covers the data. It follows the display settings and never the open card, so
 * a tap cannot move the chart.
 */
export const useSelectionCardRoom = (
  chartHeight: number,
  { isReadOnly = false }: { isReadOnly?: boolean } = {}
): number => {
  const scale = useEnergyMapStore((state) =>
    Math.max(
      resolveFontScale(state.userData?.fontScale),
      resolveUiDensity(state.userData?.uiDensity)
    )
  );
  return selectionCardRoom(chartHeight, { scale, isReadOnly });
};
