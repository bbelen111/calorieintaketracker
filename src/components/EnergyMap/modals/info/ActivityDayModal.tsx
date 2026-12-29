import { useMemo } from 'react';
import { BookOpen, Edit3, Plus, Trash2 } from 'lucide-react';
import {
  ActivityIcon,
  CardioIcon,
  TrainingIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { StepDeductionNote } from '../../common/StepDeductionNote.tsx';
import { HeartRateSourceGlyph } from '../../common/HeartRateBadges.tsx';
import {
  ActivityKindPill,
  CalendarPill,
} from '../common/CalendarPanelParts.tsx';
import {
  DAY_SHEET_CARD_CLASS,
  DaySheet,
  DaySheetHeading,
  DaySheetHero,
  DaySheetLink,
  DaySheetPills,
  NeatOverridePill,
} from '../common/DaySheet.tsx';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate.ts';
import {
  getTodayDateKey,
  shiftDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { formatDurationLabel } from '../../../../utils/formatting/time.ts';
import {
  buildActivityBurnSegments,
  buildActivityDayDetail,
} from '../../../../utils/calculations/activityCalendar.ts';
import {
  buildDaySnapshotPreview,
  describeEatenAndBurned,
  formatSignedBalance,
  getDayBalanceMeta,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import type { LucideIcon } from 'lucide-react';
import type { StepEntry } from '../../../../types/measurements.ts';
import type { DateKey, EntityId } from '../../../../types/primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../../types/sessions.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  DailyNeatOverride,
  UserDataInput,
} from '../../../../types/userData.ts';
import type {
  ActivityDayRecord,
  ActivityItem,
  LiveStepData,
} from '../../../../utils/calculations/activityCalendar.ts';

interface SessionSectionProps {
  title: string;
  /** For the buttons: `Log workout`. */
  noun: string;
  icon: LucideIcon;
  iconClass: string;
  items: ActivityItem[];
  minutes: number;
  calories: number;
  hrTrackingEnabled: boolean;
  onAdd: () => void;
  onEdit?: (id: EntityId) => void;
  onRemove?: (id: EntityId) => void;
}

interface ActivityDayModalProps extends ModalBaseProps {
  dateKey: DateKey | null;
  onSelectDate?: (dateKey: DateKey) => void;
  stepEntries?: StepEntry[];
  stepGoal?: number;
  liveStepData?: LiveStepData;
  healthConnectStatus?: string | null;
  trainingSessions?: TrainingSession[];
  cardioSessions?: CardioSession[];
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  userData?: UserDataInput;
  dailyNeatOverrides?: Record<DateKey, DailyNeatOverride>;
  dailySnapshots?: DailySnapshots;
  onAddTrainingSession?: (dateKey: DateKey) => void;
  onEditTrainingSession?: (id: EntityId) => void;
  onRemoveTrainingSession?: (id: EntityId) => void;
  onAddCardioSession?: (dateKey: DateKey) => void;
  onEditCardioSession?: (id: EntityId) => void;
  onRemoveCardioSession?: (id: EntityId) => void;
  onOpenDayLedger?: (dateKey: DateKey) => void;
}

const describeEffort = (item: ActivityItem): string => {
  if (item.effortType !== 'heartRate') {
    return `${item.intensity.charAt(0).toUpperCase()}${item.intensity.slice(1)}`;
  }
  const heartRate = Number(item.averageHeartRate);
  return heartRate > 0 ? `${heartRate} bpm` : 'N/A bpm';
};

const SessionRow = ({
  item,
  noun,
  hrTrackingEnabled,
  onEdit,
  onRemove,
}: Pick<
  SessionSectionProps,
  'noun' | 'hrTrackingEnabled' | 'onEdit' | 'onRemove'
> & { item: ActivityItem }) => {
  const units = useUnits();
  const showHeartRate = hrTrackingEnabled && item.effortType === 'heartRate';

  return (
    <div className="flex items-center gap-3 px-3.5 py-3 tabular-nums">
      <div className="min-w-0 flex-1">
        <p className="text-foreground font-bold text-sm truncate">
          {item.label}
        </p>
        <p className="text-muted text-[11px] mt-0.5">
          {[
            item.startTime,
            `${item.durationMinutes} min`,
            describeEffort(item),
            showHeartRate &&
              item.heartRateZone &&
              `Z${item.heartRateZone.index}`,
            item.kind === 'cardio' &&
              item.stepOverlapEnabled &&
              'steps deducted',
          ]
            .filter(Boolean)
            .join(' · ')}
          {showHeartRate && (
            <>
              {' '}
              <HeartRateSourceGlyph
                source={item.heartRateSource}
                className="inline align-[-1px]"
              />
            </>
          )}
        </p>
        {item.isMissingType && (
          <p className="text-accent-amber text-xs mt-1">
            {noun === 'workout' ? 'Training' : 'Cardio'} type removed; consider
            replacing this session.
          </p>
        )}
      </div>

      <div className="text-right shrink-0">
        <p className="text-foreground font-bold text-sm leading-tight">
          {units.energy.format(item.calories)}
        </p>
        {item.epocCalories > 0 && (
          <p className="text-[11px] text-accent-teal font-semibold leading-tight">
            +{units.energy.value(item.epocCalories)} EPOC
          </p>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onEdit?.(item.id)}
          aria-label={`Edit ${item.label}`}
          className="p-1.5 rounded-lg bg-surface text-foreground/80 border border-border/60 transition-all active:scale-95 pressable-inline focus-ring md:hover:text-foreground md:hover:border-border"
        >
          <Edit3 size={15} />
        </button>
        <button
          type="button"
          onClick={() => onRemove?.(item.id)}
          aria-label={`Delete ${item.label}`}
          className="p-1.5 rounded-lg bg-accent-red/10 text-accent-red border border-accent-red/20 transition-all active:scale-95 pressable-inline focus-ring md:hover:bg-accent-red/20"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
};

const SessionSection = ({
  title,
  noun,
  icon: Icon,
  iconClass,
  items,
  minutes,
  calories,
  hrTrackingEnabled,
  onAdd,
  onEdit,
  onRemove,
}: SessionSectionProps) => {
  const units = useUnits();
  return (
    <div>
      <DaySheetHeading
        action={
          <button
            type="button"
            onClick={onAdd}
            aria-label={`Log ${noun} for this day`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold press-feedback focus-ring md:hover:brightness-110 shrink-0"
          >
            <Plus size={14} aria-hidden="true" />
            Log
          </button>
        }
      >
        {[
          title,
          items.length > 0 && items.length,
          // One session's own row already says this.
          items.length > 1 && formatDurationLabel(minutes / 60),
          items.length > 1 && units.energy.format(calories),
        ]
          .filter(Boolean)
          .join(' · ')}
      </DaySheetHeading>
      <div className={DAY_SHEET_CARD_CLASS}>
        {items.length > 0 ? (
          <div className="divide-y divide-border/40">
            {items.map((item) => (
              <SessionRow
                key={item.id}
                item={item}
                noun={noun}
                hrTrackingEnabled={hrTrackingEnabled}
                onEdit={onEdit}
                onRemove={onRemove}
              />
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-3 px-3.5 py-3 text-muted text-xs">
            <Icon
              size={18}
              aria-hidden="true"
              className={`shrink-0 ${iconClass}`}
            />
            No {noun} logged this day.
          </p>
        )}
      </div>
    </div>
  );
};

const StepsCard = ({ day }: { day: ActivityDayRecord }) => {
  const units = useUnits();
  const floors = Math.round(
    Number(day.stepDetails?.originalFlightsClimbed) || 0
  );
  const stats = [
    { label: 'Step burn', value: units.energy.format(day.stepCalories) },
    {
      label:
        day.stepDetails?.distanceSource === 'synced'
          ? 'Distance'
          : 'Est. distance',
      value: units.distance.format(day.stepDistanceKm),
    },
    ...(floors > 0
      ? [{ label: 'Floors', value: floors.toLocaleString() }]
      : []),
  ];

  return (
    <div className={`p-4 tabular-nums ${DAY_SHEET_CARD_CLASS}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-foreground font-bold text-sm">Steps</h4>
        <p className="text-muted text-xs">
          Goal {day.stepGoal.toLocaleString()}
        </p>
      </div>
      {day.hasSteps ? (
        <>
          <p className="text-2xl font-extrabold text-foreground leading-none mt-2">
            {day.steps.toLocaleString()}
          </p>
          <div className="h-2.5 w-full rounded-full bg-surface overflow-hidden mt-2.5">
            <div
              data-part="step-bar"
              className={`h-full rounded-full ${
                day.stepGoalMet ? 'bg-accent-green' : 'bg-accent-blue'
              }`}
              style={{ width: `${day.stepProgress ?? 0}%` }}
            />
          </div>
          <div className="flex divide-x divide-border/50 text-center mt-3">
            {stats.map((stat) => (
              <div key={stat.label} className="min-w-0 flex-1 px-1">
                <p className="text-[11px] text-muted">{stat.label}</p>
                <p className="text-sm font-bold text-foreground">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>
          <StepDeductionNote details={day.stepDetails} className="mt-3" />
        </>
      ) : (
        <p className="text-muted text-xs mt-2">
          No steps recorded for this day.
        </p>
      )}
    </div>
  );
};

export const ActivityDayModal = ({
  isOpen,
  isClosing,
  onClose,
  dateKey,
  onSelectDate,
  stepEntries = [],
  stepGoal = 10000,
  liveStepData = null,
  healthConnectStatus = null,
  trainingSessions = [],
  cardioSessions = [],
  trainingTypes = {},
  cardioTypes = {},
  userData = {},
  dailyNeatOverrides = {},
  dailySnapshots = {},
  onAddTrainingSession,
  onEditTrainingSession,
  onRemoveTrainingSession,
  onAddCardioSession,
  onEditCardioSession,
  onRemoveCardioSession,
  onOpenDayLedger,
}: ActivityDayModalProps) => {
  const units = useUnits();
  const todayStr = getTodayDateKey();
  const prevDateKey = useMemo(() => shiftDateKey(dateKey, -1), [dateKey]);
  const nextDateKey = useMemo(() => {
    const candidate = shiftDateKey(dateKey, 1);
    return candidate && candidate <= todayStr ? candidate : null;
  }, [dateKey, todayStr]);

  const dayDetail = useMemo(
    () =>
      dateKey
        ? buildActivityDayDetail(dateKey, {
            stepEntries,
            trainingSessions,
            cardioSessions,
            trainingTypes,
            cardioTypes,
            userData,
            liveStepData,
            healthConnectStatus,
            stepGoal,
            todayDateKey: todayStr,
          })
        : null,
    [
      cardioSessions,
      cardioTypes,
      dateKey,
      healthConnectStatus,
      liveStepData,
      stepEntries,
      stepGoal,
      todayStr,
      trainingSessions,
      trainingTypes,
      userData,
    ]
  );

  if (!isOpen) {
    return null;
  }

  const isToday = dateKey === todayStr;
  const hrTrackingEnabled = isHeartRateTrackingEnabled(userData);
  const neatOverride = dateKey ? dailyNeatOverrides?.[dateKey] : null;
  const ledgerDay = dateKey
    ? buildDaySnapshotPreview(dailySnapshots?.[dateKey])
    : null;
  // As in the calendar, today has no balance until it is over.
  const balance = isToday ? null : (ledgerDay?.deficit ?? null);

  return (
    <DaySheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      name="Activity log"
      icon={ActivityIcon}
      dateKey={dateKey}
      isToday={isToday}
      prevDate={prevDateKey}
      nextDate={nextDateKey}
      stepNoun="day"
      onSelectDate={onSelectDate}
    >
      {dayDetail && dateKey && (
        <>
          <DaySheetPills>
            <ActivityKindPill day={dayDetail} />
            {dayDetail.hasSteps && (
              <CalendarPill tone={dayDetail.stepGoalMet ? 'green' : 'muted'}>
                {dayDetail.stepGoalMet
                  ? 'Step goal hit'
                  : `${Math.floor(dayDetail.stepProgress ?? 0)}% of step goal`}
              </CalendarPill>
            )}
            {neatOverride && <NeatOverridePill override={neatOverride} />}
          </DaySheetPills>

          <DaySheetHero
            label="Active burn"
            burn={dayDetail.totalActiveBurn}
            sideLabel="Session time"
            sideFigure={
              dayDetail.totalSessionMinutes > 0
                ? formatDurationLabel(dayDetail.totalSessionMinutes / 60)
                : '—'
            }
            detail={
              dayDetail.hasSteps
                ? `${dayDetail.steps.toLocaleString()} steps`
                : 'No steps'
            }
            sideDetail={
              dayDetail.totalSessions === 0
                ? 'No sessions'
                : `${dayDetail.totalSessions} ${dayDetail.totalSessions === 1 ? 'session' : 'sessions'}`
            }
            parts={buildActivityBurnSegments(dayDetail)}
          />

          {ledgerDay && onOpenDayLedger && (
            <DaySheetLink
              icon={BookOpen}
              title="Energy balance"
              detail={describeEatenAndBurned(ledgerDay, units)}
              figure={
                balance === null ? '—' : formatSignedBalance(balance, units)
              }
              figureClass={
                balance === null
                  ? 'text-muted'
                  : getDayBalanceMeta(ledgerDay.balanceKind).textClass
              }
              onClick={() => onOpenDayLedger(dateKey)}
            />
          )}

          <StepsCard day={dayDetail} />

          <SessionSection
            title="Workouts"
            noun="workout"
            icon={TrainingIcon}
            iconClass="text-accent-blue"
            items={dayDetail.trainingSessions}
            minutes={dayDetail.trainingMinutes}
            calories={dayDetail.trainingCalories}
            hrTrackingEnabled={hrTrackingEnabled}
            onAdd={() => onAddTrainingSession?.(dateKey)}
            onEdit={onEditTrainingSession}
            onRemove={onRemoveTrainingSession}
          />
          <SessionSection
            title="Cardio"
            noun="cardio"
            icon={CardioIcon}
            iconClass="text-accent-red"
            items={dayDetail.cardioSessions}
            minutes={dayDetail.cardioMinutes}
            calories={dayDetail.cardioCalories}
            hrTrackingEnabled={hrTrackingEnabled}
            onAdd={() => onAddCardioSession?.(dateKey)}
            onEdit={onEditCardioSession}
            onRemove={onRemoveCardioSession}
          />
        </>
      )}
    </DaySheet>
  );
};
