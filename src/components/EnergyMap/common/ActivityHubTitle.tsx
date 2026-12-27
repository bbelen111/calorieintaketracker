import { Activity } from 'lucide-react';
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
    icon={Activity}
    title="Activity"
    parts={HUB_TITLES}
    activePart={activeHub}
    onBack={onBack}
  />
);
