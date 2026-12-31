import { ChartColumn } from 'lucide-react';
import { StepsIcon } from '../../../constants/appearance/appIcons.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { ActivityHeroCard, HeroFacts } from './ActivityHeroCard.tsx';
import { StepsScene } from './ActivityScenes.tsx';
import type { ReactNode } from 'react';
import type { HeroFact } from './ActivityHeroCard.tsx';
import type { StepsWeekDay } from './ActivityScenes.tsx';

export interface WeeklySteps {
  /** The last seven days, today last. */
  days: StepsWeekDay[];
  averageSteps: number;
  goalHitDays: number;
}

interface ActivityStepsCardProps {
  steps: number;
  stepGoal: number;
  weeklySteps: WeeklySteps | null;
  subtitle: string;
  titleMark?: ReactNode;
  hubLabel: string;
  isHintSeen: boolean;
  onOpen: () => void;
  onOpenTracker?: (() => void) | null;
}

const NO_DAYS: StepsWeekDay[] = [];

const buildFacts = (
  steps: number,
  stepGoal: number,
  weeklySteps: WeeklySteps | null
): HeroFact[] => {
  const facts: HeroFact[] = [];
  if (stepGoal > 0) {
    facts.push({
      strong: `${Math.round((steps / stepGoal) * 100)}%`,
      toneClass:
        steps <= 0
          ? 'text-muted'
          : steps >= stepGoal
            ? 'text-accent-green'
            : 'text-accent-blue',
    });
  }
  if (weeklySteps && weeklySteps.averageSteps > 0) {
    facts.push({
      strong: weeklySteps.averageSteps.toLocaleString(),
      text: 'avg',
    });
    if (stepGoal > 0) {
      facts.push({ strong: `${weeklySteps.goalHitDays}/7`, text: 'goals' });
    }
  } else {
    facts.push({ strong: '0', text: 'this week' });
  }
  return facts;
};

/** The Steps card on the Activity screen: today's count beside its week. */
export const ActivityStepsCard = ({
  steps,
  stepGoal,
  weeklySteps,
  subtitle,
  titleMark,
  hubLabel,
  isHintSeen,
  onOpen,
  onOpenTracker,
}: ActivityStepsCardProps) => (
  <ActivityHeroCard
    className="activity-hero-card-steps md:hover:border-accent-green/40"
    icon={StepsIcon}
    iconClass="text-accent-green"
    title="Today's Steps"
    titleMark={titleMark}
    subtitle={subtitle}
    action={
      onOpenTracker
        ? {
            label: 'Open step tracker',
            icon: ChartColumn,
            onClick: onOpenTracker,
          }
        : null
    }
    scene={
      <StepsScene
        days={weeklySteps?.days ?? NO_DAYS}
        stepGoal={stepGoal}
        hasFooter={!isHintSeen}
      />
    }
    hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
    isHintSeen={isHintSeen}
    footerText="View step history"
    hubLabel={hubLabel}
    onOpen={onOpen}
  >
    <p
      className={`font-extrabold text-[2.5rem] tabular-nums leading-none whitespace-nowrap ${
        steps > 0 ? 'text-foreground' : 'text-muted/70'
      }`}
    >
      {steps.toLocaleString()}
      <span className="text-base font-normal text-muted ml-1.5">
        {stepGoal > 0 ? `/ ${stepGoal.toLocaleString()}` : 'steps'}
      </span>
    </p>
    {stepGoal > 0 && (
      <div
        data-testid="activity-steps-progress"
        className="activity-steps-progress mt-2 h-2 rounded-full bg-surface-highlight overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            steps >= stepGoal ? 'bg-accent-green' : 'bg-accent-blue'
          }`}
          style={{ width: `${Math.min(100, (steps / stepGoal) * 100)}%` }}
        />
      </div>
    )}
    <div className="mt-2">
      <HeroFacts facts={buildFacts(steps, stepGoal, weeklySteps)} />
    </div>
  </ActivityHeroCard>
);
