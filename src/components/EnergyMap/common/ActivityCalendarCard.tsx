import { memo, useMemo } from 'react';
import { CalendarRange, ChevronRight, Flame } from 'lucide-react';
import {
  buildActivityCardSummary,
  buildActivityDayIndex,
} from '../../../utils/calculations/activityCalendar.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { CardStatMetric, CardStatSplit } from './CardStatSplit.tsx';
import { InsightStatus } from './InsightHeadline.tsx';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import type { buildActivityDayIndex as BuildActivityDayIndex } from '../../../utils/calculations/activityCalendar.ts';

type ActivityInput = NonNullable<Parameters<typeof BuildActivityDayIndex>[0]>;

interface ActivityCalendarCardProps extends Pick<
  ActivityInput,
  | 'userData'
  | 'stepEntries'
  | 'stepGoal'
  | 'liveStepData'
  | 'healthConnectStatus'
  | 'trainingSessions'
  | 'cardioSessions'
  | 'trainingTypes'
  | 'cardioTypes'
> {
  onOpen?: () => void;
}

const SPLIT_DOT_STYLE = {
  background:
    'linear-gradient(135deg, rgb(var(--accent-blue)) 50%, rgb(var(--accent-red)) 50%)',
};

const formatStripDay = (dateKey: string) =>
  formatDateLabel(dateKey, { month: 'short', day: 'numeric' });

