import { IMPORT_KINDS } from '../../../../../constants/imports/importKinds.ts';
import { ImportCheckmark } from '../../../common/ImportCheckbox.tsx';
import type { ImportKind } from '../../../../../types/imports.ts';

/** The tick list of data kinds, one row each. */
export const ImportKindList = <Kind extends ImportKind>({
  kinds,
  selected,
  onToggle,
}: {
  kinds: readonly Kind[];
  selected: readonly Kind[];
  onToggle: (kind: Kind) => void;
}) => (
  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface-highlight/40">
    {kinds.map((kind) => {
      const { label, icon: Icon } = IMPORT_KINDS[kind];
      const isChecked = selected.includes(kind);
      return (
        <button
          key={kind}
          type="button"
          role="checkbox"
          aria-checked={isChecked}
          onClick={() => onToggle(kind)}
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
);
