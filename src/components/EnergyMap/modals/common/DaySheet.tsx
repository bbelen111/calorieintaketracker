import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { NeatIcon } from '../../../../constants/appearance/appIcons.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import { CalendarPill, InProgressPill } from './CalendarPanelParts.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import type { ReactNode, TouchEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { DateKey } from '../../../../types/primitives.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';

interface DaySheetProps extends ModalBaseProps {
  /** What the sheet shows, under the date: `Daily ledger`, `Activity log`. */
  name: string;
  icon: LucideIcon;
  dateKey: DateKey | null;
  isToday: boolean;
  prevDate: DateKey | null;
  nextDate: DateKey | null;
  /** What the arrows step by, for their labels. */
  stepNoun: string;
  onSelectDate?: (dateKey: DateKey) => void;
  /** Shown instead of the day when it has nothing to show. */
  emptyState?: ReactNode;
  children: ReactNode;
}

interface BurnPart {
  key: string;
  label: string;
  value: number;
  colorClass: string;
}

interface DaySheetHeroProps {
  label: string;
  /** kcal */
  burn: number;
  sideLabel: string;
  sideFigure: string;
  sideClass?: string;
  detail: ReactNode;
  sideDetail?: ReactNode;
  parts: BurnPart[];
  footer?: ReactNode;
  onClick?: () => void;
}

interface DaySheetLinkProps {
  icon: LucideIcon;
  title: string;
  detail: string;
  figure?: string;
  figureClass?: string;
  onClick: () => void;
}

// A horizontal gesture only counts when it clears the distance AND dominates
// the vertical axis, so scrolling a long day never switches days.
const SWIPE_MIN_DISTANCE_PX = 50;
const SWIPE_AXIS_DOMINANCE = 1.2;

export const DAY_SHEET_CARD_CLASS =
  'bg-surface-highlight/40 rounded-xl border border-border/60';

const StepButton = ({
  direction,
  label,
  target,
  onGo,
}: {
  direction: 1 | -1;
  label: string;
  target: DateKey | null;
  onGo: (target: DateKey | null, direction: number) => void;
}) => {
  const Icon = direction > 0 ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      onClick={() => onGo(target, direction)}
      disabled={!target}
      aria-label={label}
      className={`p-2 rounded-lg focus-ring pressable-inline ${
        target
          ? 'bg-surface-highlight text-foreground md:hover:bg-surface'
          : 'opacity-40 cursor-default text-muted'
      }`}
    >
      <Icon size={20} />
    </button>
  );
};

/**
 * One day in full, for the Ledger and Activity calendars: the date with arrows
 * and swipe to step between days, a scrolling body, and Close.
 */
export const DaySheet = ({
  isOpen,
  isClosing,
  onClose,
  name,
  icon: Icon,
  dateKey,
  isToday,
  prevDate,
  nextDate,
  stepNoun,
  onSelectDate,
  emptyState,
  children,
}: DaySheetProps) => {
  // +1: the day enters from the right, -1: from the left.
  const [enterDirection, setEnterDirection] = useState(0);
  const swipeRef = useRef<{
    x0: number;
    y0: number;
    x: number;
    y: number;
  } | null>(null);

  const goToDay = (target: DateKey | null, direction: number) => {
    if (!target) return;
    setEnterDirection(direction);
    onSelectDate?.(target);
  };

  const handleTouchStart = (event: TouchEvent) => {
    const touch = event.touches?.[0];
    swipeRef.current = touch
      ? {
          x0: touch.clientX,
          y0: touch.clientY,
          x: touch.clientX,
          y: touch.clientY,
        }
      : null;
  };

  const handleTouchMove = (event: TouchEvent) => {
    const touch = event.touches?.[0];
    if (!touch || !swipeRef.current) return;
    swipeRef.current.x = touch.clientX;
    swipeRef.current.y = touch.clientY;
  };

  const handleTouchEnd = () => {
    const swipe = swipeRef.current;
    swipeRef.current = null;
    if (!swipe) return;
    const dx = swipe.x - swipe.x0;
    const dy = swipe.y - swipe.y0;
    if (
      Math.abs(dx) < SWIPE_MIN_DISTANCE_PX ||
      Math.abs(dx) < Math.abs(dy) * SWIPE_AXIS_DOMINANCE
    ) {
      return;
    }
    if (dx < 0) {
      goToDay(nextDate, 1);
    } else {
      goToDay(prevDate, -1);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="w-full max-w-lg h-[80dvh] min-h-[calc(480px*var(--density))] flex flex-col overflow-hidden"
    >
      <div className="shrink-0 flex items-center gap-2 px-5 pt-5 pb-3 border-b border-border/50">
        <StepButton
          direction={-1}
          label={`Previous ${stepNoun}`}
          target={prevDate}
          onGo={goToDay}
        />
        <div className="flex-1 min-w-0 text-center">
          <h3 className="text-foreground font-black text-lg leading-tight truncate">
            {formatDateLabel(dateKey, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }) || name}
          </h3>
          <p className="text-muted text-xs mt-0.5 flex items-center justify-center gap-1.5">
            <Icon size={12} aria-hidden="true" />
            {name}
            {isToday && <InProgressPill />}
          </p>
        </div>
        <StepButton
          direction={1}
          label={`Next ${stepNoun}`}
          target={nextDate}
          onGo={goToDay}
        />
      </div>

      <div
        className="flex-1 overflow-y-auto px-5 py-4 touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {emptyState ?? (
          <div
            key={dateKey}
            className={`space-y-4 ${
              enterDirection > 0
                ? 'day-ledger-in-right'
                : enterDirection < 0
                  ? 'day-ledger-in-left'
                  : 'day-ledger-in'
            }`}
          >
            {children}
          </div>
        )}
      </div>

      <div className="shrink-0 px-5 pt-3 pb-5 border-t border-border/50">
        <button
          type="button"
          onClick={onClose}
          className="w-full px-4 py-3 bg-surface-highlight text-foreground rounded-xl font-semibold transition-colors focus-ring press-feedback md:hover:bg-surface"
        >
          Close
        </button>
      </div>
    </ModalShell>
  );
};

