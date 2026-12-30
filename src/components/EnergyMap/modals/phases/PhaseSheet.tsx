/** The parts every phase sheet is built from. */
import { AnimatePresence } from 'framer-motion';
import { ChevronRight, Info, Minus, Plus, Trash2 } from 'lucide-react';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useContentRefresh } from '../../../../hooks/useContentRefresh.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import { addDays } from '../../../../utils/phases/phasePlanning.ts';
import { AnimatedNumber } from '../../common/AnimatedNumber.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import { RefreshText } from '../../common/RefreshText.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import { RevealItem } from '../fullscreen/SettingsReveal.tsx';
import { WeightPickerModal } from '../forms/WeightEntryModal.tsx';
import { DatePickerModal } from '../pickers/DatePickerModal.tsx';
import { NumericValuePickerModal } from '../pickers/NumericValuePickerModal.tsx';
import type { ReactNode } from 'react';
import type { DateKey } from '../../../../types/primitives.ts';

export interface PhaseSheetState {
  isOpen: boolean;
  isClosing: boolean;
  onClose: () => void;
}

export interface PhaseSheetProps extends PhaseSheetState {
  title: string;
  subtitle?: string | null;
  /** Short text on the title's line. */
  aside?: string;
  /** Where a sheet with several steps is; the subtitle says it in words. */
  steps?: { current: number; total: number } | null;
  /** Shows an info button at the top right. */
  onOpenInfo?: () => void;
  children: ReactNode;
}

const StepBar = ({ current, total }: { current: number; total: number }) => (
  <div
    aria-hidden="true"
    data-testid="phase-step-bar"
    className="mt-3.5 flex gap-1.5"
  >
    {Array.from({ length: total }, (_, index) => (
      <span
        key={index}
        data-filled={index < current}
        className="h-1 flex-1 overflow-hidden rounded-full bg-surface-highlight"
      >
        <span
          className="tracker-glide block h-full origin-left rounded-full bg-accent-blue"
          style={{ transform: `scaleX(${index < current ? 1 : 0})` }}
        />
      </span>
    ))}
  </div>
);

export const PhaseSheet = ({
  isOpen,
  isClosing,
  onClose,
  title,
  subtitle = null,
  aside,
  steps = null,
  onOpenInfo,
  children,
}: PhaseSheetProps) => (
  <ModalShell
    isOpen={isOpen}
    isClosing={isClosing}
    onClose={onClose}
    contentClassName="w-full md:max-w-lg p-6"
  >
    <div className="flex items-start justify-between gap-3">
      <h3 className="text-xl font-bold text-foreground">{title}</h3>
      {aside && (
        <p className="shrink-0 self-center text-sm tabular-nums text-muted">
          {aside}
        </p>
      )}
      {onOpenInfo && (
        <button
          type="button"
          onClick={onOpenInfo}
          aria-label="About phases"
          className="-m-2 shrink-0 rounded-full p-2 text-muted transition-all pressable-inline focus-ring md:hover:text-foreground"
        >
          <Info size={20} aria-hidden="true" />
        </button>
      )}
    </div>
    {subtitle && (
      <p className="mt-0.5 text-sm text-muted">
        <RefreshText text={subtitle} />
      </p>
    )}
    {steps && <StepBar {...steps} />}
    <div className="mt-5 space-y-4">{children}</div>
  </ModalShell>
);

interface SheetAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'danger';
}

export const DANGER_OUTLINE =
  'rounded-xl border border-accent-red/60 bg-accent-red/15 text-accent-red press-feedback focus-ring md:hover:bg-accent-red/20';

/**
 * Two equal buttons: the way back, then the way on. A delete button goes before
 * them, as in the tracker entry sheets.
 */
export const SheetActions = ({
  secondary,
  primary,
  remove,
}: {
  secondary?: SheetAction;
  primary: SheetAction;
  remove?: { label: string; onClick: () => void };
}) => (
  <div className="flex gap-3 pt-1">
    {remove && (
      <button
        type="button"
        aria-label={remove.label}
        onClick={remove.onClick}
        className={`inline-flex shrink-0 items-center justify-center px-4 py-2 ${DANGER_OUTLINE}`}
      >
        <Trash2 size={18} aria-hidden="true" />
      </button>
    )}
    {secondary && (
      <button
        type="button"
        onClick={secondary.onClick}
        className="flex-1 rounded-xl bg-surface-highlight px-3 py-3 font-medium text-foreground press-feedback focus-ring"
      >
        <RefreshText text={secondary.label} />
      </button>
    )}
    <button
      type="button"
      onClick={primary.onClick}
      disabled={primary.disabled}
      className={`flex-1 rounded-xl px-3 py-3 font-semibold press-feedback focus-ring disabled:cursor-not-allowed disabled:bg-surface-highlight disabled:text-muted ${
        primary.tone === 'danger'
          ? 'bg-accent-red text-primary-foreground'
          : 'bg-primary text-primary-foreground'
      }`}
    >
      <RefreshText text={primary.label} />
    </button>
  </div>
);

