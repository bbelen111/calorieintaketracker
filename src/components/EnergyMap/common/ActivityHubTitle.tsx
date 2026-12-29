import { ActivityIcon } from '../../../constants/appearance/appIcons.ts';
import { DrillHeaderTitle } from './DrillHeaderTitle.tsx';

const HUB_TITLES = [
  ['steps', 'Steps'],
  ['workout', 'Workouts'],
  ['cardio', 'Cardio'],
] as const;

/** The Activity bar's title: `Activity`, or `Activity / Steps` inside a hub. */
export const ActivityHubTitle = ({
  activeHub = null,
  onBack,
}: {
  activeHub?: string | null;
  onBack?: () => void;
}) => (
  <DrillHeaderTitle
    icon={ActivityIcon}
    title="Activity"
    parts={HUB_TITLES}
    activePart={activeHub}
    onBack={onBack}
  />
);
