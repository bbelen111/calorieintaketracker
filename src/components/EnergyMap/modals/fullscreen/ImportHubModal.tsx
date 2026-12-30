import { CheckCircle2, Loader2, Undo2 } from 'lucide-react';
import { useImportHub } from '../../../../hooks/useImportHub.ts';
import { getHealthSourceName } from '../../../../constants/health/healthSources.ts';
import { IMPORT_KINDS } from '../../../../constants/imports/importKinds.ts';
import { describeImportCounts } from '../../../../utils/imports/describeImport.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  EMPTY_STATE_ACTION_CLASS,
  ModalEmptyState,
} from '../../common/ModalEmptyState.tsx';
import { FullscreenBackButton } from '../../common/FullscreenHeaderButtons.tsx';
import { ImportHomePanel } from './panels/ImportHomePanel.tsx';
import { ImportMatchPanel } from './panels/ImportMatchPanel.tsx';
import { ImportOptionsPanel } from './panels/ImportOptionsPanel.tsx';
import { ImportReviewPanel } from './panels/ImportReviewPanel.tsx';
import type { ReactNode } from 'react';
import type {
  ImportHub,
  RestoreBackup,
} from '../../../../hooks/useImportHub.ts';
import type { HealthImportKind } from '../../../../services/healthHistory.ts';
import type {
  ModalBaseProps,
  RequestConfirmAction,
} from '../../../../types/ui.ts';

export interface ImportHubModalProps extends ModalBaseProps {
  /** Opens on the options with only this kind ticked (the tracker shortcut). */
  initialKind?: HealthImportKind | null;
  onRequestConfirm: RequestConfirmAction;
  /** An Energy Map backup was picked: ask, then replace everything. */
  onRestoreBackup: RestoreBackup;
  onManageAccess?: () => void;
}

const TITLES: Record<ImportHub['step'], string> = {
  home: 'Import data',
  options: 'What to import',
  reading: 'What to import',
  opening: 'Import data',
  match: 'Match columns',
  review: 'Review import',
  saving: 'Review import',
  done: 'Import data',
};

const FOOTER_BUTTON_CLASS =
  'flex flex-1 items-center justify-center gap-2 rounded-xl px-6 py-3 font-semibold press-feedback focus-ring disabled:cursor-not-allowed disabled:opacity-60';
const PRIMARY_BUTTON_CLASS = `${FOOTER_BUTTON_CLASS} bg-primary text-primary-foreground`;
const SECONDARY_BUTTON_CLASS = `${FOOTER_BUTTON_CLASS} bg-surface-highlight text-foreground`;

const describeDone = ({ done }: ImportHub) => {
  if (done?.undone) {
    return {
      title: 'Import undone',
      description: 'Your data is back to how it was before.',
    };
  }
  return {
    title: 'Import complete',
    description: done
      ? `Added ${describeImportCounts(done.batch.counts)} from ${done.batch.sourceLabel}.${
          done.canUndo ? '' : " This one can't be undone."
        }`
      : undefined,
  };
};

const describeProgress = ({ progress }: ImportHub): string => {
  if (!progress) {
    return 'Looking for data…';
  }
  const { kind, done = 0, total } = progress;
  return total
    ? `Reading workout ${done + 1} of ${total}…`
    : `Reading ${IMPORT_KINDS[kind].label.toLowerCase()}…`;
};