interface OptionCardProps {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description?: string | null;
  /** Two lines on the right: a value and its unit or meaning. */
  aside?: readonly [string, string] | null;
  dotClass?: string;
}

export const OptionCard = ({
  selected,
  onSelect,
  title,
  description = null,
  aside = null,
  dotClass,
}: OptionCardProps) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    onClick={onSelect}
    className={`flex w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition pressable-card focus-ring ${
      selected
        ? 'border-accent-blue bg-accent-blue/10'
        : 'border-border bg-surface-highlight/50'
    }`}
  >
    {dotClass && (
      <span
        aria-hidden="true"
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
      />
    )}
    <span className="min-w-0 flex-1">
      <span className="block font-semibold text-foreground">{title}</span>
      {description && (
        <RefreshText
          text={description}
          className="mt-0.5 block text-xs text-muted"
        />
      )}
    </span>
    {aside && (
      <span className="shrink-0 text-right">
        <span className="block text-sm font-semibold tabular-nums text-foreground">
          {aside[0]}
        </span>
        <span className="mt-0.5 block text-xs tabular-nums text-muted">
          {aside[1]}
        </span>
      </span>
    )}
  </button>
);

const ROW =
  'flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left';

/** A group of settings rows. */
export const FieldGroup = ({ children }: { children: ReactNode }) => (
  <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border bg-surface-highlight/50">
    {children}
  </div>
);

interface FieldRowProps {
  label: string;
  value: string;
  /** Muted text before the value, such as what it was. */
  before?: string | null;
  onClick?: () => void;
}

export const FieldRow = ({
  label,
  value,
  before = null,
  onClick,
}: FieldRowProps) => {
  const valueRef = useContentRefresh<HTMLSpanElement>(`${before} ${value}`);
  const content = (
    <>
      <span className="shrink-0 text-sm text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          ref={valueRef}
          className="truncate text-sm font-semibold tabular-nums text-foreground"
        >
          {before && (
            <span className="font-normal text-muted">{before} to </span>
          )}
          {value}
        </span>
        {onClick && (
          <ChevronRight
            size={16}
            aria-hidden="true"
            className="shrink-0 text-muted"
          />
        )}
      </span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={`${ROW} transition-colors active:bg-surface-highlight focus-ring`}
    >
      {content}
    </button>
  ) : (
    <div className={ROW}>{content}</div>
  );
};

/** A sheet's own section title, such as the name of a step. */
export const SheetHeading = ({ children }: { children: ReactNode }) => (
  <h4 className="text-lg font-bold text-foreground">{children}</h4>
);

const STEP_BUTTON =
  'flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-highlight text-foreground press-feedback focus-ring disabled:cursor-not-allowed disabled:opacity-40';

interface StepperProps {
  /** What a screen reader hears for the value, which opens its picker. */
  label: string;
  value: ReactNode;
  detail: string;
  onOpen: () => void;
  lower: { label: string; onClick: () => void; disabled?: boolean };
  raise: { label: string; onClick: () => void; disabled?: boolean };
}

/** The one value a step is about: large, with a button on either side. */
const Stepper = ({
  label,
  value,
  detail,
  onOpen,
  lower,
  raise,
}: StepperProps) => (
  <div className="flex items-center justify-between gap-2 py-1">
    <button
      type="button"
      aria-label={lower.label}
      onClick={lower.onClick}
      disabled={lower.disabled}
      className={STEP_BUTTON}
    >
      <Minus size={20} aria-hidden="true" />
    </button>
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className="min-w-0 flex-1 rounded-xl py-1 text-center press-feedback focus-ring"
    >
      <span className="block whitespace-nowrap text-4xl font-extrabold leading-none tabular-nums text-foreground">
        {value}
      </span>
      <RefreshText
        text={detail}
        className="mt-2 block text-sm tabular-nums text-muted"
      />
    </button>
    <button
      type="button"
      aria-label={raise.label}
      onClick={raise.onClick}
      disabled={raise.disabled}
      className={STEP_BUTTON}
    >
      <Plus size={20} aria-hidden="true" />
    </button>
  </div>
);

