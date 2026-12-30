import { Info, X } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export const CalorieMapInfoModal = ({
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
        <h3 className="text-foreground font-bold text-xl">Calorie Map</h3>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="text-muted md:hover:text-foreground transition-colors focus-ring"
        aria-label="Close calorie map info"
      >
        <X size={20} />
      </button>
    </div>

    <div className="space-y-4 text-muted">
      <p>
        <span className="font-bold text-foreground">Calorie Map</span> lets you
        choose which step basis sets today&apos;s daily calorie target, compare
        step levels side by side, and preview custom step counts.
      </p>

      <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
        <p className="font-bold text-accent-blue">Target options</p>
        <p>
          <span className="text-foreground font-semibold">Live Steps:</span>{' '}
          follows today&apos;s actual synced steps in real time (default when
          Health sync is connected).
        </p>
        <p>
          <span className="text-foreground font-semibold">
            Daily Step Goal, Average Steps &amp; Step Ranges:
          </span>{' '}
          planned targets that set a steady eating floor for today instead of
          waiting for steps to build up.
        </p>
      </div>

      <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
        <p className="font-bold text-accent-blue">
          How switching affects the app
        </p>
        <p>
          <span className="text-foreground font-semibold">
            Calorie &amp; macro targets:
          </span>{' '}
          updates today&apos;s target on Home and Tracker and scales unlocked
          macro targets.
        </p>
        <p>
          <span className="text-foreground font-semibold">
            Real TDEE &amp; Daily Ledger:
          </span>{' '}
          when Health sync is connected, actual burn and your Daily Ledger stay
          anchored to real synced steps. If live steps pass a planned target,
          today&apos;s eating target auto-bumps so you aren&apos;t under-fed.
        </p>
        <p>
          <span className="text-foreground font-semibold">
            Offline fallback (Est.):
          </span>{' '}
          when Health sync is disconnected with no tracked steps today, your
          chosen target also estimates today&apos;s TDEE and Daily Ledger,
          marked <span className="text-foreground font-semibold">Est.</span>.
        </p>
        <p>
          <span className="text-foreground font-semibold">Untouched:</span> past
          days, your active Goal or Phase, and your recorded step history never
          change.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
        <span className="text-foreground font-semibold">Tips:</span> Hold any
        Step Range card to pin it to the top. Use{' '}
        <span className="text-foreground font-semibold">Step Estimator</span> at
        the bottom to check any step count without changing your active target.
        You can re-enable or turn off switch confirmations anytime in Settings →
        Home &amp; Tips.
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
