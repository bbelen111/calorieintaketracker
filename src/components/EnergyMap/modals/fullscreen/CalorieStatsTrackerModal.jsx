import React from 'react';
import { ChartColumnBig, ChevronLeft } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';

export const CalorieStatsTrackerModal = ({ isOpen, isClosing, onClose }) => {
  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
      contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div className="flex items-center justify-between px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Back"
            className="text-muted md:hover:text-foreground transition-all pressable-inline focus-ring"
          >
            <ChevronLeft size={24} />
          </button>
          <h3 className="text-foreground font-bold text-xl">Calorie Stats</h3>
        </div>
      </div>

      <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-highlight border border-border/60 shadow-sm">
            <ChartColumnBig
              size={30}
              className="text-accent-blue"
              aria-hidden="true"
            />
          </div>
          <h4 className="mt-5 text-xl font-bold text-foreground">
            Coming soon
          </h4>
          <p className="mt-2 max-w-xs text-sm text-muted">
            Detailed calorie and macro stats will live here.
          </p>
        </div>
      </div>
    </ModalShell>
  );
};

export default CalorieStatsTrackerModal;
