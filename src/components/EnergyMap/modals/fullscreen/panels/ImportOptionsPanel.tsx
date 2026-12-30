import { Unplug } from 'lucide-react';
import {
  IMPORT_KINDS,
  IMPORT_RANGES,
} from '../../../../../constants/imports/importKinds.ts';
import { getHealthSourceName } from '../../../../../constants/health/healthSources.ts';
import { ImportCheckmark } from '../../../common/ImportCheckbox.tsx';
import { ModalEmptyState } from '../../../common/ModalEmptyState.tsx';
import { SegmentedToggle } from '../../../common/SegmentedToggle.tsx';
import type { ImportHub } from '../../../../../hooks/useImportHub.ts';

/** Step 2: which kinds of data to read, and how far back. */
export const ImportOptionsPanel = ({ hub }: { hub: ImportHub }) => {
  const healthName = getHealthSourceName();
  if (hub.healthProblem) {
    return (
      <ModalEmptyState
        icon={Unplug}
        iconClassName="text-muted"
        title={
          hub.isHealthInstallable
            ? `${healthName} isn't installed`
            : "Can't import here"
        }
        description={
          hub.isHealthInstallable
            ? 'Install it from Google Play, then come back.'
            : `${healthName} isn't available on this device.`
        }
      />
    );
  }

  return (
    <div className="space-y-7">
      <section>
        <h4 className="mb-2 text-sm font-semibold text-foreground">
          What to import
        </h4>
        <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface-highlight/40">
          {hub.availableKinds.map((kind) => {
            const { label, icon: Icon } = IMPORT_KINDS[kind];
            const isChecked = hub.kinds.includes(kind);
            return (
              <button
                key={kind}
                type="button"
                role="checkbox"
                aria-checked={isChecked}
                onClick={() => hub.toggleKind(kind)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-ring active:bg-surface-highlight"
              >
                <Icon
                  size={20}
                  aria-hidden="true"
                  className="shrink-0 text-accent-blue"
                />
                <span className="flex-1 text-sm font-medium text-foreground">
                  {label}
                </span>
                <ImportCheckmark checked={isChecked} />
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h4 className="mb-2 text-sm font-semibold text-foreground">
          How far back
        </h4>
        <SegmentedToggle
          options={IMPORT_RANGES}
          value={hub.range}
          onChange={hub.setRange}
          ariaLabel="How far back to import"
        />
        <p className="mt-2 text-xs text-muted">
          {healthName} asks for your permission first. Energy Map only reads the
          data and never changes it.
        </p>
      </section>
    </div>
  );
};
