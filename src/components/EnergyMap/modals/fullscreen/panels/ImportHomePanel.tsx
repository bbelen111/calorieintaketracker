import { useRef } from 'react';
import {
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Undo2,
  Watch,
} from 'lucide-react';
import { getHealthSourceName } from '../../../../../constants/health/healthSources.ts';
import { IMPORT_KINDS } from '../../../../../constants/imports/importKinds.ts';
import { describeImportCounts } from '../../../../../utils/imports/describeImport.ts';
import type { LucideIcon } from 'lucide-react';
import type { ImportHub } from '../../../../../hooks/useImportHub.ts';
import type { ImportBatch } from '../../../../../types/imports.ts';
import type { RequestConfirmAction } from '../../../../../types/ui.ts';

const formatImportDate = (createdAt: number): string =>
  new Date(createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

const SourceButton = ({
  icon: Icon,
  title,
  text,
  isDisabled = false,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  isDisabled?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={isDisabled}
    className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 p-4 text-left pressable-card focus-ring disabled:cursor-not-allowed disabled:opacity-60"
  >
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20">
      <Icon size={20} aria-hidden="true" className="text-accent-blue" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block font-semibold text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-muted">{text}</span>
    </span>
    {!isDisabled && (
      <ChevronRight
        size={18}
        aria-hidden="true"
        className="shrink-0 text-muted"
      />
    )}
  </button>
);

/** Step 1: where the data comes from, and the imports made so far. */
export const ImportHomePanel = ({
  hub,
  onRequestConfirm,
}: {
  hub: ImportHub;
  onRequestConfirm: RequestConfirmAction;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const healthName = getHealthSourceName();
  const healthText = hub.isCheckingHealth
    ? 'Checking…'
    : hub.isHealthReady
      ? hub.initialKind
        ? `Past ${IMPORT_KINDS[hub.initialKind].label.toLowerCase()}`
        : 'Past weight, food, workouts, steps and heart rate'
      : hub.isHealthInstallable
        ? "It isn't installed. Get it from Google Play, then come back."
        : "It isn't available on this device.";

  const confirmUndo = (batch: ImportBatch) =>
    onRequestConfirm({
      title: 'Undo this import?',
      description: `This removes ${describeImportCounts(batch.counts)} from ${batch.sourceLabel} and puts back what they replaced. Anything you changed since then stays.`,
      label: 'Undo import',
      tone: 'danger',
      onConfirm: () => hub.undo(batch.id),
    });

  return (
    <div className="space-y-7">
      <section>
        <h4 className="mb-2 text-sm font-semibold text-foreground">
          Import from
        </h4>
        <div className="space-y-3">
          <SourceButton
            icon={Watch}
            title={healthName}
            text={healthText}
            isDisabled={!hub.isHealthReady}
            onClick={hub.openOptions}
          />
          <SourceButton
            icon={FileSpreadsheet}
            title="A file"
            text="CSV, spreadsheet, FIT, GPX, TCX or a zip of them"
            onClick={() => inputRef.current?.click()}
          />
        </div>
        {/* No `accept`: Android greys out CSV files whose type it doesn't know. */}
        <input
          ref={inputRef}
          type="file"
          onChange={(event) => {
            const input = event.currentTarget;
            const picked = input.files?.[0];
            // Reset, so choosing the same file again still fires `change`.
            input.value = '';
            if (picked) {
              hub.openFile(picked);
            }
          }}
          className="hidden"
          data-testid="import-hub-file"
          tabIndex={-1}
          aria-hidden="true"
        />
        <p className="mt-2 text-xs text-muted">
          You review everything before it is saved. Your own entries stay unless
          you switch them.
        </p>
      </section>

      {hub.batches.length > 0 && (
        <section>
          <h4 className="mb-2 text-sm font-semibold text-foreground">
            Recent imports
          </h4>
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface-highlight/40">
            {hub.batches.map((batch) => (
              <li
                key={batch.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {describeImportCounts(batch.counts)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {batch.sourceLabel} · {formatImportDate(batch.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => confirmUndo(batch)}
                  disabled={hub.undoingId !== null}
                  aria-label={`Undo import of ${describeImportCounts(batch.counts)}`}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-2 text-sm font-semibold text-foreground pressable-inline focus-ring disabled:cursor-not-allowed disabled:opacity-60 md:hover:border-muted/50"
                >
                  {hub.undoingId === batch.id ? (
                    <Loader2
                      size={15}
                      aria-hidden="true"
                      className="animate-spin"
                    />
                  ) : (
                    <Undo2 size={15} aria-hidden="true" />
                  )}
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