export const DaySheetPills = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center gap-1.5 flex-wrap">{children}</div>
);

export const NeatOverridePill = ({
  override,
}: {
  override: { label?: string | null; multiplier: number };
}) => (
  <CalendarPill tone="green">
    <NeatIcon size={11} aria-hidden="true" />
    {override.label ? `${override.label} · ` : ''}
    {Math.round(override.multiplier * 100)}% NEAT
  </CalendarPill>
);

/**
 * The day's burn and what it is made of. Labels and figures share a grid row
 * each, so both figures sit on one baseline whatever their size. A negative
 * part has no slice in the bar but keeps its place in the list under it.
 */
export const DaySheetHero = ({
  label,
  burn,
  sideLabel,
  sideFigure,
  sideClass = 'text-foreground',
  detail,
  sideDetail,
  parts,
  footer,
  onClick,
}: DaySheetHeroProps) => {
  const units = useUnits();
  const slices = parts.filter((part) => part.value > 0);
  const total = slices.reduce((sum, part) => sum + part.value, 0);
  const className =
    'w-full text-left bg-surface-highlight/60 rounded-xl p-4 border border-border/60 tabular-nums';

  const content = (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
        <p className="text-muted text-xs font-medium">{label}</p>
        <p className="text-right text-muted text-xs font-medium">{sideLabel}</p>
        <p className="text-foreground text-3xl font-black leading-tight mt-0.5">
          {units.energy.value(burn)}
          <span className="text-muted text-sm font-medium ml-1">
            {units.energy.unit}
          </span>
        </p>
        <p
          className={`text-right text-lg font-black leading-none mt-0.5 ${sideClass}`}
        >
          {sideFigure}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted">
        <p>{detail}</p>
        {sideDetail && <p>{sideDetail}</p>}
      </div>
      {total > 0 && (
        <>
          <div
            data-part="burn-bar"
            className="flex h-2.5 rounded-full overflow-hidden bg-surface mt-3"
          >
            {slices.map((part) => (
              <div
                key={part.key}
                className={part.colorClass}
                style={{ width: `${Math.max(2, (part.value / total) * 100)}%` }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-muted">
            {parts
              .filter((part) => part.value !== 0)
              .map((part) => (
                <span key={part.key} className="inline-flex items-center gap-1">
                  <span
                    className={`w-2 h-2 rounded-full ${part.colorClass}`}
                    aria-hidden="true"
                  />
                  {part.label}{' '}
                  <span className="text-foreground font-semibold">
                    {units.energy.value(part.value)}
                  </span>
                </span>
              ))}
          </div>
        </>
      )}
      {footer}
    </>
  );

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      data-part="day-hero"
      className={`${className} pressable-card focus-ring md:hover:border-accent-blue/40 transition-colors`}
    >
      {content}
    </button>
  ) : (
    <div data-part="day-hero" className={className}>
      {content}
    </div>
  );
};

/** The same day in the other calendar's sheet. */
export const DaySheetLink = ({
  icon: Icon,
  title,
  detail,
  figure,
  figureClass = 'text-foreground',
  onClick,
}: DaySheetLinkProps) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full p-3.5 flex items-center gap-3 text-left tabular-nums pressable-card focus-ring md:hover:border-accent-blue/50 transition-colors ${DAY_SHEET_CARD_CLASS}`}
  >
    <Icon size={18} aria-hidden="true" className="text-accent-blue shrink-0" />
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-bold text-foreground">{title}</span>
      <span className="block text-xs text-muted mt-0.5">{detail}</span>
    </span>
    {figure && (
      <span className={`text-sm font-bold shrink-0 ${figureClass}`}>
        {figure}
      </span>
    )}
    <ChevronRight
      size={16}
      aria-hidden="true"
      className="text-accent-blue shrink-0"
    />
  </button>
);

/** A section's title, with its totals and an optional action beside it. */
export const DaySheetHeading = ({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) => (
  <div className="flex items-center justify-between gap-2 mb-2">
    <h4 className="min-w-0 text-muted text-[11px] font-semibold tabular-nums">
      {children}
    </h4>
    {action}
  </div>
);
