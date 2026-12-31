/**
 * The words the import review and the list of past imports use (pure;
 * Node-tested in tests/utils/imports/describeImport.test.ts).
 */
import {
  IMPORT_KINDS,
  IMPORT_KIND_ORDER,
} from '../../constants/imports/importKinds.ts';
import {
  formatDurationLabel,
  getTimeOfDayFromEpochMs,
} from '../formatting/time.ts';
import { formatBodyFat } from '../measurements/bodyFat.ts';
import { getSessionActiveSeconds } from '../sessions/sessionTiming.ts';
import { getWorkoutTypeKey } from './planImport.ts';
import type {
  ImportKind,
  ImportPlan,
  ImportPlanItem,
  ImportProblem,
  WorkoutCandidate,
} from '../../types/imports.ts';
import type { HeartRateEntry } from '../../types/measurements.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export const describeKindCount = (kind: ImportKind, count: number): string =>
  `${count.toLocaleString()} ${IMPORT_KINDS[kind][count === 1 ? 'one' : 'many']}`;

/** "a, b and c" */
export const joinList = (parts: readonly string[]): string =>
  parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
    : (parts[0] ?? '');

/** "41 weigh-ins, 3 body fat readings and 2 workouts" */
export const describeImportCounts = (
  counts: Partial<Record<ImportKind, number>>
): string =>
  joinList(
    IMPORT_KIND_ORDER.flatMap((kind) => {
      const count = counts[kind] ?? 0;
      return count > 0 ? [describeKindCount(kind, count)] : [];
    })
  );

const describeFood = (
  meals: Record<string, { calories: number }[]>,
  units: UnitFormatter
): string => {
  const entries = Object.values(meals).flat();
  const calories = entries.reduce(
    (total, entry) => total + (Number(entry.calories) || 0),
    0
  );
  return `${units.energy.format(calories)} · ${entries.length} ${
    entries.length === 1 ? 'entry' : 'entries'
  }`;
};

const describeHeartRate = ({
  restingHr,
  avgHr,
  vo2Max,
}: HeartRateEntry): string =>
  [
    restingHr != null && `Resting ${restingHr} bpm`,
    avgHr != null && `average ${avgHr} bpm`,
    // Three values don't fit in a row; a file has no average.
    vo2Max != null && avgHr == null && `VO2 max ${vo2Max}`,
  ]
    .filter(Boolean)
    .join(', ') || 'Heart rate';

const describeWorkout = ({ label, startMs, draft }: WorkoutCandidate) => {
  const distance = draft.metrics?.distanceMeters;
  const { averageHeartRate } = draft;
  return {
    title: label,
    note: [
      startMs != null && getTimeOfDayFromEpochMs(startMs),
      averageHeartRate
        ? `${averageHeartRate} bpm`
        : 'No heart rate: moderate effort',
    ]
      .filter(Boolean)
      .join(' · '),
    duration: formatDurationLabel(getSessionActiveSeconds(draft) / 3600),
    distanceKm: distance == null ? null : distance / 1000,
  };
};

export interface ImportItemText {
  /** What the record is, where the date alone doesn't say it. */
  title?: string;
  note?: string;
  incoming: string;
  /** What it clashes with. */
  current: string | null;
}

/** The imported value of an item, and what it would replace. */
export const describeImportItem = (
  item: ImportPlanItem,
  units: UnitFormatter
): ImportItemText => {
  switch (item.kind) {
    case 'weight':
      return {
        incoming: units.bodyWeight.format(item.incoming),
        current:
          item.current == null ? null : units.bodyWeight.format(item.current),
      };
    case 'bodyFat':
      return {
        incoming: `${formatBodyFat(item.incoming)}%`,
        current:
          item.current == null ? null : `${formatBodyFat(item.current)}%`,
      };
    case 'food':
      return {
        note: item.app ?? undefined,
        incoming: describeFood(item.incoming, units),
        current: item.current && describeFood(item.current, units),
      };
    case 'workouts': {
      const { title, note, duration, distanceKm } = describeWorkout(
        item.incoming
      );
      return {
        title,
        note,
        incoming:
          distanceKm == null
            ? duration
            : `${units.distance.format(distanceKm, { digits: 1 })} · ${duration}`,
        current: item.current,
      };
    }
    case 'steps':
      return {
        incoming: `${item.incoming.steps.toLocaleString()} steps`,
        current: item.current && `${item.current.steps.toLocaleString()} steps`,
      };
    case 'heartRate':
      return {
        incoming: describeHeartRate(item.incoming),
        current: item.current && describeHeartRate(item.current),
      };
  }
};

export interface ImportGroup {
  kind: ImportKind;
  /** Newest first. */
  fresh: ImportPlanItem[];
  clashes: ImportPlanItem[];
  sameCount: number;
  problems: ImportProblem[];
}

/** Apps that logged the same days as another one, and on how many of them. */
export const listFoodApps = (
  items: readonly ImportPlanItem[]
): { name: string; days: number; isUsed: boolean }[] => {
  const byName = new Map<string, { days: number; usedDays: number }>();
  items.forEach((item) => {
    if (item.kind !== 'food') {
      return;
    }
    item.apps.forEach(({ name }) => {
      const { days, usedDays } = byName.get(name) ?? { days: 0, usedDays: 0 };
      byName.set(name, {
        days: days + 1,
        usedDays: usedDays + (item.app === name ? 1 : 0),
      });
    });
  });
  return Array.from(byName, ([name, { days, usedDays }]) => ({
    name,
    days,
    isUsed: days === usedDays,
  })).sort((a, b) => b.days - a.days);
};

export interface UntypedWorkouts {
  /** `getWorkoutTypeKey` */
  key: string;
  label: string;
  kind: WorkoutCandidate['kind'];
  count: number;
}

/** Activities of the ticked workouts that need a type before they can be saved. */
export const listUntypedWorkouts = (
  items: readonly ImportPlanItem[]
): UntypedWorkouts[] => {
  const byKey = new Map<string, UntypedWorkouts>();
  items.forEach((item) => {
    if (item.kind !== 'workouts' || item.incoming.type) {
      return;
    }
    const { label, kind } = item.incoming;
    const key = getWorkoutTypeKey(item.incoming);
    const count = (byKey.get(key)?.count ?? 0) + 1;
    byKey.set(key, { key, label, kind, count });
  });
  return Array.from(byKey.values()).sort((a, b) => b.count - a.count);
};

/** One group per kind the source had anything for. */
export const groupImportPlan = (plan: ImportPlan): ImportGroup[] =>
  IMPORT_KIND_ORDER.flatMap((kind) => {
    const items = plan.items.filter((item) => item.kind === kind).reverse();
    const problems = plan.problems.filter((problem) => problem.kind === kind);
    if (items.length === 0 && problems.length === 0) {
      return [];
    }
    return [
      {
        kind,
        fresh: items.filter(({ status }) => status === 'new'),
        clashes: items.filter(({ status }) => status === 'clash'),
        sameCount: items.filter(({ status }) => status === 'same').length,
        problems,
      },
    ];
  });
