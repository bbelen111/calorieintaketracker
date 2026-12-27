import React from 'react';
import { DAY_LEDGER_BALANCE_META } from '../../../utils/calculations/dayLedgerPresentation';
import type { LedgerDay } from '../../../utils/calculations/dayLedgerPresentation.ts';

interface DayBalanceStripProps {
  days: LedgerDay[];
  ariaLabel: string;
  testId?: string;
  heightClass?: string;
  getDayTitle?: (dateKey: string) => string;
  variant?: 'bars' | 'flat';
  colorMode?: 'balance' | 'adherence';
}

// A day's bar spans 30–100 % of the strip height; 1,000 kcal either side of
// maintenance fills it. The floor keeps a near-maintenance day visible.
const STRIP_FULL_BAR_KCAL = 1000;
const STRIP_MIN_BAR_PERCENT = 30;

const getStripBarHeightPercent = (balance: number) => {
  const ratio = Math.min(1, Math.abs(balance) / STRIP_FULL_BAR_KCAL);
  return Math.round(
    STRIP_MIN_BAR_PERCENT + ratio * (100 - STRIP_MIN_BAR_PERCENT)
  );
};

/**
 * One bar per finished day from `buildDayLedgerCardSummary(...).days`:
 * sized by distance from maintenance (or equal-height blocks with
 * `variant="flat"`). An unlogged day is a thin grey stub (or grey block in
 * `flat` mode) - a gap, never a zero bar.
 *
 * `colorMode`:
 * - `'balance'` (default): coloured by balance direction (the ledger
 *   calendar's red/green/slate colours) at full opacity.
 * - `'adherence'`: coloured by target adherence (green on target, orange off
 *   target, slate when logged with no recorded target) at full opacity.
 */
export const DayBalanceStrip = ({
  days,
  ariaLabel,
  testId,
  heightClass = 'h-9',
  getDayTitle,
  variant = 'bars',
  colorMode = 'balance',
}: DayBalanceStripProps) => (
  <div
    role="img"
    aria-label={ariaLabel}
    data-testid={testId}
    className={`flex ${heightClass} items-end ${
      variant === 'flat' ? 'gap-1.5' : 'gap-1'
    }`}
  >
    {days.map((day) => {
      const meta = day.kind ? DAY_LEDGER_BALANCE_META[day.kind] : null;
      let colorClass = null;
      let adherenceAttr;
      let balanceKindAttr;
      if (meta) {
        if (colorMode === 'adherence') {
          if (day.deviation === null) {
            colorClass = 'bg-accent-slate';
            adherenceAttr = 'unjudged';
          } else if (day.onTarget) {
            colorClass = 'bg-accent-green';
            adherenceAttr = 'on-target';
          } else {
            colorClass = 'bg-accent-orange';
            adherenceAttr = 'off-target';
          }
        } else {
          colorClass = meta.dotClass;
          balanceKindAttr = day.kind;
        }
      }
      return (
        <div
          key={day.date}
          title={getDayTitle?.(day.date)}
          className="flex h-full flex-1 items-end"
        >
          {meta ? (
            <div
              data-on-target={day.onTarget ? 'true' : 'false'}
              data-adherence={adherenceAttr}
              data-balance-kind={balanceKindAttr}
              className={`w-full rounded-sm ${colorClass}`}
              style={{
                height:
                  variant === 'flat'
                    ? '100%'
                    : `${getStripBarHeightPercent(day.balance!)}%`,
              }}
            />
          ) : (
            <div
              data-logged="false"
              className={`w-full ${
                variant === 'flat'
                  ? 'h-full rounded-sm bg-border/60'
                  : 'h-1.5 rounded-full bg-border/60'
              }`}
            />
          )}
        </div>
      );
    })}
  </div>
);
