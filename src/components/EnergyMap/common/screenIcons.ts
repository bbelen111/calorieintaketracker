import {
  ActivityIcon,
  HomeIcon,
  InsightsIcon,
  LogbookIcon,
  TrackerIcon,
} from '../../../constants/appearance/appIcons.ts';
import {
  SCREEN_DEFINITIONS,
  SCREEN_KEYS,
} from '../../../constants/navigation/screens.ts';
import type { ScreenKey } from '../../../constants/navigation/screens.ts';

export const SCREEN_ICONS = Object.freeze({
  [SCREEN_KEYS.LOGBOOK]: LogbookIcon,
  [SCREEN_KEYS.TRACKER]: TrackerIcon,
  [SCREEN_KEYS.HOME]: HomeIcon,
  [SCREEN_KEYS.ACTIVITY]: ActivityIcon,
  [SCREEN_KEYS.INSIGHTS]: InsightsIcon,
});

/** The tab list for an (already normalized) screen order. */
export const buildScreenTabs = (order: readonly ScreenKey[]) =>
  order.map((key) => ({
    key,
    label: SCREEN_DEFINITIONS[key].label,
    icon: SCREEN_ICONS[key],
  }));
