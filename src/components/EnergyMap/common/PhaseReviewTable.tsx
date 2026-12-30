import { useUnits } from '../../../hooks/useUnits.ts';
import { ComparisonTable } from '../modals/phases/PhaseSheet.tsx';
import type { PhaseReview } from '../../../utils/phases/phaseReview.ts';

const NONE = '—';

/** What a phase did against the plan it started with. */
export const PhaseReviewTable = ({ review }: { review: PhaseReview }) => {
  const { bodyWeight, energy } = useUnits();
  const { days, change, plannedChange, pacePercent, plannedPacePercent } =
    review;
  const kg = (value: number) => {
    const number = bodyWeight.toNumber(value) ?? 0;
    return `${number > 0 ? '+' : ''}${number.toFixed(1)}`;
  };
  return (
    <ComparisonTable
      rows={[
        {
          label: `Weight, ${bodyWeight.linearUnit}`,
          actual: kg(change),
          plan: plannedChange === null ? kg(0) : kg(plannedChange),
        },
        {
          label: 'Length, days',
          actual: String(review.lengthDays),
          plan: String(review.plannedDays),
        },
        ...(plannedPacePercent === null
          ? []
          : [
              {
                label: 'Pace, % a week',
                actual: pacePercent === null ? NONE : pacePercent.toFixed(2),
                plan: plannedPacePercent.toFixed(2),
              },
            ]),
        {
          label: `Avg intake, ${energy.unit}`,
          actual: energy.value(days.avgIntake),
          plan: energy.value(days.avgTarget),
        },
        {
          label: 'Days on target',
          actual: String(days.onTargetDays),
          plan: `of ${days.loggedDays}`,
        },
      ]}
    />
  );
};
