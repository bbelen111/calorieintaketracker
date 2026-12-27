import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bed,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Edit3,
  Flame,
  Footprints,
  Heart,
  HeartPulse,
  Plus,
  Target,
  Trash2,
} from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import { StepDeductionNote } from '../../common/StepDeductionNote.tsx';
import { HeartRateSourceGlyph } from '../../common/HeartRateBadges.tsx';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate.ts';
import {
  formatDateKeyUtc,
  getTodayDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import {
  buildActivityBurnSegments,
  buildActivityDayDetail,
} from '../../../../utils/calculations/activityCalendar.ts';
import { isValidDaySnapshot } from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import type { TouchEvent } from 'react';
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
  ActivityItem,
  LiveStepData,
} from '../../../../utils/calculations/activityCalendar.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';

interface SessionManageRowProps {
  item: ActivityItem;
  units: UnitFormatter;
  epocEnabled: boolean;
  hrTrackingEnabled: boolean;
  missingTypeWarning: string;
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

const SWIPE_MIN_DISTANCE_PX = 50;
const SWIPE_AXIS_DOMINANCE = 1.2;

const chipRow =
  'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold border';

const shiftDateKeyUtc = (dateKey: DateKey | null, deltaDays: number) => {
  if (!dateKey || typeof dateKey !== 'string') return null;
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return formatDateKeyUtc(date);
};

const formatDurationCompact = (totalMinutes: unknown) => {
  const safe = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (safe < 60) {
    return `${safe}m`;
  }
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const SessionManageRow = ({
  item,
  units,
  epocEnabled,
  hrTrackingEnabled,
  missingTypeWarning,
  onEdit,
  onRemove,
}: SessionManageRowProps) => {
  const isCardio = item.kind === 'cardio';
  const Icon = isCardio ? Heart : Dumbbell;
  const badgeClass = isCardio
    ? 'bg-accent-red/15 text-accent-red'
    : 'bg-accent-blue/15 text-accent-blue';

  const effortType = item.effortType ?? 'intensity';
  const heartRate = Number(item.averageHeartRate);
  const hasHeartRate = Number.isFinite(heartRate) && heartRate > 0;
  const intensityLabel = item.intensity
    ? `${item.intensity.charAt(0).toUpperCase()}${item.intensity.slice(1)}`
    : 'Moderate';
  const effortDisplay =
    effortType === 'heartRate'
      ? hasHeartRate
        ? `${heartRate} bpm`
        : 'N/A bpm'
      : intensityLabel;

  return (
    <div className="bg-surface-highlight/50 rounded-xl p-3.5 border border-border/60 flex items-center gap-3">
      <div
        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${badgeClass}`}
      >
        <Icon size={17} aria-hidden="true" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-foreground font-semibold text-sm truncate">
          {item.label}
        </p>
        <p className="text-muted text-xs mt-0.5 flex items-center flex-wrap gap-x-1">
          {item.startTime && (
            <>
              <span className="text-foreground/75">{item.startTime}</span>
              <span>·</span>
            </>
          )}
          <span className="text-foreground/75 tabular-nums">
            {item.durationMinutes} min
          </span>
          <span>·</span>
          <span>{effortDisplay}</span>
          {hrTrackingEnabled && effortType === 'heartRate' && (
            <>
              {item.heartRateZone && (
                <span className="px-1.5 py-px rounded bg-surface text-[10px] font-semibold text-foreground/80 border border-border/60">
                  Z{item.heartRateZone.index}
                </span>
              )}
              <HeartRateSourceGlyph
                source={item.heartRateSource}
                className="inline align-[-1px]"
              />
            </>
          )}
          {isCardio && item.stepOverlapEnabled && (
            <span className="text-muted">· steps deducted</span>
          )}
        </p>
        {item.isMissingType && (
          <p className="text-accent-amber text-xs mt-1">{missingTypeWarning}</p>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <div className="text-right tabular-nums">
          <p className="text-foreground font-bold text-sm leading-tight">
            ~{units.energy.value(item.calories, { grouping: false })}{' '}
            <span className="text-[10px] font-medium text-muted">
              {units.energy.unit}
            </span>
          </p>
          {epocEnabled && item.epocCalories > 0 && (
            <p className="text-[10px] text-accent-teal font-semibold leading-tight">
              +{units.energy.value(item.epocCalories, { grouping: false })} EPOC
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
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
  const [enterDirection, setEnterDirection] = useState(0);
  const swipeRef = useRef({ tracking: false, x0: 0, y0: 0, x: 0, y: 0 });

  const prevDateKey = useMemo(() => shiftDateKeyUtc(dateKey, -1), [dateKey]);
  const nextDateKey = useMemo(() => {
    const candidate = shiftDateKeyUtc(dateKey, 1);
    return candidate && candidate <= todayStr ? candidate : null;
  }, [dateKey, todayStr]);

  const goToDay = (targetKey: DateKey | null, direction: number) => {
    if (!targetKey || targetKey > todayStr) return;
    setEnterDirection(direction);
    onSelectDate?.(targetKey);
  };

  const handleBodyTouchStart = (event: TouchEvent) => {
    const touch = event.touches?.[0];
    if (!touch) return;
    swipeRef.current = {
      tracking: true,
      x0: touch.clientX,
      y0: touch.clientY,
      x: touch.clientX,
      y: touch.clientY,
    };
  };

  const handleBodyTouchMove = (event: TouchEvent) => {
    const touch = event.touches?.[0];
    if (!touch || !swipeRef.current.tracking) return;
    swipeRef.current.x = touch.clientX;
    swipeRef.current.y = touch.clientY;
  };

  const handleBodyTouchEnd = () => {
    const gesture = swipeRef.current;
    if (!gesture.tracking) return;
    swipeRef.current.tracking = false;
    const dx = gesture.x - gesture.x0;
    const dy = gesture.y - gesture.y0;
    if (Math.abs(dx) < SWIPE_MIN_DISTANCE_PX) return;
    if (Math.abs(dx) < Math.abs(dy) * SWIPE_AXIS_DOMINANCE) return;
    if (dx < 0) {
      goToDay(nextDateKey, 1);
    } else {
      goToDay(prevDateKey, -1);
    }
  };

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

  const epocEnabled = userData?.epocEnabled ?? true;
  const hrTrackingEnabled = isHeartRateTrackingEnabled(userData);
  const neatOverride = dateKey ? (dailyNeatOverrides?.[dateKey] ?? null) : null;
  const hasLedgerSnapshot = Boolean(
    dateKey && isValidDaySnapshot(dailySnapshots?.[dateKey])
  );
  const isToday = dateKey === todayStr;

  const shortDateLabel = dateKey
    ? formatDateLabel(dateKey, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  const stepPercent =
    dayDetail && dayDetail.stepGoal > 0
      ? Math.round((dayDetail.steps / dayDetail.stepGoal) * 100)
      : 0;
  const stepBarPercent = Math.min(100, Math.max(0, stepPercent));

  const burnSegments = dayDetail
    ? buildActivityBurnSegments(dayDetail, { epocEnabled })
    : [];
  const burnSegmentsTotal = burnSegments.reduce(
    (sum, seg) => sum + seg.value,
    0
  );
  const exerciseBurn = dayDetail
    ? dayDetail.trainingCalories + dayDetail.cardioCalories
    : 0;

  const dayKindPill = dayDetail
    ? dayDetail.hasTraining && dayDetail.hasCardio
      ? {
          icon: Dumbbell,
          label: 'Training + Cardio',
          className: 'text-accent-blue border-accent-blue/20 bg-accent-blue/10',
        }
      : dayDetail.hasTraining
        ? {
            icon: Dumbbell,
            label: 'Training day',
            className:
              'text-accent-blue border-accent-blue/20 bg-accent-blue/10',
          }
        : dayDetail.hasCardio
          ? {
              icon: Heart,
              label: 'Cardio day',
              className:
                'text-accent-red border-accent-red/20 bg-accent-red/10',
            }
          : dayDetail.hasAnyActivity
            ? {
                icon: Footprints,
                label: 'Active day',
                className:
                  'text-accent-green border-accent-green/20 bg-accent-green/10',
              }
            : {
                icon: Bed,
                label: 'Rest day',
                className:
                  'text-accent-indigo border-accent-indigo/20 bg-accent-indigo/10',
              }
    : null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="w-full max-w-lg h-[80dvh] min-h-[calc(460px*var(--density))] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 flex items-center gap-2 px-5 pt-5 pb-3 border-b border-border/50">
        <button
          type="button"
          onClick={() => goToDay(prevDateKey, -1)}
          disabled={!prevDateKey}
          aria-label="Previous day"
          className={`p-2 rounded-lg focus-ring pressable-inline ${
            prevDateKey
              ? 'bg-surface-highlight text-foreground md:hover:bg-surface'
              : 'opacity-40 cursor-default text-muted'
          }`}
        >
          <ChevronLeft size={20} />
        </button>

        <div className="flex-1 min-w-0 text-center">
          <h3 className="text-foreground font-black text-lg leading-tight truncate">
            {shortDateLabel || 'Activity Day'}
          </h3>
          <p className="text-muted text-xs mt-0.5 flex items-center justify-center gap-1.5">
            <Activity size={12} />
            Activity log
            {isToday && (
              <span className="inline-flex items-center gap-1 px-2 py-px rounded-md text-[10px] font-semibold text-accent-green border border-accent-green/20 bg-accent-green/10">
                <span className="w-1 h-1 rounded-full bg-accent-green animate-pulse" />
                In progress
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => goToDay(nextDateKey, 1)}
          disabled={!nextDateKey}
          aria-label="Next day"
          className={`p-2 rounded-lg focus-ring pressable-inline ${
            nextDateKey
              ? 'bg-surface-highlight text-foreground md:hover:bg-surface'
              : 'opacity-40 cursor-default text-muted'
          }`}
        >
          <ChevronRight size={20} />
        </button>
      </div>

      {/* Body */}
      <div
        className="flex-1 overflow-y-auto px-5 py-4 touch-pan-y"
        onTouchStart={handleBodyTouchStart}
        onTouchMove={handleBodyTouchMove}
        onTouchEnd={handleBodyTouchEnd}
      >
        {dayDetail && (
          <div
            key={dayDetail.date}
            className={`space-y-5 ${
              enterDirection > 0
                ? 'day-ledger-in-right'
                : enterDirection < 0
                  ? 'day-ledger-in-left'
                  : 'day-ledger-in'
            }`}
          >
            {/* Day-shape chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {dayKindPill && (
                <span className={`${chipRow} ${dayKindPill.className}`}>
                  <dayKindPill.icon size={11} />
                  {dayKindPill.label}
                </span>
              )}
              {dayDetail.stepGoalMet && (
                <span
                  className={`${chipRow} text-accent-green border-accent-green/20 bg-accent-green/10`}
                >
                  <Target size={11} />
                  Step goal hit
                </span>
              )}
              {neatOverride && (
                <span
                  className={`${chipRow} text-accent-green border-accent-green/20 bg-accent-green/10`}
                >
                  <HeartPulse size={11} />
                  {neatOverride.label ?? 'NEAT'} ·{' '}
                  {Math.round(neatOverride.multiplier * 100)}%
                </span>
              )}
              {epocEnabled && dayDetail.totalEpoc > 0 && (
                <span
                  className={`${chipRow} text-accent-teal border-accent-teal/20 bg-accent-teal/10 tabular-nums`}
                >
                  <Flame size={11} />+
                  {units.energy.value(dayDetail.totalEpoc, { grouping: false })}{' '}
                  {units.energy.unit} EPOC
                </span>
              )}
            </div>

            {/* Hero Active Output Card */}
            <div
              data-testid="activity-day-hero"
              className="bg-surface-highlight/60 rounded-xl p-4 border border-border/60"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
                <p className="text-muted text-xs font-medium">Active burn</p>
                <p className="text-right text-muted text-xs font-medium">
                  Session time
                </p>
                <p className="text-foreground text-3xl font-black leading-tight mt-0.5 tabular-nums">
                  {units.energy.value(dayDetail.totalActiveBurn)}
                  <span className="text-muted text-sm font-medium ml-1">
                    {units.energy.unit}
                  </span>
                </p>
                <p className="text-right text-lg font-black leading-none mt-0.5 text-foreground tabular-nums">
                  {dayDetail.totalSessionMinutes > 0
                    ? formatDurationCompact(dayDetail.totalSessionMinutes)
                    : '—'}
                </p>
              </div>

              {burnSegmentsTotal > 0 && (
                <>
                  <div
                    data-testid="activity-day-burn-bar"
                    className="flex h-2.5 rounded-full overflow-hidden bg-surface mt-3"
                  >
                    {burnSegments.map((segment) => (
                      <div
                        key={segment.key}
                        className={segment.colorClass}
                        style={{
                          width: `${Math.max(
                            2,
                            (segment.value / burnSegmentsTotal) * 100
                          )}%`,
                        }}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-muted tabular-nums">
                    {burnSegments.map((segment) => (
                      <span
                        key={segment.key}
                        className="inline-flex items-center gap-1"
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${segment.colorClass}`}
                        />
                        {segment.label}{' '}
                        <span className="text-foreground font-semibold">
                          {units.energy.value(segment.value, {
                            grouping: false,
                          })}
                        </span>
                      </span>
                    ))}
                  </div>
                </>
              )}

              <div className="grid grid-cols-3 gap-2 border-t border-border/50 pt-3 mt-3 text-center">
                <div>
                  <p className="text-[11px] text-muted">Steps burn</p>
                  <p className="text-sm font-bold text-accent-green tabular-nums">
                    {units.energy.value(dayDetail.stepCalories, {
                      grouping: false,
                    })}{' '}
                    <span className="text-[10px] font-medium text-muted">
                      {units.energy.unit}
                    </span>
                  </p>
                </div>
                <div className="border-x border-border/50">
                  <p className="text-[11px] text-muted">Exercise burn</p>
                  <p className="text-sm font-bold text-foreground tabular-nums">
                    {units.energy.value(exerciseBurn, { grouping: false })}{' '}
                    <span className="text-[10px] font-medium text-muted">
                      {units.energy.unit}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted">Sessions</p>
                  <p className="text-sm font-bold text-foreground tabular-nums">
                    {dayDetail.totalSessions}
                  </p>
                </div>
              </div>
            </div>

            {/* Steps Section (Read-only) */}
            <div className="bg-surface-highlight/40 rounded-xl border border-border/60 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-accent-green/15 text-accent-green flex items-center justify-center shrink-0">
                    <Footprints size={16} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-foreground font-bold text-sm leading-tight">
                      Steps
                    </p>
                    <p className="text-muted text-[11px] tabular-nums">
                      Goal {dayDetail.stepGoal.toLocaleString()}
                    </p>
                  </div>
                </div>

                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums border ${
                    dayDetail.stepGoalMet
                      ? 'text-accent-green border-accent-green/20 bg-accent-green/10'
                      : 'text-muted border-border bg-surface'
                  }`}
                >
                  {dayDetail.hasSteps
                    ? dayDetail.stepGoalMet
                      ? 'Goal hit ✓'
                      : `${stepPercent}%`
                    : 'No steps'}
                </span>
              </div>

              {dayDetail.hasSteps ? (
                <>
                  <p className="text-2xl font-extrabold text-foreground tabular-nums leading-none mt-3">
                    {dayDetail.steps.toLocaleString()}
                  </p>

                  <div className="h-2.5 w-full rounded-full bg-surface overflow-hidden mt-2.5">
                    <div
                      className="h-full rounded-full bg-accent-green transition-all"
                      style={{ width: `${stepBarPercent}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <div className="bg-surface rounded-lg p-2.5 border border-border/50">
                      <p className="text-[11px] text-muted">
                        {dayDetail.stepDetails?.distanceSource === 'synced'
                          ? 'Distance'
                          : 'Est. Distance'}
                      </p>
                      <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                        {units.distance.format(dayDetail.stepDistanceKm)}
                      </p>
                    </div>
                    <div className="bg-surface rounded-lg p-2.5 border border-border/50">
                      <p className="text-[11px] text-muted">Step Burn</p>
                      <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                        ~
                        {units.energy.value(dayDetail.stepCalories, {
                          grouping: false,
                        })}{' '}
                        <span className="text-[10px] font-medium text-muted">
                          {units.energy.unit}
                        </span>
                      </p>
                    </div>
                  </div>
                  <StepDeductionNote
                    details={dayDetail.stepDetails}
                    className="mt-3"
                  />
                </>
              ) : (
                <p className="text-muted text-xs mt-3">
                  No steps recorded for this day.
                </p>
              )}
            </div>

            {/* Workouts Section */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <p className="text-muted text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5">
                    <Dumbbell size={13} className="text-accent-blue" />
                    Workouts · {dayDetail.trainingCount}
                  </p>
                  {dayDetail.trainingCount > 0 && (
                    <p className="text-xs text-muted mt-0.5 tabular-nums">
                      {formatDurationCompact(dayDetail.trainingMinutes)} · ~
                      {units.energy.value(dayDetail.trainingCalories, {
                        grouping: false,
                      })}{' '}
                      {units.energy.unit}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onAddTrainingSession?.(dateKey!)}
                  aria-label="Log workout for this day"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold press-feedback focus-ring md:hover:brightness-110 shrink-0"
                >
                  <Plus size={14} aria-hidden="true" />
                  Log
                </button>
              </div>

              {dayDetail.trainingSessions.length > 0 ? (
                <div className="space-y-2.5">
                  {dayDetail.trainingSessions.map((item) => (
                    <SessionManageRow
                      key={item.id}
                      item={item}
                      units={units}
                      epocEnabled={epocEnabled}
                      hrTrackingEnabled={hrTrackingEnabled}
                      missingTypeWarning="Training type removed; consider replacing this session."
                      onEdit={onEditTrainingSession}
                      onRemove={onRemoveTrainingSession}
                    />
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddTrainingSession?.(dateKey!)}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-dashed border-border bg-surface-highlight/30 text-left transition-colors pressable-card focus-ring md:hover:bg-surface-highlight/50"
                >
                  <div className="w-9 h-9 rounded-lg bg-accent-blue/15 text-accent-blue flex items-center justify-center shrink-0">
                    <Dumbbell size={17} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground">
                      Log Workout
                    </p>
                    <p className="text-muted text-xs mt-0.5 truncate">
                      Add a strength session for {shortDateLabel}
                    </p>
                  </div>
                  <Plus size={18} className="text-muted shrink-0" />
                </button>
              )}
            </div>

            {/* Cardio Section */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <p className="text-muted text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5">
                    <Heart size={13} className="text-accent-red" />
                    Cardio · {dayDetail.cardioCount}
                  </p>
                  {dayDetail.cardioCount > 0 && (
                    <p className="text-xs text-muted mt-0.5 tabular-nums">
                      {formatDurationCompact(dayDetail.cardioMinutes)} · ~
                      {units.energy.value(dayDetail.cardioCalories, {
                        grouping: false,
                      })}{' '}
                      {units.energy.unit}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onAddCardioSession?.(dateKey!)}
                  aria-label="Log cardio for this day"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold press-feedback focus-ring md:hover:brightness-110 shrink-0"
                >
                  <Plus size={14} aria-hidden="true" />
                  Log
                </button>
              </div>

              {dayDetail.cardioSessions.length > 0 ? (
                <div className="space-y-2.5">
                  {dayDetail.cardioSessions.map((item) => (
                    <SessionManageRow
                      key={item.id}
                      item={item}
                      units={units}
                      epocEnabled={epocEnabled}
                      hrTrackingEnabled={hrTrackingEnabled}
                      missingTypeWarning="Cardio type removed; consider replacing this session."
                      onEdit={onEditCardioSession}
                      onRemove={onRemoveCardioSession}
                    />
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddCardioSession?.(dateKey!)}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-dashed border-border bg-surface-highlight/30 text-left transition-colors pressable-card focus-ring md:hover:bg-surface-highlight/50"
                >
                  <div className="w-9 h-9 rounded-lg bg-accent-red/15 text-accent-red flex items-center justify-center shrink-0">
                    <Heart size={17} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground">
                      Log Cardio
                    </p>
                    <p className="text-muted text-xs mt-0.5 truncate">
                      Add a cardio session for {shortDateLabel}
                    </p>
                  </div>
                  <Plus size={18} className="text-muted shrink-0" />
                </button>
              )}
            </div>

            {/* Ledger Cross-Link Card */}
            {hasLedgerSnapshot && typeof onOpenDayLedger === 'function' && (
              <button
                type="button"
                onClick={() => onOpenDayLedger(dateKey!)}
                aria-label="View full day in Ledger"
                className="w-full bg-surface-highlight/40 rounded-xl border border-border/60 p-3.5 flex items-center justify-between gap-3 text-left pressable-card focus-ring md:hover:border-accent-blue/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-accent-blue/15 text-accent-blue flex items-center justify-center shrink-0">
                    <BookOpen size={16} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">
                      View full day in Ledger
                    </p>
                    <p className="text-xs text-muted truncate">
                      Intake, TDEE &amp; energy balance
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-accent-blue shrink-0" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 px-5 pt-3 pb-5 border-t border-border/50">
        <button
          type="button"
          onClick={onClose}
          className="w-full px-4 py-3 bg-surface-highlight text-foreground rounded-lg font-semibold transition-colors focus-ring press-feedback md:hover:bg-surface"
        >
          Close
        </button>
      </div>
    </ModalShell>
  );
};
