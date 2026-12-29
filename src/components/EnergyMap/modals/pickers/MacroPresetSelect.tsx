import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, ChevronDown, Lock, SlidersHorizontal } from 'lucide-react';
import { GoalTargetIcon } from '../../../../constants/appearance/appIcons.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { isEventInside } from '../../../../utils/visuals/domEvents.ts';
import type { MacroPreset } from '../../../../utils/calculations/macroRecommendations.ts';

interface MacroPresetSelectProps {
  value: string | null;
  presets: MacroPreset[];
  onSelect?: (presetId: string) => void;
}

const PILL_BASE =
  'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wide';

/**
 * Centered preset selector pill for `MacroPickerModal`, matching the anchored
 * glass popover and Escape-capture behavior of `PortionUnitSelect`.
 */
export const MacroPresetSelect = ({
  value,
  presets,
  onSelect,
}: MacroPresetSelectProps) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const reducedMotion = useReducedMotionPreference();

  const selected = useMemo(
    () => presets.find((preset) => preset.id === value) ?? null,
    [presets, value]
  );

  const flexiblePresets = useMemo(
    () => presets.filter((preset) => preset.group === 'flexible'),
    [presets]
  );
  const anchoredPresets = useMemo(
    () => presets.filter((preset) => preset.group === 'anchored'),
    [presets]
  );

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      if (!isEventInside(event, containerRef.current)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const handleSelect = (id: string) => {
    close();
    triggerRef.current?.focus();
    onSelect?.(id);
  };

  const panelMotion = reducedMotion
    ? open
      ? 'opacity-100'
      : 'opacity-0'
    : open
      ? 'opacity-100 scale-100 translate-y-0'
      : 'opacity-0 scale-95 -translate-y-1';

  const isAnchoredSelected = selected?.group === 'anchored';
  const isGoalSelected = selected?.id === 'match_goal';

  const renderOption = (preset: MacroPreset) => {
    const isSelected = preset.id === value;
    const isAnchored = preset.group === 'anchored';
    return (
      <button
        key={preset.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        tabIndex={open ? 0 : -1}
        onClick={() => handleSelect(preset.id)}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors pressable-inline focus-ring ${
          isSelected
            ? 'bg-accent-blue/15 text-accent-blue'
            : 'text-foreground md:hover:bg-surface-highlight/70'
        }`}
      >
        {isAnchored ? (
          <Lock
            size={12}
            aria-hidden="true"
            className={`shrink-0 ${isSelected ? 'text-accent-blue' : 'text-muted'}`}
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {preset.label}
        </span>
        {preset.detail ? (
          <span
            className={`shrink-0 text-xs tabular-nums ${
              isSelected ? 'text-accent-blue/80' : 'text-muted'
            }`}
          >
            {preset.detail}
          </span>
        ) : null}
        <Check
          size={15}
          aria-hidden="true"
          className={`shrink-0 ${isSelected ? 'opacity-100' : 'opacity-0'}`}
        />
      </button>
    );
  };

  return (
    <div ref={containerRef} className="relative flex justify-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Macro split preset: ${selected ? selected.label : 'Custom'}`}
        className={`${PILL_BASE} text-accent-blue transition-all duration-200 pressable-inline focus-ring ${
          open
            ? 'border-accent-blue/60 bg-accent-blue/15 shadow-lg shadow-accent-blue/30'
            : 'border-accent-blue/30 bg-accent-blue/10 shadow-md shadow-accent-blue/15 md:hover:bg-accent-blue/15'
        }`}
      >
        {isAnchoredSelected ? (
          <Lock size={13} aria-hidden="true" />
        ) : isGoalSelected ? (
          <GoalTargetIcon size={13} aria-hidden="true" />
        ) : (
          <SlidersHorizontal size={13} aria-hidden="true" />
        )}
        <span className="truncate">{selected ? selected.label : 'Custom'}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <div className="pointer-events-none absolute inset-x-0 top-full z-20 mt-2 flex justify-center">
        <div
          id={listId}
          role="listbox"
          aria-label="Macro split presets"
          aria-hidden={!open}
          className={`max-h-72 w-72 max-w-full origin-top overflow-y-auto rounded-xl border border-border/60 bg-surface/95 p-1.5 shadow-2xl shadow-background/40 backdrop-blur-xl transition-[opacity,scale,translate,visibility] duration-200 ease-out ${
            open ? 'pointer-events-auto visible' : 'invisible'
          } ${panelMotion}`}
        >
          {flexiblePresets.map(renderOption)}

          {anchoredPresets.length > 0 ? (
            <>
              <div className="my-1 border-t border-border/50" />
              <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                Anchored (pins grams)
              </div>
              {anchoredPresets.map(renderOption)}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
