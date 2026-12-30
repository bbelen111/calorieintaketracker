import { useMemo, useState } from 'react';
import { ChevronDown, Info, SearchX, Settings } from 'lucide-react';
import { IMPORT_KINDS } from '../../../../../constants/imports/importKinds.ts';
import { useUnits } from '../../../../../hooks/useUnits.ts';
import {
  describeImportItem,
  groupImportPlan,
  joinList,
} from '../../../../../utils/imports/describeImport.ts';
import { formatDateLabel } from '../../../../../utils/measurements/weight.ts';
import {
  ImportCheckbox,
  ImportCheckmark,
} from '../../../common/ImportCheckbox.tsx';
import {
  EMPTY_STATE_ACTION_CLASS,
  ModalEmptyState,
} from '../../../common/ModalEmptyState.tsx';
import { SegmentedToggle } from '../../../common/SegmentedToggle.tsx';
import { SmoothHeight } from '../../../common/SmoothHeight.tsx';
import { ImportFoodApps, ImportFoodAppToggle } from './ImportFoodApps.tsx';
import { ImportWorkoutTypes } from './ImportWorkoutTypes.tsx';
import type { ReactNode } from 'react';
import type {
  ImportHub,
  ImportOutcome,
} from '../../../../../hooks/useImportHub.ts';
import type {
  ImportPlan,
  ImportPlanItem,
} from '../../../../../types/imports.ts';
import type { ImportGroup } from '../../../../../utils/imports/describeImport.ts';

type Select = ImportHub['select'];
type ChooseFoodApp = ImportHub['chooseFoodApp'];

/** Rows a list adds at a time: years of history would freeze the sheet. */
const ROWS_PER_PAGE = 30;

const CLASH_OPTIONS = ['mine', 'imported'] as const;

const joinLabels = (kinds: ImportOutcome['refused']): string =>
  joinList(kinds.map((kind) => IMPORT_KINDS[kind].label.toLowerCase()));

/** What the read left out, and why. */
const describeOutcome = (
  {
    refused,
    failed,
    history,
    hasMoreWorkouts,
    workoutLimit,
    leftOut = [],
  }: ImportOutcome,
  sourceLabel: string
): string[] => [
  ...(refused.length > 0
    ? [
        `Not read, because access is off in ${sourceLabel}: ${joinLabels(refused)}.`,
      ]
    : []),
  ...(failed.length > 0
    ? [
        `Only partly read: ${joinLabels(failed)}. Import what is here, then search again later for the rest.`,
      ]
    : []),
  // With nothing allowed at all, the first line already says it.
  ...(history === 'refused' && refused.length === 0
    ? [
        `${sourceLabel} shares only about the last 30 days until you allow access to past data. Go back and search again to allow it.`,
      ]
    : []),
  ...(history === 'unsupported'
    ? [
        `This version of ${sourceLabel} shares only about the last 30 days. Update it to import older data.`,
      ]
    : []),
  ...(leftOut.length > 0 ? [`Not imported: ${joinList(leftOut)}.`] : []),
  ...(hasMoreWorkouts
    ? [
        `These are the newest ${workoutLimit} workouts you don't have yet. Import them, then search again for older ones.`,
      ]
    : []),
];

const PagedList = <Item,>({
  items,
  children,
}: {
  items: readonly Item[];
  children: (item: Item, index: number) => ReactNode;
}) => {
  const [limit, setLimit] = useState(ROWS_PER_PAGE);
  const remaining = items.length - limit;
  return (
    <>
      <ul className="divide-y divide-border/40">
        {items.slice(0, limit).map(children)}
      </ul>
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setLimit(limit + ROWS_PER_PAGE)}
          className="w-full rounded-lg py-2.5 text-sm font-semibold text-accent-blue pressable-inline focus-ring"
        >
          Show {Math.min(remaining, ROWS_PER_PAGE)} more of{' '}
          {remaining.toLocaleString()}
        </button>
      )}
    </>
  );
};

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h5 className="text-xs font-semibold text-muted">{children}</h5>
);