export const TargetWeightStepper = ({
  value,
  detail,
  onChange,
}: {
  value: number;
  detail: string;
  onChange: (kg: number) => void;
}) => {
  const { bodyWeight } = useUnits();
  const picker = useAnimatedModal();
  const down = bodyWeight.stepTarget(value, -1);
  const up = bodyWeight.stepTarget(value, 1);
  return (
    <>
      <Stepper
        label={`Target weight, ${bodyWeight.format(value, { fixed: 1 })}, ${detail}`}
        value={
          <>
            <AnimatedNumber
              value={value}
              format={(kg) => bodyWeight.parts(kg, { fixed: 1 })?.value ?? ''}
            />{' '}
            <span className="text-sm font-normal text-muted">
              {bodyWeight.parts(value)?.unit}
            </span>
          </>
        }
        detail={detail}
        onOpen={picker.open}
        lower={{
          label: 'Lower target',
          onClick: () => onChange(down),
          disabled: down >= value,
        }}
        raise={{
          label: 'Raise target',
          onClick: () => onChange(up),
          disabled: up <= value,
        }}
      />
      <WeightPickerModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        value={value}
        onCancel={picker.requestClose}
        onSave={(kg) => {
          if (kg) {
            onChange(kg);
          }
          picker.requestClose();
        }}
      />
    </>
  );
};

export const EndDateStepper = ({
  value,
  text,
  min,
  onChange,
}: {
  value: DateKey;
  text: string;
  min: DateKey;
  onChange: (date: DateKey) => void;
}) => {
  const picker = useAnimatedModal();
  const weekEarlier = addDays(value, -7);
  const weekday = formatDateLabel(value, { weekday: 'long' });
  return (
    <>
      <Stepper
        label={`End date, ${weekday}, ${text}`}
        value={<RefreshText text={text} />}
        detail={weekday}
        onOpen={picker.open}
        lower={{
          label: 'One week earlier',
          onClick: () => onChange(weekEarlier),
          disabled: weekEarlier < min,
        }}
        raise={{
          label: 'One week later',
          onClick: () => onChange(addDays(value, 7)),
        }}
      />
      <DatePickerModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        onClose={picker.requestClose}
        selectedDate={value}
        minDate={min}
        onSelect={(date) => {
          onChange(date);
          picker.requestClose();
        }}
      />
    </>
  );
};

export const WeightRow = ({
  label,
  value,
  before,
  onChange,
}: {
  label: string;
  value: number;
  before?: string | null;
  onChange: (kg: number) => void;
}) => {
  const { bodyWeight } = useUnits();
  const picker = useAnimatedModal();
  return (
    <>
      <FieldRow
        label={label}
        before={before}
        value={bodyWeight.format(value, { fixed: 1 })}
        onClick={picker.open}
      />
      <WeightPickerModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        value={value}
        onCancel={picker.requestClose}
        onSave={(kg) => {
          if (kg) {
            onChange(kg);
          }
          picker.requestClose();
        }}
      />
    </>
  );
};

export const DateRow = ({
  label,
  value,
  text,
  before,
  min,
  max,
  onChange,
}: {
  label: string;
  value: DateKey;
  text: string;
  before?: string | null;
  min?: DateKey | null;
  max?: DateKey | null;
  onChange: (date: DateKey) => void;
}) => {
  const picker = useAnimatedModal();
  return (
    <>
      <FieldRow
        label={label}
        before={before}
        value={text}
        onClick={picker.open}
      />
      <DatePickerModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        onClose={picker.requestClose}
        selectedDate={value}
        minDate={min}
        maxDate={max}
        onSelect={(date) => {
          onChange(date);
          picker.requestClose();
        }}
      />
    </>
  );
};

export const NumberRow = ({
  label,
  title = label,
  value,
  text,
  before,
  min,
  max,
  step = 1,
  unitLabel,
  formatOption,
  onChange,
}: {
  label: string;
  title?: string;
  value: number;
  text: string;
  before?: string | null;
  min: number;
  max: number;
  step?: number;
  unitLabel?: string;
  formatOption?: (value: number) => string;
  onChange: (value: number) => void;
}) => {
  const picker = useAnimatedModal();
  return (
    <>
      <FieldRow
        label={label}
        before={before}
        value={text}
        onClick={picker.open}
      />
      {(picker.isOpen || picker.isClosing) && (
        <NumericValuePickerModal
          isOpen={picker.isOpen}
          isClosing={picker.isClosing}
          title={title}
          value={value}
          min={min}
          max={max}
          step={step}
          unitLabel={unitLabel}
          formatOption={formatOption}
          onCancel={picker.requestClose}
          onSave={(next) => {
            onChange(next);
            picker.requestClose();
          }}
        />
      )}
    </>
  );
};

