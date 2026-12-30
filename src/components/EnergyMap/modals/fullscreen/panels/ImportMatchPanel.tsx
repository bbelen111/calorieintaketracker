import { useMemo, useState } from 'react';
import { useAnimatedModal } from '../../../../../hooks/useAnimatedModal.ts';
import { joinList } from '../../../../../utils/imports/describeImport.ts';
import {
  FILE_FIELDS,
  FILE_UNIT_LABELS,
  getActiveFields,
  getDateOrder,
  getSample,
  getUnits,
  isRequiredField,
  needsTimeZone,
} from '../../../../../utils/imports/files/matchColumns.ts';
import { getColumn } from '../../../../../utils/imports/files/fileTable.ts';
import { parseMoment } from '../../../../../utils/imports/files/fileValues.ts';
import { formatDateLabel } from '../../../../../utils/measurements/weight.ts';
import { ImportPickerModal } from '../../lists/ImportPickerModal.tsx';
import { ImportKindList } from './ImportKindList.tsx';
import type {
  ImportFileState,
  ImportHub,
} from '../../../../../hooks/useImportHub.ts';
import type { FileField } from '../../../../../utils/imports/files/matchColumns.ts';
import type { DateOrder } from '../../../../../utils/imports/files/fileValues.ts';

const HEADING_CLASS = 'mb-2 text-sm font-semibold text-foreground';
const ROW_CLASS =
  'flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors focus-ring active:bg-surface-highlight';

