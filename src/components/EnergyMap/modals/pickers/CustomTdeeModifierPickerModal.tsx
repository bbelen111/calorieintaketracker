import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Save } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
  formatCustomTdeeModifierPercent,
} from '../../../../utils/calculations/customTdeeModifier.ts';
import {
  alignScrollContainerToValue,
  createPickerScrollHandler,
} from '../../../../utils/visuals/scroll.ts';
import { usePickerAlignment } from '../../../../hooks/usePickerAlignment.ts';
import type {
  PickerScrollHandler,
  ScrollTimer,
} from '../../../../utils/visuals/scroll.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';

interface CustomTdeeModifierPickerModalProps extends PickerModalBaseProps {
  title?: string;
  min?: number;
  max?: number;
  unitLabel?: string;
  value?: number;
  onSave?: (value: number) => void;
}

const clampValue = (value: number, min: number, max: number) => {
  if (!Number.isFinite(value)) {
    return 0;
  }

  const clamped = Math.min(Math.max(Math.round(value), min), max);
  return clamped === 0 ? 0 : clamped;
};

export const CustomTdeeModifierPickerModal = ({
  isOpen,
  isClosing,
  title = 'Custom TDEE Modifier',
  value = DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  min = MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
  max = MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  unitLabel = 'Percent (%)',
  onCancel,
  onSave,
}: CustomTdeeModifierPickerModalProps) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ScrollTimer | null>(null);
  const hasAlignedRef = useRef(false);
  const { alignNextFrame, alignNow } = usePickerAlignment();

  const normalizedValue = useMemo(() => {
    const numeric = Number(value);
    return clampValue(
      Number.isNaN(numeric) ? DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT : numeric,
      min,
      max
    );
  }, [max, min, value]);

  const [selectedValue, setSelectedValue] = useState(normalizedValue);

  const values = useMemo(() => {
    return Array.from({ length: max - min + 1 }, (_, index) => {
      const option = min + index;
      return option === 0 ? 0 : option;
    });
  }, [max, min]);

  const handleValueChange = useCallback(
    (nextValue: number) => {
      const clamped = clampValue(nextValue, min, max);
      setSelectedValue(clamped);
    },
    [min, max]
  );

  const [handleScroll, setHandleScroll] = useState<PickerScrollHandler>(
    () => () => {}
  );

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  useEffect(() => {
    setHandleScroll(() =>
      createPickerScrollHandler(
        scrollRef,
        timeoutRef,
        (val) => parseInt(val, 10),
        handleValueChange
      )
    );
  }, [handleValueChange]);

  useEffect(() => {
    if (!isOpen) {
      hasAlignedRef.current = false;
      return undefined;
    }

    const behavior = hasAlignedRef.current ? 'smooth' : 'instant';
    hasAlignedRef.current = true;

    return alignNextFrame(() => {
      setSelectedValue(normalizedValue);
      if (scrollRef.current) {
        alignScrollContainerToValue(
          scrollRef.current,
          String(normalizedValue),
          behavior
        );
      }
    });
  }, [alignNextFrame, isOpen, normalizedValue]);

  const handleItemClick = useCallback(
    (option: number) => {
      alignNow();
      const clamped = clampValue(option, min, max);
      setSelectedValue(clamped);
      if (scrollRef.current) {
        alignScrollContainerToValue(
          scrollRef.current,
          String(clamped),
          'smooth'
        );
      }
    },
    [alignNow, min, max]
  );

  const handleSave = useCallback(() => {
    onSave?.(selectedValue === 0 ? 0 : selectedValue);
  }, [onSave, selectedValue]);

  if (!isOpen) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName="z-85"
      contentClassName="p-6 w-full max-w-sm"
    >
      <h3 className="text-foreground font-bold text-xl mb-4 text-center">
        {title}
      </h3>
      <p className="text-muted text-xs text-center mb-2 uppercase tracking-wide">
        {unitLabel}
      </p>

      <div className="relative h-48 overflow-hidden rounded-xl bg-surface/80">
        <div className="absolute inset-0 pointer-events-none z-10">
          <div className="h-16 bg-linear-to-b from-surface to-transparent" />
          <div className="h-16 bg-transparent" />
          <div className="h-16 bg-linear-to-t from-surface to-transparent" />
        </div>
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-16 border-y-2 border-accent-blue/70 pointer-events-none z-10" />

        <div
          ref={scrollRef}
          className="h-full overflow-y-auto overflow-x-hidden scrollbar-hide touch-action-pan-y"
          onScroll={handleScroll}
        >
          <div className="h-16" />
          {values.map((option) => {
            const isSelected = option === selectedValue;
            return (
              <div
                key={option}
                data-value={option}
                onClick={() => handleItemClick(option)}
                className={`h-16 flex items-center justify-center text-2xl font-semibold snap-center cursor-pointer transition-all tabular-nums ${
                  isSelected ? 'text-foreground scale-110' : 'text-muted'
                }`}
              >
                {formatCustomTdeeModifierPercent(option)}
              </div>
            );
          })}
          <div className="h-16" />
        </div>
      </div>

      <div className="flex gap-3 mt-6">
        <button
          onClick={onCancel}
          type="button"
          className="flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-6 py-3 rounded-xl transition-all active:scale-95 font-medium focus-ring press-feedback"
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          type="button"
          className="flex-1 bg-accent-blue active:brightness-110 text-primary-foreground px-6 py-3 rounded-xl flex items-center justify-center gap-2 transition-all active:scale-95 font-medium focus-ring press-feedback"
        >
          <Save size={20} />
          Save
        </button>
      </div>
    </ModalShell>
  );
};
