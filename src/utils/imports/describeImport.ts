/**
 * The words the import review and the list of past imports use (pure;
 * Node-tested in tests/utils/imports/describeImport.test.ts).
 */
import {
  IMPORT_KINDS,
  IMPORT_KIND_ORDER,
} from '../../constants/imports/importKinds.ts';
import { formatDurationLabel } from '../formatting/time.ts';
import { formatBodyFat } from '../measurements/bodyFat.ts';
import { getSessionActiveSeconds } from '../sessions/sessionTiming.ts';
import type {
  ImportKind,
  ImportPlan,
  ImportPlanItem,
  ImportProblem,
} from '../../types/imports.ts';
import type { HeartRateEntry } from '../../types/measurements.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export const describeKindCount = (kind: ImportKind, count: number): string =>
  `${count.toLocaleString()} ${IMPORT_KINDS[kind][count === 1 ? 'one' : 'many']}`;

/** "41 weigh-ins, 3 body fat readings and 2 workouts" */
export const describeImportCounts = (
  counts: Partial<Record<ImportKind, number>>
): string => {
  const parts = IMPORT_KIND_ORDER.flatMap((kind) => {
    const count = counts[kind] ?? 0;
    return count > 0 ? [describeKindCount(kind, count)] : [];
  });
  const last = parts.pop() ?? '';
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
};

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

const describeHeartRate = ({ restingHr, avgHr }: HeartRateEntry): string =>
  [
    restingHr != null && `Resting ${restingHr} bpm`,
    avgHr != null && `average ${avgHr} bpm`,
  ]
    .filter(Boolean)
    .join(', ') || 'Heart rate';

/** The imported value of an item, and what it would replace. */
export const describeImportItem = (
  item: ImportPlanItem,
  units: UnitFormatter
): { incoming: string; current: string | null } => {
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
        incoming: describeFood(item.incoming, units),
        current: item.current && describeFood(item.current, units),
      };
    case 'workouts':
      return {
        incoming: `${item.incoming.label} · ${formatDurationLabel(
          getSessionActiveSeconds(item.incoming.draft) / 3600
        )}`,
        current: item.current,
      };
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