const ClashRow = ({
  item,
  isImported,
  onSelect,
  onChooseFoodApp,
}: {
  item: ImportPlanItem;
  isImported: boolean;
  onSelect: Select;
  onChooseFoodApp: ChooseFoodApp;
}) => {
  const units = useUnits();
  const { title, incoming, current } = describeImportItem(item, units);
  const dateLabel = formatDateLabel(item.date);
  // A workout is added next to the session it overlaps; it replaces nothing.
  const isWorkout = item.kind === 'workouts';
  const labels = isWorkout
    ? { mine: 'Skip', imported: 'Import too' }
    : { mine: `Keep ${current ?? 'mine'}`, imported: `Use ${incoming}` };
  return (
    <li className="py-3">
      <p className="mb-1.5 text-sm font-medium text-foreground">{dateLabel}</p>
      {isWorkout && (
        <p className="mb-2 text-xs text-muted">
          {title} · {incoming}, overlaps {current}
        </p>
      )}
      <ImportFoodAppToggle
        item={item}
        dateLabel={dateLabel}
        onChoose={onChooseFoodApp}
      />
      <SegmentedToggle
        options={CLASH_OPTIONS.map((id) => ({ id, label: labels[id] }))}
        value={isImported ? 'imported' : 'mine'}
        onChange={(id) => onSelect([item.id], id === 'imported')}
        ariaLabel={`Value for ${dateLabel}`}
      />
    </li>
  );
};

