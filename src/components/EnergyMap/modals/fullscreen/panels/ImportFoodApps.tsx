import { useMemo } from 'react';
import { listFoodApps } from '../../../../../utils/imports/describeImport.ts';
import { ImportCheckmark } from '../../../common/ImportCheckbox.tsx';
import { SegmentedToggle } from '../../../common/SegmentedToggle.tsx';
import type { ImportHub } from '../../../../../hooks/useImportHub.ts';
import type { ImportPlanItem } from '../../../../../types/imports.ts';
import type { ImportGroup } from '../../../../../utils/imports/describeImport.ts';

type ChooseFoodApp = ImportHub['chooseFoodApp'];

/** One day's switch between the apps that logged it. */
export const ImportFoodAppToggle = ({
  item,
  dateLabel,
  onChoose,
}: {
  item: ImportPlanItem;
  dateLabel: string;
  onChoose: ChooseFoodApp;
}) =>
  item.kind === 'food' && item.apps.length > 1 ? (
    <SegmentedToggle
      options={item.apps.map(({ name }) => ({ id: name, label: name }))}
      value={item.app ?? ''}
      onChange={(name) => onChoose(name, item.id)}
      ariaLabel={`App for ${dateLabel}`}
      className="mb-2"
    />
  ) : null;

/** Settles which app's food to take on all days that several apps logged. */
export const ImportFoodApps = ({
  group,
  onChoose,
}: {
  group: ImportGroup;
  onChoose: ChooseFoodApp;
}) => {
  const apps = useMemo(
    () => listFoodApps([...group.fresh, ...group.clashes]),
    [group]
  );
  if (apps.length === 0) {
    return null;
  }
  return (
    <div className="border-t border-border/60 px-4 py-3">
      <h5 className="text-xs font-semibold text-muted">
        Some days have food from more than one app. Which one should count?
      </h5>
      <ul className="mt-2 space-y-2">
        {apps.map(({ name, days, isUsed }) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={isUsed}
              onClick={() => onChoose(name)}
              className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface-highlight px-3 py-2.5 text-left text-sm pressable-card focus-ring"
            >
              <span className="min-w-0 flex-1 text-foreground">
                {name}
                <span className="text-muted">
                  {' '}
                  · {days} {days === 1 ? 'day' : 'days'}
                </span>
              </span>
              <ImportCheckmark checked={isUsed} />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">
        Only one app counts per day, so nothing is added twice. You can also
        switch single days below.
      </p>
    </div>
  );
};