/** A question the file leaves open. Nothing is chosen until the user does. */
const Question = <Id extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id | null;
  onChange: (id: Id) => void;
}) => (
  <div className="px-4 pb-3">
    <p className="mb-2 text-xs text-muted">{label}</p>
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const isSelected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(option.id)}
            className={`min-h-10 rounded-lg border px-3.5 py-2 text-sm font-semibold pressable-inline focus-ring ${
              isSelected
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-surface-highlight text-foreground'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  </div>
);

/** The first date that reads differently in the two orders, both ways. */
const describeOrders = (values: readonly string[]) => {
  const sample = values.find((value) => !parseMoment(value)) ?? values[0] ?? '';
  const read = (order: DateOrder) =>
    formatDateLabel(parseMoment(sample, { order })?.date);
  return {
    sample,
    options: [
      { id: 'dmy' as const, label: read('dmy') },
      { id: 'mdy' as const, label: read('mdy') },
    ],
  };
};

/** For a file the app doesn't know: which column holds what, in which unit. */
export const ImportMatchPanel = ({
  hub,
  file,
}: {
  hub: ImportHub;
  file: ImportFileState;
}) => {
  const { tables, tableIndex, table, match } = file;
  const picker = useAnimatedModal();
  // `'table'` picks the list, a field its column.
  const [active, setActive] = useState<FileField | 'table'>('table');
  const openPicker = (next: FileField | 'table') => {
    setActive(next);
    picker.open();
  };

  const columnOptions = useMemo(
    () =>
      table.headers.flatMap((label, id) => {
        const sample = getSample(table, id);
        return sample ? [{ id, label, detail: `e.g. ${sample}` }] : [];
      }),
    [table]
  );
  const missing = hub.missing;

  const renderField = (field: FileField) => {
    const column = match.columns[field];
    const units = getUnits(table, match, field);
    const isRequired = isRequiredField(field);
    const { label } = FILE_FIELDS[field];
    const orders =
      field === 'date' && getDateOrder(table, match) === 'unclear'
        ? describeOrders(getColumn(table, column))
        : null;
    return (
      <li key={field}>
        <button
          type="button"
          onClick={() => openPicker(field)}
          className={ROW_CLASS}
        >
          <span className="flex-1 font-medium text-foreground">{label}</span>
          <span className="min-w-0 max-w-[60%] text-right">
            {column === undefined ? (
              <span
                className={
                  isRequired ? 'font-semibold text-accent-blue' : 'text-muted'
                }
              >
                {isRequired ? 'Choose column' : 'Not in the file'}
              </span>
            ) : (
              <>
                <span className="block truncate font-semibold text-foreground">
                  {table.headers[column]}
                </span>
                <span className="block truncate text-xs text-muted">
                  {getSample(table, column)}
                </span>
              </>
            )}
          </span>
        </button>
        {orders && (
          <Question
            label={`Which day is ${orders.sample}?`}
            options={orders.options}
            value={match.dateOrder}
            onChange={(dateOrder) => hub.changeMatch({ dateOrder })}
          />
        )}
        {units.length > 1 && (
          <Question
            label={`What is ${label.toLowerCase()} measured in?`}
            options={units.map((id) => ({
              id,
              label: FILE_UNIT_LABELS[id] ?? id,
            }))}
            value={match.units[field] ?? null}
            onChange={(unit) =>
              hub.changeMatch({ units: { ...match.units, [field]: unit } })
            }
          />
        )}
        {field === 'time' && needsTimeZone(table, match) && (
          <Question
            label="Which time zone are the times in?"
            options={[
              { id: 'local', label: "This phone's" },
              { id: 'utc', label: 'UTC' },
            ]}
            value={match.isUtc ? 'utc' : 'local'}
            onChange={(zone) => hub.changeMatch({ isUtc: zone === 'utc' })}
          />
        )}
      </li>
    );
  };

  const selectOption = (id: number | null) => {
    if (active === 'table') {
      if (id !== null) {
        hub.chooseTable(id);
      }
    } else {
      hub.changeMatch({
        columns: { ...match.columns, [active]: id ?? undefined },
      });
    }
    picker.requestClose();
  };

  return (
    <div className="space-y-7">
      <p className="text-sm text-muted">
        The app doesn&apos;t know this file yet. Check what each column holds.
      </p>

      {tables.length > 1 && (
        <section>
          <h4 className={HEADING_CLASS}>List to import</h4>
          <div className="overflow-hidden rounded-xl border border-border bg-surface-highlight/40">
            <button
              type="button"
              onClick={() => openPicker('table')}
              className={ROW_CLASS}
            >
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                {table.name}
              </span>
              <span className="shrink-0 font-semibold text-accent-blue">
                Change
              </span>
            </button>
          </div>
        </section>
      )}

      <section>
        <h4 className={HEADING_CLASS}>What is in it</h4>
        <ImportKindList
          kinds={hub.fileKinds}
          selected={match.kinds}
          onToggle={(kind) =>
            hub.changeMatch({
              kinds: match.kinds.includes(kind)
                ? match.kinds.filter((other) => other !== kind)
                : [...match.kinds, kind],
            })
          }
        />
      </section>

      {match.kinds.length > 0 && (
        <section>
          <h4 className={HEADING_CLASS}>Columns</h4>
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface-highlight/40">
            {getActiveFields(match).map(renderField)}
          </ul>
        </section>
      )}

      {missing.length > 0 && (
        <p role="status" className="text-sm text-muted">
          Still to choose: {joinList(missing)}.
        </p>
      )}

      {(picker.isOpen || picker.isClosing) && (
        <ImportPickerModal
          isOpen={picker.isOpen}
          isClosing={picker.isClosing}
          onClose={picker.requestClose}
          title={
            active === 'table'
              ? 'List to import'
              : `${FILE_FIELDS[active].label} column`
          }
          options={
            active === 'table'
              ? tables.map(({ name, rows }, id) => ({
                  id,
                  label: name,
                  detail: `${rows.length.toLocaleString()} ${rows.length === 1 ? 'line' : 'lines'}`,
                }))
              : [
                  ...(isRequiredField(active)
                    ? []
                    : [{ id: null, label: 'Not in the file' }]),
                  ...columnOptions,
                ]
          }
          selectedId={
            active === 'table' ? tableIndex : (match.columns[active] ?? null)
          }
          onSelect={selectOption}
        />
      )}
    </div>
  );
};
