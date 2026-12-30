import { Flag, Gauge, Info, X } from 'lucide-react';
import { GoalTargetIcon } from '../../../../constants/appearance/appIcons.ts';
import {
  BLOCKED_BELOW_BMR_SHARE,
  CHECK_IN_MIN_LOGGED_DAYS,
  CHECK_IN_MIN_WEIGH_INS,
  DAYS_PER_CHECK_IN,
  FIRST_CHECK_IN_DAYS,
  MAINTAIN_RANGE_SHARE,
  PHASE_PACES,
  REVIEW_GRACE_DAYS,
} from '../../../../constants/phases/phasePaces.ts';
import { keysOf } from '../../../../utils/data/typedObject.ts';
import { PHASE_DIRECTION_META } from '../../../../utils/phases/phasePresentation.ts';
import { PACE_WINDOW_DAYS } from '../../../../utils/phases/phaseTrend.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModalBaseProps } from '../../../../types/ui.ts';

const Term = ({ children }: { children: ReactNode }) => (
  <span className="text-foreground font-semibold">{children}</span>
);

const Section = ({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) => (
  <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2 text-sm">
    <div className="flex items-center gap-2 text-base text-foreground font-bold">
      <Icon size={18} aria-hidden="true" className="text-accent-blue" />
      <span>{title}</span>
    </div>
    {children}
  </div>
);

/** How a phase sets calories, ends, and is judged. */
export const PhaseInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => (
  <ModalShell
    isOpen={isOpen}
    isClosing={isClosing}
    onClose={onClose}
    contentClassName="p-6 max-w-lg w-full"
  >
    <div className="flex items-start justify-between gap-4 mb-4">
      <div className="flex items-center gap-3">
        <Info size={28} className="shrink-0 text-accent-blue" />
        <h3 className="text-foreground font-bold text-xl">Phases</h3>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="text-muted md:hover:text-foreground transition-colors focus-ring"
        aria-label="Close phase info"
      >
        <X size={20} />
      </button>
    </div>

    <div className="space-y-4 text-muted">
      <p>
        A <span className="font-bold text-foreground">phase</span> is a cut,
        bulk or maintain period that ends at a target weight or on a date. While
        it runs, it sets your goal. Without a phase, your goal has no end date.
      </p>

      <Section icon={GoalTargetIcon} title="Daily target">
        <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
          <p className="text-accent-blue">
            Target = TDEE + daily change of the phase
          </p>
        </div>
        <p>
          The daily change comes from the pace and stays the same. The target
          follows each day&apos;s TDEE. Intake above target on one day does not
          lower the target of later days.
        </p>
        <p>
          A phase sets calories only. Your macro split divides them as usual.
        </p>
      </Section>

      <Section icon={Gauge} title="Pace">
        <table className="w-full tabular-nums">
          <caption className="pb-2 text-left text-xs">
            Percent of body weight a week
          </caption>
          <thead>
            <tr className="text-xs">
              <td />
              {PHASE_PACES.cut.paces.map(({ key, label }) => (
                <th
                  key={key}
                  scope="col"
                  className="pb-1 text-right font-medium"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {keysOf(PHASE_PACES).map((direction) => (
              <tr key={direction}>
                <th scope="row" className="py-1.5 text-left font-normal">
                  {PHASE_DIRECTION_META[direction].label}
                </th>
                {PHASE_PACES[direction].paces.map(({ key, percent }) => (
                  <td
                    key={key}
                    className="py-1.5 text-right font-semibold text-foreground"
                  >
                    {percent}%
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          A custom pace can be up to {PHASE_PACES.cut.blockedAbovePercent}% for
          a cut and {PHASE_PACES.bulk.blockedAbovePercent}% for a bulk. A
          warning appears above the fast pace, or when the average target is
          below your BMR. Targets under {BLOCKED_BELOW_BMR_SHARE * 100}% of BMR
          cannot be saved.
        </p>
      </Section>

      <Section icon={Flag} title="Finish line">
        <p>
          <Term>Target weight:</Term> the weight is fixed and the finish date is
          estimated from your pace.
        </p>
        <p>
          <Term>End date:</Term> the date is fixed and the weight on that date
          is estimated.
        </p>
        <p>
          <Term>Maintain:</Term> ends on a date. Weight is in range within{' '}
          {MAINTAIN_RANGE_SHARE * 100}% of the starting weight.
        </p>
      </Section>

      <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
        <p className="font-bold text-accent-blue">During a phase</p>
        <p>
          <Term>Forecast:</Term> uses the planned pace at first, then your
          weight trend over the last {PACE_WINDOW_DAYS} days. Progress is not
          judged before day {FIRST_CHECK_IN_DAYS + 1}, because water weight
          hides the pace.
        </p>
        <p>
          <Term>Check-in:</Term> every {DAYS_PER_CHECK_IN} days from day{' '}
          {FIRST_CHECK_IN_DAYS + 1}, if the week has {CHECK_IN_MIN_LOGGED_DAYS}{' '}
          logged days and {CHECK_IN_MIN_WEIGH_INS} weigh-ins. It can offer a new
          target or finish date. Nothing changes unless you accept.
        </p>
        <p>
          <Term>Break:</Term> days at your TDEE, for a diet break, holiday or
          illness. A target weight phase ends later by the length of the break.
          An end date stays the same.
        </p>
      </div>

      <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
        <p className="font-bold text-accent-blue">After a phase</p>
        <p>
          <Term>Review:</Term> compares the results with the plan and sets what
          comes next. Until it is done, the plan runs {REVIEW_GRACE_DAYS} more
          days, then the target moves to your TDEE.
        </p>
        <p>
          <Term>Queue:</Term> one phase runs at a time. A phase created during
          another starts after that one is reviewed.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
        <Term>Note:</Term> A plan can be edited at any time. Past days keep the
        targets they had.
      </div>
    </div>

    <div className="mt-6">
      <button
        onClick={onClose}
        type="button"
        className="w-full bg-primary text-primary-foreground px-6 py-3 rounded-xl transition-all press-feedback focus-ring font-medium md:hover:brightness-110"
      >
        Got it
      </button>
    </div>
  </ModalShell>
);
