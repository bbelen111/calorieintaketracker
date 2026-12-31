import { memo, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import {
  CardioIcon,
  NeatIcon,
  StepsIcon,
  TrainingIcon,
} from '../../../constants/appearance/appIcons.ts';
import { useFirstFit } from '../../../hooks/useFirstFit.ts';
import { useTodayEnergy } from '../../../hooks/useTodayEnergy.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { calculateTrainingSessionCalories } from '../../../utils/calculations/calculations.ts';
import { formatCustomTdeeModifierPercent } from '../../../utils/calculations/customTdeeModifier.ts';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from '../../../utils/calculations/epoc.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../../utils/data/dateKeys.ts';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  CardioSession,
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { UserData } from '../../../types/userData.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';

export type ActivityBurnHub = 'steps' | 'workout' | 'cardio';
type SegmentMode = 'full' | 'stacked' | 'icons';
type HeaderMode = 'full' | 'short' | 'tight' | 'bare';

interface ActivityBurnHeaderProps {
  /** `null` without a TDEE to compare with. */
  burnPercent: number | null;
  todayTdee: number;
  customTdeeModifierPercent: number;
  totalEpoc: number;
  activeBurnTotal: number;
  energyUnit: string;
  formatEnergyValue: UnitFormatter['energy']['value'];
  onOpenTodayBreakdown?: () => void;
}

interface BurnSegment {
  key: 'steps' | 'training' | 'cardio' | 'neat';
  label: string;
  /** Rounded, so the parts add up to the total shown. */
  kcal: number;
  exact: number;
  colorClass: string;
  textClass: string;
  hoverBgClass: string;
  /** `null` for NEAT, which opens its own editor instead of a hub. */
  hub: ActivityBurnHub | null;
  ariaLabel: string;
  icon: LucideIcon;
  /** Stands on planned steps, so it is drawn faded. */
  isEstimated?: boolean;
}

interface BurnSegmentItem extends BurnSegment {
  isClickable: boolean;
  valueText: string;
}

interface ActivityBurnSegmentsProps {
  segments: BurnSegmentItem[];
  onOpenDailyActivityOverride?: () => void;
  onOpenActivityHub?: (hub: ActivityBurnHub) => void;
}

export interface ActivityBurnBandProps extends Omit<
  ActivityBurnSegmentsProps,
  'segments'
> {
  userData?: UserData;
  selectedGoal?: string;
  healthSyncConnected?: boolean | null;
  trainingCalories?: number;
  trainingSessions?: TrainingSession[];
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  cardioSessions?: CardioSession[];
  calculateCardioCalories?: (session: CardioSession) => number;
  totalCardioBurn?: number;
  onOpenTodayBreakdown?: () => void;
}

const ESTIMATED_CLASS = 'opacity-45';

const BURN_HEADER_CANDIDATES: HeaderMode[] = ['full', 'short', 'tight'];

/**
 * The Activity Burn title row. Merges any custom TDEE modifier into the single
 * breakdown pill. When the row runs out of room the EPOC tag goes first
 * (`+83 EPOC` -> `+83`), then the title gets smaller and the pill loses its
 * `TDEE`, and at the very largest text the EPOC tag goes. The row never wraps and
 * never crowds the total.
 */
const ActivityBurnHeader = ({
  burnPercent,
  todayTdee,
  customTdeeModifierPercent,
  totalEpoc,
  activeBurnTotal,
  energyUnit,
  formatEnergyValue,
  onOpenTodayBreakdown,
}: ActivityBurnHeaderProps) => {
  const totalText = formatEnergyValue(activeBurnTotal);
  const tdeeText = formatEnergyValue(todayTdee);
  const epocText = totalEpoc > 0 ? formatEnergyValue(totalEpoc) : '';
  const modText =
    customTdeeModifierPercent !== 0
      ? formatCustomTdeeModifierPercent(customTdeeModifierPercent)
      : '';
  const percentText = burnPercent != null ? `~${burnPercent}%` : '—';
  const pillTitle =
    burnPercent != null
      ? `~${burnPercent}% of daily TDEE · ${tdeeText} ${energyUnit}`
      : undefined;
  const measureKey = `${percentText}|${modText}|${totalText}|${epocText}|${energyUnit}`;
  const { frameRef, probeRef, firstFit } = useFirstFit(measureKey);
  const activeMode = BURN_HEADER_CANDIDATES[firstFit] ?? 'bare';

  const renderRow = (mode: HeaderMode, interactive: boolean) => {
    const isTight = mode === 'tight' || mode === 'bare';
    const titleClass = `shrink-0 font-bold leading-none text-foreground ${isTight ? 'text-[14px]' : 'text-lg'}`;
    const pillClass = `inline-flex shrink-0 items-center gap-0.5 rounded-full border border-accent-blue/20 bg-accent-blue/10 px-2 py-0.5 text-[11px] font-medium leading-tight text-accent-blue tabular-nums ${
      interactive
        ? 'transition-all pressable-inline focus-ring md:hover:bg-accent-blue/20'
        : ''
    }`;
    const pillInner = (
      <>
        <span>
          {burnPercent != null && !isTight
            ? `${percentText} TDEE`
            : percentText}
        </span>
        {modText && (
          <>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="font-semibold text-accent-amber">{modText}</span>
          </>
        )}
        <ChevronRight size={10} className="shrink-0" aria-hidden="true" />
      </>
    );

    return (
      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
        <div className="flex min-w-0 items-center gap-1.5">
          {interactive ? (
            <h2 className={titleClass}>Activity Burn</h2>
          ) : (
            <span className={titleClass}>Activity Burn</span>
          )}
          {interactive ? (
            <button
              type="button"
              onClick={onOpenTodayBreakdown}
              className={pillClass}
              title={pillTitle}
              aria-label="Open today's calorie breakdown"
            >
              {pillInner}
            </button>
          ) : (
            <span className={pillClass}>{pillInner}</span>
          )}
        </div>
        <div className="flex shrink-0 items-baseline gap-1 tabular-nums">
          {totalEpoc > 0 && mode !== 'bare' && (
            <span
              data-testid={interactive ? 'activity-burn-epoc' : undefined}
              aria-label={
                interactive ? `+${epocText} ${energyUnit} EPOC` : undefined
              }
              className="whitespace-nowrap text-[11px] font-semibold text-accent-teal"
            >
              {mode === 'full' ? `+${epocText} EPOC` : `+${epocText}`}
            </span>
          )}
          <span
            data-testid={interactive ? 'activity-burn-total' : undefined}
            className="text-2xl font-extrabold leading-none text-foreground tabular-nums"
          >
            {totalText}
            <span className="ml-0.5 text-xs font-medium text-muted">
              {energyUnit}
            </span>
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={frameRef}
      data-testid="activity-burn-header"
      data-layout={activeMode}
      className="relative"
    >
      <div
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden whitespace-nowrap"
      >
        {BURN_HEADER_CANDIDATES.map((mode) => (
          <div key={mode} className="w-max">
            {renderRow(mode, false)}
          </div>
        ))}
      </div>
      {renderRow(activeMode, true)}
    </div>
  );
};

const BURN_SEGMENT_CANDIDATES: SegmentMode[] = ['full', 'stacked'];

/**
 * The burn legend. Names sit beside their values while that fits on one line,
 * and above them when it does not. The last resort is an icon and a chevron.
 */
const ActivityBurnSegments = ({
  segments,
  onOpenDailyActivityOverride,
  onOpenActivityHub,
}: ActivityBurnSegmentsProps) => {
  const measureKey = segments
    .map(
      (segment) =>
        `${segment.key}:${segment.valueText}:${segment.isClickable ? 1 : 0}`
    )
    .join('|');
  const { frameRef, probeRef, firstFit } = useFirstFit(measureKey);

  if (segments.length === 0) {
    return null;
  }

  const activeMode = BURN_SEGMENT_CANDIDATES[firstFit] ?? 'icons';

  const renderItem = (
    segment: BurnSegmentItem,
    mode: SegmentMode,
    interactive: boolean
  ) => {
    const SegIcon = segment.icon;
    const isStacked = mode === 'stacked';
    const dot = (
      <span
        data-testid="activity-burn-segment-dot"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${segment.colorClass} ${segment.isEstimated ? ESTIMATED_CLASS : ''}`}
        aria-hidden="true"
      />
    );
    const chevron = segment.isClickable && (
      <ChevronRight
        size={12}
        className="shrink-0 text-muted/60"
        aria-hidden="true"
      />
    );
    const value = (
      <span className={`font-semibold tabular-nums ${segment.textClass}`}>
        {segment.valueText}
      </span>
    );
    let inner: ReactNode;
    if (mode === 'icons') {
      inner = (
        <>
          <SegIcon
            className={`${segment.textClass} shrink-0`}
            size={15}
            aria-hidden="true"
          />
          {chevron}
        </>
      );
    } else if (isStacked) {
      inner = (
        <>
          <span className="flex items-center gap-1 text-xs leading-tight text-muted">
            {dot}
            {segment.label}
          </span>{' '}
          <span className="flex items-center gap-0.5 text-base leading-tight">
            {value}
            {chevron}
          </span>
        </>
      );
    } else {
      inner = (
        <>
          {dot}
          <span>
            <span className="text-muted">{segment.label}</span> {value}
          </span>
          {chevron}
        </>
      );
    }
    const layoutClass = `flex shrink-0 whitespace-nowrap rounded-md px-0.5 py-0.5 ${
      isStacked ? 'flex-col items-start' : 'items-center gap-1'
    }`;

    const { hub } = segment;
    if (interactive && segment.isClickable) {
      return (
        <button
          key={segment.key}
          type="button"
          onClick={() =>
            hub ? onOpenActivityHub?.(hub) : onOpenDailyActivityOverride?.()
          }
          className={`${layoutClass} pressable-inline focus-ring ${segment.textClass} ${segment.hoverBgClass}`}
          aria-label={segment.ariaLabel}
        >
          {inner}
        </button>
      );
    }

    return (
      <div key={`${mode}-${segment.key}`} className={layoutClass}>
        {inner}
      </div>
    );
  };

  return (
    <div
      ref={frameRef}
      data-testid="activity-burn-segments"
      data-layout={activeMode}
      className="relative mt-2"
    >
      {/* Candidate layouts at natural width, measured against container width. */}
      <div
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden whitespace-nowrap"
      >
        {BURN_SEGMENT_CANDIDATES.map((mode) => (
          <div
            key={mode}
            className="flex w-max flex-nowrap items-center gap-x-1.5 text-sm"
          >
            {segments.map((segment) => renderItem(segment, mode, false))}
          </div>
        ))}
      </div>
      <div
        data-testid="activity-burn-segments-row"
        className="flex flex-nowrap items-center justify-between gap-x-1.5 text-sm"
      >
        {segments.map((segment) => renderItem(segment, activeMode, true))}
      </div>
    </div>
  );
};

/**
 * The proportions bar. Every segment stays mounted, so logging a session grows
 * its colour in and slides the others along. The bar is `contain-strict`: the
 * browser re-lays out these four boxes and nothing else on the screen.
 */
const ActivityBurnBar = ({ segments }: { segments: BurnSegment[] }) => {
  const lastVisible = segments.findLast((segment) => segment.kcal > 0)?.key;

  return (
    <div
      data-testid="activity-burn-bar"
      aria-hidden="true"
      className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-highlight contain-strict"
    >
      {segments.map((segment) => (
        <div
          key={segment.key}
          data-burn-segment={segment.key}
          className={`burn-bar-segment h-full rounded-full ${segment.colorClass} ${segment.isEstimated ? ESTIMATED_CLASS : ''} ${
            segment.kcal > 0 ? 'min-w-[2px]' : ''
          } ${
            segment.kcal > 0 && segment.key !== lastVisible ? 'mr-[2px]' : ''
          }`}
          style={{ flexGrow: segment.kcal }}
        />
      ))}
    </div>
  );
};

/**
 * Today's Activity Burn, on the Activity bar: the total with its share of
 * TDEE, the proportions bar and a legend that opens each hub (NEAT opens its
 * own editor). Memoized on its own, so opening a hub never re-renders it.
 */
export const ActivityBurnBand = memo(function ActivityBurnBand({
  userData,
  selectedGoal,
  healthSyncConnected = null,
  trainingCalories,
  trainingSessions,
  trainingTypes,
  cardioTypes,
  cardioSessions,
  calculateCardioCalories,
  totalCardioBurn,
  onOpenTodayBreakdown,
  onOpenDailyActivityOverride,
  onOpenActivityHub,
}: ActivityBurnBandProps) {
  const units = useUnits();
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      selectedGoal: state.selectedGoal,
      trainingCalories: state.trainingCalories,
      trainingSessions: state.trainingSessions,
      trainingTypes: state.trainingTypes,
      cardioTypes: state.cardioTypes,
      totalCardioBurn: state.totalCardioBurn,
      calculateCardioSessionCalories: state.calculateCardioSessionCalories,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedTrainingTypes = trainingTypes ?? store.trainingTypes;
  const resolvedCardioTypes = cardioTypes ?? store.cardioTypes;
  const allTrainingSessions = trainingSessions ?? store.trainingSessions;
  const allCardioSessions = cardioSessions ?? resolvedUserData.cardioSessions;
  const priceCardio =
    calculateCardioCalories ?? store.calculateCardioSessionCalories;
  const trainingBurn = Number(trainingCalories ?? store.trainingCalories) || 0;
  const cardioBurn = Number(totalCardioBurn ?? store.totalCardioBurn) || 0;
  const todayDateKey = getTodayDateKey();
  const epocEnabled = resolvedUserData.epocEnabled ?? true;

  const todayTrainingSessions = useMemo(
    () =>
      (allTrainingSessions ?? []).filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [allTrainingSessions, todayDateKey]
  );
  const trainingEpoc = useMemo(
    () =>
      epocEnabled
        ? todayTrainingSessions.reduce((sum, session) => {
            const epoc = resolveTrainingSessionEpoc({
              session,
              exerciseCalories: calculateTrainingSessionCalories(
                session,
                resolvedUserData,
                resolvedTrainingTypes
              ),
              trainingType: resolvedTrainingTypes?.[session?.type],
              userData: resolvedUserData,
            });
            return sum + (Number(epoc?.totalCalories) || 0);
          }, 0)
        : 0,
    [
      epocEnabled,
      resolvedTrainingTypes,
      resolvedUserData,
      todayTrainingSessions,
    ]
  );
  const cardioEpoc = useMemo(
    () =>
      epocEnabled
        ? (allCardioSessions ?? []).reduce((sum, session) => {
            if (normalizeDateKey(session?.date) !== todayDateKey) return sum;
            const epoc = resolveCardioSessionEpoc({
              session,
              exerciseCalories: priceCardio(session),
              cardioType: resolvedCardioTypes?.[session?.type],
              userData: resolvedUserData,
            });
            return sum + (Number(epoc?.totalCalories) || 0);
          }, 0)
        : 0,
    [
      allCardioSessions,
      epocEnabled,
      priceCardio,
      resolvedCardioTypes,
      resolvedUserData,
      todayDateKey,
    ]
  );

  const { breakdown, isEstimatedSteps, tdee } = useTodayEnergy({
    userData: resolvedUserData,
    todayDateKey,
    isTrainingDay: todayTrainingSessions.length > 0,
    selectedGoal: selectedGoal ?? store.selectedGoal,
    healthSyncConnected,
    cardioTypes: resolvedCardioTypes,
    trainingTypes: resolvedTrainingTypes,
  });

  const stepBurn = Math.round(Number(breakdown?.stepCalories) || 0);
  const neatBurn = Number(breakdown?.baseActivity) || 0;
  const neatOverride =
    resolvedUserData.dailyNeatOverrides?.[todayDateKey] ?? null;
  const hasNeatOverride =
    neatOverride != null && Number.isFinite(Number(neatOverride?.multiplier));

  const segments: BurnSegment[] = [
    {
      key: 'steps',
      label: isEstimatedSteps ? 'Steps (Est.)' : 'Steps',
      kcal: stepBurn,
      exact: Number(breakdown?.stepDetails?.calories ?? stepBurn) || 0,
      colorClass: 'bg-accent-green',
      textClass: 'text-accent-green',
      hoverBgClass: 'md:hover:bg-accent-green/10',
      hub: 'steps',
      ariaLabel: 'Open Steps hub',
      icon: StepsIcon,
      isEstimated: isEstimatedSteps,
    },
    {
      key: 'training',
      label: 'Training',
      kcal: Math.round(trainingBurn),
      exact: trainingBurn,
      colorClass: 'bg-accent-blue',
      textClass: 'text-accent-blue',
      hoverBgClass: 'md:hover:bg-accent-blue/10',
      hub: 'workout',
      ariaLabel: 'Open Workout hub',
      icon: TrainingIcon,
    },
    {
      key: 'cardio',
      label: 'Cardio',
      kcal: Math.round(cardioBurn),
      exact: cardioBurn,
      colorClass: 'bg-accent-red',
      textClass: 'text-accent-red',
      hoverBgClass: 'md:hover:bg-accent-red/10',
      hub: 'cardio',
      ariaLabel: 'Open Cardio hub',
      icon: CardioIcon,
    },
    {
      key: 'neat',
      label: 'NEAT',
      kcal: Math.round(neatBurn),
      exact: neatBurn,
      colorClass: 'bg-accent-purple',
      // Green while today's own NEAT level is set.
      textClass: hasNeatOverride ? 'text-accent-green' : 'text-accent-purple',
      hoverBgClass: hasNeatOverride
        ? 'md:hover:bg-accent-green/10'
        : 'md:hover:bg-accent-purple/10',
      hub: null,
      ariaLabel: "Adjust today's NEAT activity level",
      icon: NeatIcon,
    },
  ];
  const legendItems = segments
    .filter((segment) => segment.kcal > 0)
    .map((segment) => ({
      ...segment,
      isClickable: segment.hub == null || onOpenActivityHub != null,
      valueText: units.energy.value(segment.exact),
    }));
  const activeBurnTotal = segments.reduce(
    (sum, segment) => sum + segment.kcal,
    0
  );

  return (
    <div data-testid="activity-burn-band">
      <ActivityBurnHeader
        burnPercent={
          tdee > 0 ? Math.round((activeBurnTotal / tdee) * 100) : null
        }
        todayTdee={tdee}
        customTdeeModifierPercent={
          breakdown?.customTdeeModifierEnabled
            ? Number(breakdown?.customTdeeModifierPercent) || 0
            : 0
        }
        totalEpoc={Math.round(trainingEpoc) + Math.round(cardioEpoc)}
        activeBurnTotal={activeBurnTotal}
        energyUnit={units.energy.unit}
        formatEnergyValue={units.energy.value}
        onOpenTodayBreakdown={onOpenTodayBreakdown}
      />
      <ActivityBurnBar segments={segments} />
      <ActivityBurnSegments
        segments={legendItems}
        onOpenDailyActivityOverride={onOpenDailyActivityOverride}
        onOpenActivityHub={onOpenActivityHub}
      />
    </div>
  );
});