const ImportFooter = ({ hub }: { hub: ImportHub }): ReactNode => {
  switch (hub.step) {
    case 'home':
      return null;
    case 'options':
      return hub.healthProblem ? null : (
        <button
          type="button"
          onClick={hub.read}
          disabled={hub.kinds.length === 0 || !hub.isHealthReady}
          className={PRIMARY_BUTTON_CLASS}
        >
          Find data
        </button>
      );
    case 'match':
      return (
        <button
          type="button"
          onClick={hub.reviewFile}
          disabled={hub.missing.length > 0}
          className={PRIMARY_BUTTON_CLASS}
        >
          Review import
        </button>
      );
    case 'opening':
    case 'reading':
      return (
        <button
          type="button"
          onClick={hub.back}
          className={SECONDARY_BUTTON_CLASS}
        >
          Cancel
        </button>
      );
    case 'review':
    case 'saving':
      return hub.plan?.items.length ? (
        <button
          type="button"
          onClick={hub.save}
          disabled={hub.step === 'saving' || hub.selectedCount === 0}
          className={PRIMARY_BUTTON_CLASS}
        >
          {hub.step === 'saving' ? (
            <>
              <Loader2 size={18} aria-hidden="true" className="animate-spin" />
              Saving…
            </>
          ) : hub.selectedCount === 0 ? (
            hub.selectedIds.size > 0 ? (
              'Choose a type first'
            ) : (
              'Nothing selected'
            )
          ) : (
            `Import ${hub.selectedCount.toLocaleString()} ${hub.selectedCount === 1 ? 'item' : 'items'}`
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={hub.back}
          className={SECONDARY_BUTTON_CLASS}
        >
          {hub.isHealthPlan || hub.file
            ? 'Change what to import'
            : 'Choose another file'}
        </button>
      );
    case 'done': {
      const { done } = hub;
      return (
        <>
          {done?.canUndo && !done.undone && (
            <button
              type="button"
              onClick={() => hub.undo(done.batch.id)}
              disabled={hub.undoingId !== null}
              className={SECONDARY_BUTTON_CLASS}
            >
              <Undo2 size={18} aria-hidden="true" />
              {hub.undoingId ? 'Undoing…' : 'Undo'}
            </button>
          )}
          <button
            type="button"
            onClick={hub.back}
            disabled={hub.undoingId !== null}
            className={PRIMARY_BUTTON_CLASS}
          >
            Done
          </button>
        </>
      );
    }
  }
};

/**
 * Brings in data from the health store or a file: pick a source, say what to
 * take, review every change, save. See docs/agents/imports.md.
 *
 * Mounted only while open, so each opening starts over. Back (and Escape, and
 * the hardware button) goes one step back before it closes.
 */
export const ImportHubModal = ({
  isOpen,
  isClosing,
  onClose,
  initialKind,
  onRequestConfirm,
  onRestoreBackup,
  onManageAccess,
}: ImportHubModalProps) => {
  const hub = useImportHub({ initialKind, onRestoreBackup, onClose });
  const { step, plan, outcome } = hub;
  const footer = ImportFooter({ hub });

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={hub.back}
      fullHeight
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch! z-1000"
      contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] z-1001 modal-content-fullscreen"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-background px-4 py-3 fullscreen-header">
        <FullscreenBackButton onClick={hub.back} />
        <h3 className="truncate text-xl font-bold leading-tight text-foreground">
          {TITLES[step]}
        </h3>
      </div>

      {/* Keyed by step: every step starts at its top. */}
      <div
        key={step === 'saving' ? 'review' : step}
        className="flex-1 overflow-y-auto border-t border-border bg-surface fullscreen-body"
      >
        <div className="header-stat-in mx-auto w-full max-w-2xl px-4 py-5">
          {hub.error && (
            <p role="alert" className="mb-4 text-sm text-accent-red">
              {hub.error}
            </p>
          )}
          {hub.message && (
            <p role="status" className="mb-4 text-sm text-accent-green">
              {hub.message}
            </p>
          )}
          {step === 'home' && (
            <ImportHomePanel hub={hub} onRequestConfirm={onRequestConfirm} />
          )}
          {step === 'options' && <ImportOptionsPanel hub={hub} />}
          {step === 'opening' && (
            <ModalEmptyState
              icon={Loader2}
              iconClassName="animate-spin text-muted"
              title={hub.progress ? describeProgress(hub) : 'Opening the file…'}
            />
          )}
          {step === 'match' && hub.file && (
            <ImportMatchPanel hub={hub} file={hub.file} />
          )}
          {step === 'reading' && (
            <ModalEmptyState
              icon={Loader2}
              iconClassName="animate-spin text-muted"
              title={describeProgress(hub)}
              description={`Allow access if ${getHealthSourceName()} asks for it.`}
            />
          )}
          {(step === 'review' || step === 'saving') && plan && outcome && (
            <ImportReviewPanel
              hub={hub}
              plan={plan}
              outcome={outcome}
              onManageAccess={onManageAccess}
            />
          )}
          {step === 'done' && (
            <ModalEmptyState
              icon={hub.done?.undone ? Undo2 : CheckCircle2}
              iconClassName={
                hub.done?.undone ? 'text-muted' : 'text-accent-green'
              }
              {...describeDone(hub)}
            >
              {hub.file && hub.file.tables.length > 1 && !hub.done?.undone && (
                <button
                  type="button"
                  onClick={hub.openMatch}
                  className={EMPTY_STATE_ACTION_CLASS}
                >
                  Import another list from this file
                </button>
              )}
            </ModalEmptyState>
          )}
        </div>
      </div>

      {footer && (
        <div className="shrink-0 border-t border-border bg-background px-4 py-3">
          <div className="mx-auto flex w-full max-w-2xl gap-3">{footer}</div>
        </div>
      )}
    </ModalShell>
  );
};