export const NameRow = ({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (name: string) => void;
}) => (
  <label className={ROW}>
    <span className="shrink-0 text-sm text-muted">Name</span>
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      maxLength={50}
      onChange={(event) => onChange(event.target.value)}
      className="min-w-0 flex-1 bg-transparent text-right text-sm font-semibold text-foreground placeholder:text-muted focus:outline-hidden"
    />
  </label>
);

export interface PlanFigure {
  label: string;
  /** A number ticks to its next value; a text fades. */
  value: string | number;
  format?: (value: number) => string;
  detail?: string | null;
}

const textOf = ({ value, format }: PlanFigure): string =>
  typeof value === 'number' ? (format?.(value) ?? String(value)) : value;

/** The two results a plan has: when it ends and what to eat. */
export const PlanFigures = ({
  figures,
}: {
  figures: readonly [PlanFigure, PlanFigure];
}) => (
  <SmoothHeight>
    {/* Read out once, not on every frame of a ticking number. */}
    <p aria-live="polite" className="sr-only">
      {figures
        .map((figure) =>
          [figure.label, textOf(figure), figure.detail]
            .filter(Boolean)
            .join(' ')
        )
        .join(', ')}
    </p>
    <div aria-hidden="true" className="grid grid-cols-2">
      {figures.map(({ label, value, format, detail }, index) => (
        <div
          key={index}
          className={`min-w-0 ${index > 0 ? 'border-l border-border/50 pl-4' : 'pr-4'}`}
        >
          <p className="text-xs text-muted">
            <RefreshText text={label} />
          </p>
          <p className="mt-0.5 truncate text-xl font-extrabold leading-tight tabular-nums text-foreground">
            {typeof value === 'number' ? (
              <AnimatedNumber value={value} format={format ?? String} />
            ) : (
              <RefreshText text={value} className="block truncate" />
            )}
          </p>
          {detail && (
            <p className="mt-1 text-xs text-muted">
              <RefreshText text={detail} />
            </p>
          )}
        </div>
      ))}
    </div>
  </SmoothHeight>
);

export interface PlanNotice {
  key: string;
  text: string;
  isError?: boolean;
}

/**
 * The notices above a plan's results, opening and closing as the plan changes.
 * Keep it mounted right before `children`: closed, it takes no room.
 */
export const PlanNotices = ({
  notices,
  children,
}: {
  notices: readonly PlanNotice[];
  children: ReactNode;
}) => {
  const reduceMotion = useReducedMotionPreference();
  const Item = reduceMotion ? 'div' : RevealItem;
  const items = notices.map(({ key, text, isError }) => (
    <Item key={key} className="pb-4">
      <Notice isError={isError}>{text}</Notice>
    </Item>
  ));
  return (
    <div>
      {reduceMotion ? (
        items
      ) : (
        <AnimatePresence initial={false}>{items}</AnimatePresence>
      )}
      {children}
    </div>
  );
};

export const Notice = ({
  children,
  isError = false,
}: {
  children: ReactNode;
  isError?: boolean;
}) => (
  <p
    role={isError ? 'alert' : undefined}
    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed text-foreground ${
      isError
        ? 'border-accent-red/40 bg-accent-red/10'
        : 'border-accent-yellow/40 bg-accent-yellow/10'
    }`}
  >
    {children}
  </p>
);

export interface ComparisonRow {
  label: string;
  actual: string;
  plan: string;
}

export const ComparisonTable = ({
  rows,
}: {
  rows: readonly ComparisonRow[];
}) => (
  <table className="w-full text-sm">
    <thead>
      <tr className="text-xs text-muted">
        <td />
        <th scope="col" className="pb-1.5 text-right font-medium">
          Actual
        </th>
        <th scope="col" className="w-24 pb-1.5 text-right font-medium">
          Plan
        </th>
      </tr>
    </thead>
    <tbody className="divide-y divide-border/50">
      {rows.map(({ label, actual, plan }) => (
        <tr key={label}>
          <th scope="row" className="py-2 text-left font-normal text-muted">
            {label}
          </th>
          <td className="py-2 text-right font-semibold tabular-nums text-foreground">
            {actual}
          </td>
          <td className="py-2 text-right tabular-nums text-muted">{plan}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