const GroupCard = ({
  group,
  sourceLabel,
  selectedIds,
  onSelect,
  onChooseFoodApp,
  startsOpen,
  children,
}: {
  group: ImportGroup;
  sourceLabel: string;
  selectedIds: ReadonlySet<string>;
  onSelect: Select;
  onChooseFoodApp: ChooseFoodApp;
  startsOpen: boolean;
  /** Always visible, between the header and the items. */
  children?: ReactNode;
}) => {
  const units = useUnits();
  const [isOpen, setIsOpen] = useState(startsOpen);
  const { kind, fresh, clashes, sameCount, problems } = group;
  const { label, icon: Icon } = IMPORT_KINDS[kind];
  const isWorkouts = kind === 'workouts';
  const freshOn = fresh.filter(({ id }) => selectedIds.has(id)).length;
  const clashesOn = clashes.filter(({ id }) => selectedIds.has(id)).length;
  const counts = [
    fresh.length > 0 && `${fresh.length.toLocaleString()} new`,
    clashes.length > 0 &&
      `${clashes.length.toLocaleString()} ${clashes.length === 1 ? 'clash' : 'clashes'}`,
    sameCount > 0 && `${sameCount.toLocaleString()} already there`,
    problems.length > 0 &&
      `${problems.length.toLocaleString()} couldn't be read`,
  ].filter(Boolean);
  const hasDetails = fresh.length + clashes.length + problems.length > 0;

  return (
    <section
      aria-label={label}
      className="overflow-hidden rounded-xl border border-border bg-surface-highlight/40"
    >
      <div className="flex items-center gap-1 py-1.5 pl-1.5 pr-3">
        {fresh.length > 0 ? (
          <ImportCheckbox
            checked={
              freshOn === 0 ? false : freshOn === fresh.length ? true : 'mixed'
            }
            label={`Import new ${IMPORT_KINDS[kind].many}`}
            onChange={(isOn) =>
              onSelect(
                fresh.map(({ id }) => id),
                isOn
              )
            }
          />
        ) : (
          <span className="w-2.5" />
        )}
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          disabled={!hasDetails}
          aria-expanded={hasDetails ? isOpen : undefined}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-ring"
        >
          <Icon
            size={20}
            aria-hidden="true"
            className="shrink-0 text-accent-blue"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-foreground">
              {label}
            </span>
            <span className="block text-xs text-muted">
              {counts.join(' · ')}
            </span>
          </span>
          {hasDetails && (
            <ChevronDown
              size={18}
              aria-hidden="true"
              className={`shrink-0 text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
            />
          )}
        </button>
      </div>

      {children}

      <SmoothHeight>
        {isOpen && hasDetails && (
          <div className="space-y-5 border-t border-border/60 px-4 py-3">
            {clashes.length > 0 && (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <SectionTitle>
                    {isWorkouts
                      ? 'You already have a workout at that time'
                      : 'You already have a different value'}
                  </SectionTitle>
                  {clashes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelect(
                          clashes.map(({ id }) => id),
                          clashesOn < clashes.length
                        )
                      }
                      className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-accent-blue pressable-inline focus-ring"
                    >
                      {clashesOn < clashes.length
                        ? isWorkouts
                          ? 'Import all'
                          : 'Use all imported'
                        : isWorkouts
                          ? 'Skip all'
                          : 'Keep all mine'}
                    </button>
                  )}
                </div>
                <PagedList items={clashes}>
                  {(item) => (
                    <ClashRow
                      key={item.id}
                      item={item}
                      isImported={selectedIds.has(item.id)}
                      onSelect={onSelect}
                      onChooseFoodApp={onChooseFoodApp}
                    />
                  )}
                </PagedList>
              </div>
            )}

            {fresh.length > 0 && (
              <div>
                <SectionTitle>New</SectionTitle>
                <PagedList items={fresh}>
                  {(item) => {
                    const isOn = selectedIds.has(item.id);
                    const { title, note, incoming } = describeImportItem(
                      item,
                      units
                    );
                    const dateLabel = formatDateLabel(item.date);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isOn}
                          onClick={() => onSelect([item.id], !isOn)}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg py-1.5 text-left text-sm focus-ring"
                        >
                          <ImportCheckmark checked={isOn} />
                          <span className="min-w-0 flex-1 text-muted">
                            {title && (
                              <span className="block font-medium text-foreground">
                                {title}
                              </span>
                            )}
                            <span className={title ? 'block text-xs' : ''}>
                              {note ? `${dateLabel} · ${note}` : dateLabel}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-foreground">
                            {incoming}
                          </span>
                        </button>
                        <ImportFoodAppToggle
                          item={item}
                          dateLabel={dateLabel}
                          onChoose={onChooseFoodApp}
                        />
                      </li>
                    );
                  }}
                </PagedList>
              </div>
            )}

            {problems.length > 0 && (
              <div>
                <SectionTitle>Couldn&apos;t be read</SectionTitle>
                <PagedList items={problems}>
                  {(problem, index) => (
                    <li key={index} className="py-2 text-sm">
                      <p className="text-foreground">
                        {formatDateLabel(problem.label) || problem.label}
                      </p>
                      <p className="text-xs text-muted">{problem.reason}</p>
                    </li>
                  )}
                </PagedList>
              </div>
            )}

            {clashes.length > 0 && !isWorkouts && (
              <p className="text-xs text-muted">
                Yours are kept unless you switch them to the value from{' '}
                {sourceLabel}.
              </p>
            )}
          </div>
        )}
      </SmoothHeight>
    </section>
  );
};

/** Step 3: what would change, one group per kind of data. */
export const ImportReviewPanel = ({
  hub,
  plan,
  outcome,
  onManageAccess,
}: {
  hub: ImportHub;
  plan: ImportPlan;
  outcome: ImportOutcome;
  /** Opens the health store's permissions, where the platform can. */
  onManageAccess?: () => void;
}) => {
  const groups = useMemo(() => groupImportPlan(plan), [plan]);
  const notices = describeOutcome(outcome, plan.sourceLabel);
  const canAllowMore =
    outcome.refused.length > 0 || outcome.history === 'refused';

  const accessButton = canAllowMore && onManageAccess && (
    <button
      type="button"
      onClick={onManageAccess}
      className={EMPTY_STATE_ACTION_CLASS}
    >
      <Settings size={16} aria-hidden="true" />
      Manage permissions
    </button>
  );

  if (groups.length === 0) {
    return (
      <ModalEmptyState
        icon={SearchX}
        iconClassName="text-muted"
        title="Nothing to import"
        description={
          notices.length > 0
            ? notices.join(' ')
            : hub.isHealthPlan
              ? `${plan.sourceLabel} has no data for this period. If you expected some, check that Energy Map may read it, or go further back.`
              : `${plan.sourceLabel} has nothing in it that the app can use.`
        }
      >
        {accessButton}
      </ModalEmptyState>
    );
  }

  return (
    <div className="space-y-4">
      {notices.map((notice) => (
        <p
          key={notice}
          className="flex gap-2.5 rounded-xl border border-accent-amber/30 bg-accent-amber/10 px-3.5 py-3 text-sm text-foreground"
        >
          <Info
            size={17}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent-amber"
          />
          {notice}
        </p>
      ))}
      {accessButton}
      {groups.map((group) => (
        <GroupCard
          key={group.kind}
          group={group}
          sourceLabel={plan.sourceLabel}
          selectedIds={hub.selectedIds}
          onSelect={hub.select}
          onChooseFoodApp={hub.chooseFoodApp}
          startsOpen={groups.length === 1}
        >
          {group.kind === 'workouts' && (
            <ImportWorkoutTypes hub={hub} group={group} />
          )}
          {group.kind === 'food' && (
            <ImportFoodApps group={group} onChoose={hub.chooseFoodApp} />
          )}
        </GroupCard>
      ))}
      <p className="text-xs text-muted">
        New history can change your adaptive and rolling figures.
      </p>
    </div>
  );
};
