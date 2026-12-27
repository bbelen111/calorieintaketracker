import { Activity, BarChart3, ClipboardList, Home, Target } from 'lucide-react';
import {
  SCREEN_DEFINITIONS,
  SCREEN_KEYS,
} from '../../../constants/navigation/screens.ts';
import type { ScreenKey } from '../../../constants/navigation/screens.ts';

export const SCREEN_ICONS = Object.freeze({
  [SCREEN_KEYS.LOGBOOK]: ClipboardList,
  [SCREEN_KEYS.TRACKER]: Target,
  [SCREEN_KEYS.HOME]: Home,
  [SCREEN_KEYS.ACTIVITY]: Activity,
  [SCREEN_KEYS.INSIGHTS]: BarChart3,
});

/** The tab list for an (already normalized) screen order. */
export const buildScreenTabs = (order: readonly ScreenKey[]) =>
  order.map((key) => ({
    key,
    label: SCREEN_DEFINITIONS[key].label,
    icon: SCREEN_ICONS[key],
  }));