const formatSinceDate = (dateKey: string) => {
  const currentYear = String(new Date().getFullYear());
  if (dateKey.slice(0, 4) === currentYear) {
    return formatDateLabel(dateKey, { month: 'short', day: 'numeric' });
  }
  return formatDateLabel(dateKey, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const formatDurationCompact = (totalMinutes: number) => {
  const safe = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (safe < 60) {
    return `${safe}m`;
  }
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const ActivityHeadline = ({
  value,
  singular,
}: {
  value: string;
  singular: boolean;
}) => (
  <span
    data-testid="activity-calendar-headline"
    className="flex items-stretch justify-end gap-1.5"
  >
    <span className="text-4xl font-bold leading-none text-foreground tabular-nums">
      {value}
    </span>
    <span
      aria-hidden="true"
      className="flex flex-col justify-center gap-1 text-left text-[11px] font-medium leading-none text-muted"
    >
      <span>active</span>
      <span>{singular ? 'day' : 'days'}</span>
    </span>
  </span>
);

export const ActivityCalendarCard = memo(function ActivityCalendarCard({
  userData,
  stepEntries,
  stepGoal,
  liveStepData,
  healthConnectStatus,
  trainingSessions,
  cardioSessions,
  trainingTypes,
  cardioTypes,
  onOpen,
}: ActivityCalendarCardProps) {
  const todayDateKey = getTodayDateKey();
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.ACTIVITY_CALENDAR
  );

  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };

  const summary = useMemo(() => {
    const dayIndex = buildActivityDayIndex({
      stepEntries: stepEntries ?? userData?.stepEntries ?? [],
      trainingSessions: trainingSessions ?? userData?.trainingSessions ?? [],
      cardioSessions: cardioSessions ?? userData?.cardioSessions ?? [],
      trainingTypes,
      cardioTypes,
      userData,
      liveStepData,
      healthConnectStatus,
      stepGoal: stepGoal ?? userData?.stepGoal,
      todayDateKey,
    });
    return buildActivityCardSummary({
      dayIndex,
      todayDateKey,
      windowDays: 14,
    });
  }, [
    cardioSessions,
    cardioTypes,
    healthConnectStatus,
    liveStepData,
    stepEntries,
    stepGoal,
    todayDateKey,
    trainingSessions,
    trainingTypes,
    userData,
  ]);

  const {
    totalActiveDays,
    firstActiveDate,
    days,
    activeDays14,
    sessions7,
    minutes7,
    avgSteps7,
    streak,
  } = summary;

  const hasData = totalActiveDays > 0;
  const subtitle = firstActiveDate
    ? `Tracking since ${formatSinceDate(firstActiveDate)}`
    : 'Browse steps, workouts & cardio';

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-lg overflow-hidden">
      <div className="p-5 md:p-6">
        <button
          type="button"
          onClick={handleOpen}
          aria-label={
            hasData
              ? `Activity Calendar, ${totalActiveDays} active ${totalActiveDays === 1 ? 'day' : 'days'}. Open`
              : 'Activity Calendar. Open'
          }
          className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <div className="flex items-center gap-3">
            <CalendarRange className="text-accent-blue shrink-0" size={30} />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-foreground">
                Activity Calendar
              </h2>
              <p className="text-muted text-sm truncate">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center justify-end">
              {hasData ? (
                <ActivityHeadline
                  value={totalActiveDays.toLocaleString()}
                  singular={totalActiveDays === 1}
                />
              ) : (
                <InsightStatus label="No activity yet" />
              )}
              <CardHintAnchor
                show={hintSeen}
                hintKey={CARD_HINT_KEYS.ACTIVITY_CALENDAR}
              />
            </div>
          </div>

          {hasData ? (
            <>
              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="text-xs text-muted">
                    {activeDays14} of {days.length} recent days active
                  </span>
                  {streak >= 2 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent-orange/40 bg-accent-orange/15 px-2 py-0.5 text-[11px] font-semibold text-accent-orange">
                      <Flame size={12} />
                      {streak}-day streak
                    </span>
                  )}
                </div>

                <div
                  role="img"
                  aria-label={`${activeDays14} of ${days.length} recent days active`}
                  data-testid="activity-calendar-strip"
                  className="flex items-end gap-1.5"
                >
                  {days.map((day) => {
                    const stepBarClass = day.stepGoalMet
                      ? 'bg-accent-green'
                      : day.steps > 0
                        ? 'bg-accent-green/45'
                        : 'bg-border/60';

                    return (
                      <div
                        key={day.date}
                        title={`${formatStripDay(day.date)}: ${day.steps.toLocaleString()} steps`}
                        className="flex flex-1 flex-col items-center gap-1"
                      >
                        <span
                          aria-hidden="true"
                          data-strip-dot={day.sessionDotKind ?? 'none'}
                          className={`w-1.5 h-1.5 rounded-full ${
                            day.sessionDotKind === 'training'
                              ? 'bg-accent-blue'
                              : day.sessionDotKind === 'cardio'
                                ? 'bg-accent-red'
                                : day.sessionDotKind === 'both'
                                  ? ''
                                  : 'opacity-0'
                          }`}
                          style={
                            day.sessionDotKind === 'both'
                              ? SPLIT_DOT_STYLE
                              : undefined
                          }
                        />
                        <div
                          className={`h-2.5 w-full rounded-sm ${stepBarClass}`}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted">
                  <span>{formatStripDay(days[0].date)}</span>
                  <span>Today</span>
                </div>
              </div>

              <CardStatSplit
                className="mt-3"
                left={
                  <CardStatMetric
                    value={sessions7}
                    unit={
                      minutes7 > 0
                        ? `· ${formatDurationCompact(minutes7)}`
                        : sessions7 === 1
                          ? 'session'
                          : 'sessions'
                    }
                    label="7-day sessions"
                    valueClass={
                      sessions7 > 0 ? 'text-accent-blue' : 'text-muted/70'
                    }
                  />
                }
                right={
                  <CardStatMetric
                    value={avgSteps7 > 0 ? avgSteps7.toLocaleString() : '—'}
                    unit={avgSteps7 > 0 ? 'steps' : null}
                    label="7-day avg steps"
                    valueClass={
                      avgSteps7 > 0 ? 'text-accent-green' : 'text-muted/70'
                    }
                  />
                }
              />
            </>
          ) : (
            <p className="mt-3 text-muted text-sm">
              Track steps, log workouts, or record cardio to see your movement
              calendar, streaks, and daily summaries here.
            </p>
          )}

          <CardHintFooter
            show={!hintSeen}
            hintKey={CARD_HINT_KEYS.ACTIVITY_CALENDAR}
            className="flex items-center justify-between pt-3"
          >
            <span className="text-xs text-accent-blue/80">
              {hasData ? 'Tap to browse every day' : 'Tap to open calendar'}
            </span>
            <ChevronRight
              size={16}
              className="text-muted transition-colors md:group-hover:text-primary"
            />
          </CardHintFooter>
        </button>
      </div>
    </div>
  );
});
