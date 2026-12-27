import React from 'react';
import { CalendarDays, SlidersHorizontal } from 'lucide-react';
import { HeaderMorphPill } from './HeaderMorphPill';
import {
  ScreenHeaderActionButton,
  ScreenHeaderActionDivider,
} from './ScreenHeaderActions';

interface ActivityHeaderActionsProps {
  isHubOpen: boolean;
  onBack?: () => void;
  onOpenSettings?: () => void;
  onOpenCalendar?: () => void;
}

/** The Activity bar's `Order | Calendar` pill, morphing into Back in a hub. */
export const ActivityHeaderActions = ({
  isHubOpen,
  onBack,
  onOpenSettings,
  onOpenCalendar,
}: ActivityHeaderActionsProps) => {
  if (!onOpenSettings && !onOpenCalendar && !isHubOpen) return null;

  return (
    <HeaderMorphPill
      variant="activity"
      isOpen={isHubOpen}
      onBack={onBack}
      backLabel="Back to Activity"
      // Icon-only on phones so "Activity / Workouts" fits at 360px.
      backTextClassName="hidden md:inline"
      groupLabel="Activity actions"
    >
      {onOpenSettings && (
        <span className="header-pill-action flex">
          <ScreenHeaderActionButton
            icon={SlidersHorizontal}
            label="Order"
            position={onOpenCalendar ? 'first' : 'only'}
            onClick={() => onOpenSettings()}
            ariaLabel="Customize Activity order"
            title="Customize Activity order"
          />
        </span>
      )}
      {onOpenSettings && onOpenCalendar && (
        <span className="header-pill-action flex">
          <ScreenHeaderActionDivider />
        </span>
      )}
      {onOpenCalendar && (
        <span className="header-pill-action header-pill-action-last flex">
          <ScreenHeaderActionButton
            icon={CalendarDays}
            label="Calendar"
            position={onOpenSettings ? 'last' : 'only'}
            onClick={() => onOpenCalendar()}
            ariaLabel="Open Activity Calendar"
            title="Open Activity Calendar"
          />
        </span>
      )}
    </HeaderMorphPill>
  );
};
