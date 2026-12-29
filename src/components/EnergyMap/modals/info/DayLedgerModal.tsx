import { useMemo } from 'react';
import { BookOpen, ChevronRight } from 'lucide-react';
import {
  ActivityIcon,
  BodyFatIcon,
  CarbsIcon,
  FatIcon,
  HeartRateIcon,
  ProteinIcon,
  WeightIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { CalendarPill, GoalPill } from '../common/CalendarPanelParts.tsx';
import {
  DAY_SHEET_CARD_CLASS,
  DaySheet,
  DaySheetHeading,
  DaySheetHero,
  DaySheetLink,
  DaySheetPills,
  NeatOverridePill,
} from '../common/DaySheet.tsx';
import {
  describeRestingHrMethod,
  formatSignedBpm,
} from '../../../../utils/formatting/heartRate.ts';
import { formatDurationLabel } from '../../../../utils/formatting/time.ts';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget.ts';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate.ts';
import { NUTRIENT_META } from '../../../../constants/nutrients/nutrients.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { formatSignedDelta } from '../../../../utils/measurements/weight.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { formatBodyFat } from '../../../../utils/measurements/bodyFat.ts';
import {
  buildDayLedgerDetailModel,
  describeGoalTarget,
  formatSignedBalance,
  getAdjacentTrackedDates,
  getDayBalanceMeta,
  isDayOnTarget,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { formatCustomTdeeModifierPercent } from '../../../../utils/calculations/customTdeeModifier.ts';
import type { LucideIcon } from 'lucide-react';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type {
  DayLedgerDetailInput,
  DayLedgerDetailModel,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';

interface DayLedgerModalProps
  extends
    ModalBaseProps,
    Omit<DayLedgerDetailInput, 'dateKey' | 'heartRateEntries'> {
  dateKey: DateKey | null;
  dailySnapshots?: DailySnapshots;
  onSelectDate?: (dateKey: DateKey) => void;
  onOpenBreakdown?: (dateKey: DateKey) => void;
  onOpenActivityDay?: (dateKey: DateKey) => void;
}

interface ReadingRowProps {
  icon: LucideIcon;
  label: string;
  note?: string;
  value: string;
  delta?: { delta: number; spanDays: number } | null;
  formatDelta: (delta: number) => string;
}

// Canonical nutrient text colors (mirrors `NUTRIENT_META` color names) and the
// app's canonical micro order — fiber is a nutrient here, never a macro.
const NUTRIENT_TEXT_CLASS = {
  fiber: 'text-accent-green',
  sodium: 'text-accent-indigo',
  saturatedFats: 'text-accent-yellow',
  sugars: 'text-accent-pink',
};
const MICRO_KEYS_ORDER: (keyof DayLedgerDetailModel['nutrition']['micros'])[] =
  ['fiber', 'sodium', 'saturatedFats', 'sugars'];

const ReadingRow = ({
  icon: Icon,
  label,
  note,
  value,
  delta,
  formatDelta,
}: ReadingRowProps) => (
  <div className="flex items-center gap-3 px-4 py-3 tabular-nums">
    <Icon size={18} aria-hidden="true" className="text-accent-blue shrink-0" />
    <p className="flex-1 text-foreground text-sm font-medium">
      {label}
      {note && (
        <span className="text-muted text-[11px] font-normal"> {note}</span>
      )}
    </p>
    <div className="flex flex-wrap items-baseline justify-end gap-x-2.5 text-right">
      {delta && delta.delta !== 0 && (
        <p className="text-muted text-[11px]">
          {formatDelta(delta.delta)} vs prev
          {delta.spanDays > 1 && ` (${delta.spanDays}d)`}
        </p>
      )}
      <p className="text-foreground font-bold text-base whitespace-nowrap">
        {value}
      </p>
    </div>
  </div>
);

const describeActivity = (model: DayLedgerDetailModel): string => {
  const { stepCount, stepSource } = model.preview;
  const { count, minutes } = model.sessions;
  // Steps taken from the calorie target were never walked.
  const steps = stepSource === 'calorie_target' ? 'est. steps' : 'steps';
  return [
    `${stepCount.toLocaleString()} ${steps}`,
    count === 0
      ? 'no sessions'
      : `${count} ${count === 1 ? 'session' : 'sessions'}, ${formatDurationLabel(minutes / 60)}`,
  ].join(' · ');
};

/** Only when some was carried in; otherwise the burn's own list says it all. */
const describeEpoc = (
  { carryIn, fromToday }: DayLedgerDetailModel['epoc'],
  units: UnitFormatter
): string =>
  carryIn <= 0
    ? ''
    : `EPOC: ${[
        `${units.energy.value(carryIn)} carried in`,
        fromToday > 0 && `${units.energy.value(fromToday)} that day`,
      ]
        .filter(Boolean)
        .join(' · ')}`;

export const DayLedgerModal = ({
  isOpen,
  isClosing,
  onClose,
  dateKey,
  snapshot,
  dailySnapshots = {},
  weightEntries = [],
  bodyFatEntries = [],
  stepEntries = [],
  bodyFatTrackingEnabled,
  nutritionData = {},
  userData = {},
  cardioSessions = [],
  trainingSessions = [],
  neatOverride = null,
  phaseLogV2 = null,
  onSelectDate,
  onOpenBreakdown,
  onOpenActivityDay,
}: DayLedgerModalProps) => {
  const units = useUnits();
  const adjacent = useMemo(
    () => getAdjacentTrackedDates(dailySnapshots, dateKey),
    [dailySnapshots, dateKey]
  );

  const model = useMemo(
    () =>
      buildDayLedgerDetailModel({
        snapshot,
        dateKey,
        nutritionData,
        userData,
        cardioSessions,
        trainingSessions,
        weightEntries,
        bodyFatEntries,
        stepEntries,
        neatOverride,
        phaseLogV2,
        bodyFatTrackingEnabled,
        heartRateEntries: userData?.heartRateEntries ?? [],
      }),
    [
      snapshot,
      dateKey,
      nutritionData,
      userData,
      cardioSessions,
      trainingSessions,
      weightEntries,
      bodyFatEntries,
      stepEntries,
      neatOverride,
      phaseLogV2,
      bodyFatTrackingEnabled,
    ]
  );

  if (!isOpen) {
    return null;
  }

  const isToday = dateKey === getTodayDateKey();
  const sheetProps = {
    isOpen,
    isClosing,
    onClose,
    name: 'Day summary',
    icon: BookOpen,
    dateKey,
    isToday,
    prevDate: adjacent.prev,
    nextDate: adjacent.next,
    stepNoun: 'tracked day',
    onSelectDate,
  };

  if (!model) {
    return (
      <DaySheet
        {...sheetProps}
        emptyState={
          <div className="h-full flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 bg-surface-highlight rounded-full flex items-center justify-center mb-4">
              <BookOpen className="text-muted" size={28} />
            </div>
            <h4 className="text-foreground font-bold mb-1">
              No summary for this day
            </h4>
            <p className="text-muted text-sm">
              Use the arrows above to jump to the nearest tracked day.
            </p>
          </div>
        }
      >
        {null}
      </DaySheet>
    );
  }

  const { preview, measurements, dayShape, phaseContext } = model;
  // As in the calendar, today has no balance until it is over.
  const hasBalance = preview.hasLoggedFood && !isToday;
  const balanceMeta = getDayBalanceMeta(preview.balanceKind);
  const isOnTarget = isDayOnTarget(
    preview.targetDeviation,
    normalizeOnTargetTolerance(userData?.onTargetToleranceKcal)
  );

  const epocNote = describeEpoc(model.epoc, units);

  const { totals } = model.nutrition;
  const macroCalories = {
    protein: totals.protein * 4,
    carbs: totals.carbs * 4,
    fats: totals.fats * 9,
  };
  const macroTotal =
    macroCalories.protein + macroCalories.carbs + macroCalories.fats;

  return (
    <DaySheet {...sheetProps}>
      <DaySheetPills>
        <GoalPill goal={preview.goalAtSnapshot} />
        {model.neatOverride && (
          <NeatOverridePill override={model.neatOverride} />
        )}
        {dayShape.tefMode !== 'off' && (
          <CalendarPill tone="pink">TEF · {dayShape.tefMode}</CalendarPill>
        )}
        {dayShape.customTdeeModifierPercent !== 0 && (
          <CalendarPill tone="amber">
            TDEE ·{' '}
            {formatCustomTdeeModifierPercent(
              dayShape.customTdeeModifierPercent
            )}
          </CalendarPill>
        )}
        {dayShape.atMode !== 'off' && (
          <CalendarPill tone="orange">AT · {dayShape.atMode}</CalendarPill>
        )}
      </DaySheetPills>

      <DaySheetHero
        label="TDEE"
        burn={preview.tdee}
        sideLabel={
          hasBalance
            ? balanceMeta.label
            : preview.hasLoggedFood
              ? 'Balance'
              : 'No food logged'
        }
        sideFigure={
          hasBalance ? formatSignedBalance(preview.deficit, units) : '—'
        }
        sideClass={hasBalance ? balanceMeta.textClass : 'text-muted'}
        detail={`Eaten ${units.energy.format(preview.intake)}`}
        sideDetail={
          preview.goalTarget !== null && (
            <>
              <span>
                Target {describeGoalTarget(preview.goalTarget, units)}
              </span>
              {hasBalance && preview.targetDeviation !== null && (
                <span
                  className={`font-semibold ${
                    isOnTarget ? 'text-accent-green' : 'text-accent-orange'
                  }`}
                >
                  {' · '}
                  {isOnTarget
                    ? 'on target'
                    : `${formatSignedBalance(preview.targetDeviation, units)} vs target`}
                </span>
              )}
            </>
          )
        }
        parts={preview.rawRows}
        footer={
          <div
            className={`flex items-center gap-3 ${
              epocNote
                ? 'justify-between mt-3 pt-3 border-t border-border/60'
                : 'justify-end mt-2'
            }`}
          >
            {epocNote && <p className="text-muted text-[11px]">{epocNote}</p>}
            <span className="flex items-center gap-0.5 text-accent-blue text-xs font-semibold shrink-0">
              Full breakdown
              <ChevronRight size={14} aria-hidden="true" />
            </span>
          </div>
        }
        onClick={() => onOpenBreakdown?.(model.date)}
      />

      {onOpenActivityDay && (
        <DaySheetLink
          icon={ActivityIcon}
          title="Activity"
          detail={describeActivity(model)}
          onClick={() => onOpenActivityDay(model.date)}
        />
      )}

      <div className={`divide-y divide-border/40 ${DAY_SHEET_CARD_CLASS}`}>
        <ReadingRow
          icon={WeightIcon}
          label="Weight"
          value={
            measurements.weight.value === null
              ? '—'
              : units.bodyWeight.format(measurements.weight.value)
          }
          delta={measurements.weight.delta}
          formatDelta={(delta) => units.bodyWeight.formatDelta(delta)}
        />
        {measurements.bodyFat.value !== null && (
          <ReadingRow
            icon={BodyFatIcon}
            label="Body fat"
            value={`${formatBodyFat(measurements.bodyFat.value)} %`}
            delta={measurements.bodyFat.delta}
            formatDelta={(delta) => formatSignedDelta(delta, '%', '')}
          />
        )}
        {isHeartRateTrackingEnabled(userData) &&
          measurements.restingHr.value !== null && (
            <ReadingRow
              icon={HeartRateIcon}
              label="Resting HR"
              note={
                describeRestingHrMethod(measurements.restingHr.method) ??
                undefined
              }
              value={`${measurements.restingHr.value} bpm`}
              delta={measurements.restingHr.delta}
              formatDelta={formatSignedBpm}
            />
          )}
      </div>

      <div>
        <DaySheetHeading>Nutrition</DaySheetHeading>
        <div className={`p-4 ${DAY_SHEET_CARD_CLASS}`}>
          {!model.nutrition.hasEntries ? (
            <p className="text-muted text-xs py-3 text-center">
              No food logged that day.
            </p>
          ) : (
            <>
              {/* Macro bar */}
              {macroTotal > 0 && (
                <div className="flex h-2.5 rounded-full overflow-hidden bg-surface mb-4">
                  <div
                    className="bg-accent-red"
                    style={{
                      width: `${Math.max(
                        2,
                        (macroCalories.protein / macroTotal) * 100
                      )}%`,
                    }}
                  />
                  <div
                    className="bg-accent-teal"
                    style={{
                      width: `${Math.max(
                        2,
                        (macroCalories.carbs / macroTotal) * 100
                      )}%`,
                    }}
                  />
                  <div
                    className="bg-accent-yellow"
                    style={{
                      width: `${Math.max(
                        2,
                        (macroCalories.fats / macroTotal) * 100
                      )}%`,
                    }}
                  />
                </div>
              )}

              {/* Macros — app icons + accent colors, single row */}
              <div className="grid grid-cols-3 gap-2 text-center mb-3">
                <div>
                  <ProteinIcon
                    size={18}
                    className="text-accent-red mx-auto mb-1"
                  />
                  <p className="text-[11px] text-muted">Protein</p>
                  <p className="text-foreground font-bold text-base">
                    {model.nutrition.totals.protein} g
                  </p>
                </div>
                <div>
                  <CarbsIcon
                    size={18}
                    className="text-accent-teal mx-auto mb-1"
                  />
                  <p className="text-[11px] text-muted">Carbs</p>
                  <p className="text-foreground font-bold text-base">
                    {model.nutrition.totals.carbs} g
                  </p>
                </div>
                <div>
                  <FatIcon
                    size={18}
                    className="text-accent-yellow mx-auto mb-1"
                  />
                  <p className="text-[11px] text-muted">Fats</p>
                  <p className="text-foreground font-bold text-base">
                    {model.nutrition.totals.fats} g
                  </p>
                </div>
              </div>

              {/* Micros — canonical nutrient colors; fiber lives here */}
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-t border-border/40 pt-3">
                {MICRO_KEYS_ORDER.filter(
                  (key) => model.nutrition.micros[key] != null
                ).map((key) => (
                  <span
                    key={key}
                    className="inline-flex items-baseline gap-1 text-xs"
                  >
                    <span className="text-muted">
                      {NUTRIENT_META[key].label}
                    </span>
                    <span
                      className={`font-semibold ${NUTRIENT_TEXT_CLASS[key]}`}
                    >
                      {model.nutrition.micros[key]} {NUTRIENT_META[key].unit}
                    </span>
                  </span>
                ))}
                {MICRO_KEYS_ORDER.every(
                  (key) => model.nutrition.micros[key] == null
                ) && (
                  <span className="text-muted text-xs">No micros tracked</span>
                )}
              </div>

              {/* Meals */}
              <div className="mt-3 pt-3 border-t border-border/40 flex flex-col gap-2">
                {model.nutrition.meals.map((meal) => {
                  const MealIcon = meal.icon ?? BookOpen;
                  return (
                    <div key={meal.key} className="flex items-center gap-2.5">
                      <span className="text-muted">
                        <MealIcon size={15} />
                      </span>
                      <p className="text-foreground text-sm font-medium flex-1 min-w-0 truncate">
                        {meal.label}
                        <span className="text-muted font-normal">
                          {' '}
                          · {meal.entryCount}{' '}
                          {meal.entryCount === 1 ? 'item' : 'items'}
                        </span>
                      </p>
                      <p className="text-foreground font-bold text-sm shrink-0">
                        {units.energy.value(meal.calories)} {units.energy.unit}
                      </p>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {phaseContext && (
        <div>
          <DaySheetHeading>Phase</DaySheetHeading>
          <div className={`p-4 ${DAY_SHEET_CARD_CLASS}`}>
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-foreground font-bold text-sm truncate">
                {phaseContext.name}
              </p>
              <CalendarPill
                tone={
                  phaseContext.complete
                    ? 'green'
                    : phaseContext.partial
                      ? 'amber'
                      : 'muted'
                }
              >
                {phaseContext.empty
                  ? 'Empty log'
                  : phaseContext.complete
                    ? 'Complete'
                    : 'Partial'}
              </CalendarPill>
            </div>
            {phaseContext.notes !== '' && (
              <p className="text-muted text-xs italic mt-2 leading-relaxed whitespace-pre-line">
                “{phaseContext.notes}”
              </p>
            )}
          </div>
        </div>
      )}
    </DaySheet>
  );
};
