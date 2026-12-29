import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Settings2 } from 'lucide-react';
import { StepsIcon } from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget.ts';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import {
  formatStepsLabel,
  formatTdeeLabel,
  getOptionBadge,
  groupCalorieTargetOptions,
  isLiveStepOption,
} from '../../../utils/calculations/calorieTargetPresentation.ts';
import {
  formatIntakeRange,
  judgeIntakeAgainstTarget,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import {
  BASE_Z_INDEX,
  modalStackManager,
  queueTask,
} from '../../../utils/visuals/modalStack.ts';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
  PointerEvent,
  RefObject,
  TouchEvent,
  WheelEvent,
} from 'react';
import type { Easing } from 'framer-motion';
import type { CalorieTargetOption } from '../../../hooks/useCalorieTargetAndBreakdown.ts';

interface AnchorBox {
  placement: string;
  top: number | null;
  bottom: number | null;
  left: number;
  width: number;
  maxListHeight: number;
}

interface CalorieTargetDropdownLayerProps {
  onClose?: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  options: CalorieTargetOption[];
  selectedKey: string | null;
  onSelect?: (option: CalorieTargetOption) => void;
  pinnedCalorieTargets?: string[];
  onTargetToleranceKcal?: number;
  onOpenFullModal?: () => void;
  onManageStepRanges?: () => void;
  reducedMotion?: boolean;
}

interface TrackerCalorieTargetDropdownProps extends Partial<CalorieTargetDropdownLayerProps> {
  isOpen: boolean;
}

const FALLBACK_ANCHOR_BOX: AnchorBox = {
  placement: 'bottom',
  top: 200,
  bottom: null,
  left: 16,
  width: 320,
  maxListHeight: 320,
};
const DISMISS_SWIPE_PX = 10;
const DROPDOWN_EASE: Easing = [0.22, 1, 0.36, 1];

const CalorieTargetDropdownLayer = ({
  onClose,
  anchorRef,
  options,
  selectedKey,
  onSelect,
  pinnedCalorieTargets,
  onTargetToleranceKcal,
  onOpenFullModal,
  onManageStepRanges,
  reducedMotion,
}: CalorieTargetDropdownLayerProps) => {
  const units = useUnits();
  const prefersReducedMotion = useReducedMotionPreference();
  const isReducedMotion = Boolean(reducedMotion ?? prefersReducedMotion);

  const { storePinnedCalorieTargets, storeOnTargetToleranceKcal } =
    useEnergyMapStore(
      (state) => ({
        storePinnedCalorieTargets: state.pinnedCalorieTargets,
        storeOnTargetToleranceKcal: state.userData?.onTargetToleranceKcal,
      }),
      shallow
    );

  const resolvedPinned = useMemo(
    () =>
      Array.isArray(pinnedCalorieTargets)
        ? pinnedCalorieTargets
        : Array.isArray(storePinnedCalorieTargets)
          ? storePinnedCalorieTargets
          : [],
    [pinnedCalorieTargets, storePinnedCalorieTargets]
  );

  const resolvedTolerance = normalizeOnTargetTolerance(
    onTargetToleranceKcal ?? storeOnTargetToleranceKcal
  );

  const [anchorBox, setAnchorBox] = useState(FALLBACK_ANCHOR_BOX);
  const [zIndex, setZIndex] = useState(BASE_Z_INDEX + 2);

  const listboxRef = useRef<HTMLDivElement>(null);
  const selectedOptionRef = useRef<HTMLButtonElement>(null);
  const backdropGestureRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    dismissed: false,
  });
  const wheelDismissedRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Measure and clamp the dropdown relative to the Active Target trigger.
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect?.();
      if (!rect || rect.width <= 0) {
        setAnchorBox(FALLBACK_ANCHOR_BOX);
        return;
      }

      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const width = Math.min(rect.width, Math.max(240, viewportWidth - 16));
      const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
      const spaceBelow = viewportHeight - rect.bottom - 16;
      const spaceAbove = rect.top - 16;
      const opensUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
      const availableHeight = opensUpward ? spaceAbove : spaceBelow;
      const maxListHeight = Math.min(320, Math.max(160, availableHeight - 84));

      if (opensUpward) {
        setAnchorBox({
          placement: 'top',
          top: null,
          bottom: Math.max(8, viewportHeight - rect.top + 8),
          left,
          width,
          maxListHeight,
        });
      } else {
        setAnchorBox({
          placement: 'bottom',
          top: Math.max(8, rect.bottom + 8),
          bottom: null,
          left,
          width,
          maxListHeight,
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [anchorRef]);

  // Keep the active option visible on open without forcing an extra render.
  useLayoutEffect(() => {
    selectedOptionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  // Register on shared modal stack so Escape and Android hardware back dismiss cleanly.
  useEffect(() => {
    backdropGestureRef.current = {
      active: false,
      startX: 0,
      startY: 0,
      dismissed: false,
    };
    wheelDismissedRef.current = false;

    let active = true;
    const { id, zIndex: assignedZ } = modalStackManager.register(false);
    queueTask(() => {
      if (active) setZIndex(assignedZ);
    });
    modalStackManager.setCloseHandler(id, () => {
      onCloseRef.current?.();
      return true;
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStackManager.getTopModal().id === id) {
        event.preventDefault();
        onCloseRef.current?.();
        anchorRef?.current?.focus?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
      modalStackManager.unregister(id);
    };
  }, [anchorRef]);

  const { trackedOptions, quickEstimateOptions, rangeTextByKey } =
    useMemo(() => {
      const grouped = groupCalorieTargetOptions(options, resolvedPinned);
      const ranges: Record<string, string | null> = {};

      [...grouped.trackedOptions, ...grouped.quickEstimateOptions].forEach(
        (option) => {
          if (!option.key) {
            return;
          }
          const { range } = judgeIntakeAgainstTarget({
            targetCalories: option.targetCalories,
            tolerance: resolvedTolerance,
          });
          ranges[option.key] = range ? formatIntakeRange(range, units) : null;
        }
      );

      return { ...grouped, rangeTextByKey: ranges };
    }, [options, resolvedPinned, resolvedTolerance, units]);

  const hasAnyOptions =
    trackedOptions.length > 0 || quickEstimateOptions.length > 0;
  const showQuickEstimatesDivider =
    trackedOptions.length > 0 && quickEstimateOptions.length > 0;

  const handleOptionClick = (option: CalorieTargetOption) => {
    if (option?.key !== selectedKey) {
      onSelect?.(option);
    }
    onClose?.();
  };

  const handleOpenRanges = () => {
    onClose?.();
    onManageStepRanges?.();
  };

  const handleOpenFullModal = () => {
    onClose?.();
    onOpenFullModal?.();
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent) => {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }

    const optionButtons = Array.from(
      listboxRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []
    );
    if (optionButtons.length === 0) return;

    event.preventDefault();
    const currentIndex = optionButtons.findIndex(
      (button) => button === document.activeElement
    );
    let nextIndex = 0;

    if (event.key === 'ArrowDown') {
      nextIndex =
        currentIndex < 0 ? 0 : (currentIndex + 1) % optionButtons.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex =
        currentIndex <= 0 ? optionButtons.length - 1 : currentIndex - 1;
    } else if (event.key === 'End') {
      nextIndex = optionButtons.length - 1;
    }

    optionButtons[nextIndex]?.focus();
  };

  const handleBackdropTouchStart = (event: TouchEvent) => {
    event.stopPropagation();
    const touch = event.touches?.[0] ?? event.targetTouches?.[0];
    backdropGestureRef.current = {
      active: Boolean(touch),
      startX: touch?.clientX ?? 0,
      startY: touch?.clientY ?? 0,
      dismissed: false,
    };
  };

  const handleBackdropTouchMove = (event: TouchEvent) => {
    event.stopPropagation();
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    const touch = event.touches?.[0] ?? event.targetTouches?.[0];
    if (!touch) return;
    const distance = Math.hypot(
      touch.clientX - state.startX,
      touch.clientY - state.startY
    );
    if (distance >= DISMISS_SWIPE_PX) {
      state.dismissed = true;
      state.active = false;
      onClose?.();
    }
  };

  const handleBackdropTouchEnd = (event: TouchEvent) => {
    event.stopPropagation();
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    state.dismissed = true;
    state.active = false;
    event.preventDefault();
    onClose?.();
  };

  const handleBackdropPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    event.stopPropagation();
    backdropGestureRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      dismissed: false,
    };
  };

  const handleBackdropPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    const distance = Math.hypot(
      event.clientX - state.startX,
      event.clientY - state.startY
    );
    if (distance >= DISMISS_SWIPE_PX) {
      state.dismissed = true;
      state.active = false;
      onClose?.();
    }
  };

  const handleBackdropPointerEnd = () => {
    backdropGestureRef.current.active = false;
  };

  const handleBackdropClick = (event: MouseEvent) => {
    event.stopPropagation();
    if (backdropGestureRef.current.dismissed) {
      backdropGestureRef.current.dismissed = false;
      return;
    }
    onClose?.();
  };

  const handleBackdropWheel = (event: WheelEvent) => {
    event.stopPropagation();
    if (wheelDismissedRef.current) return;
    wheelDismissedRef.current = true;
    onClose?.();
  };

  const renderOptionRow = (option: CalorieTargetOption) => {
    const isSelected = option.key === selectedKey;
    const optionId = String(option.id ?? option.key ?? '').trim();
    const isPinned = resolvedPinned.includes(optionId);
    const badge = getOptionBadge(option);
    const isLiveBadge = isLiveStepOption(option);
    const targetRangeText = option.key ? rangeTextByKey[option.key] : null;

    const rowSurfaceClass = isSelected
      ? 'border-primary bg-primary text-primary-foreground'
      : isPinned
        ? 'border-accent-blue bg-surface-highlight/50 text-foreground md:hover:bg-surface-highlight/80'
        : 'border-border/50 bg-surface-highlight/50 text-foreground md:hover:bg-surface-highlight/80';

    return (
      <button
        key={option.key}
        ref={isSelected ? selectedOptionRef : null}
        type="button"
        role="option"
        aria-selected={isSelected}
        onClick={() => handleOptionClick(option)}
        className={`relative w-full rounded-xl border px-3 py-2.5 text-left transition-colors pressable-card focus-ring ${rowSurfaceClass}`}
      >
        {isPinned && (
          <div
            aria-hidden="true"
            className={`absolute top-2 right-2 w-1.5 h-1.5 rounded-full ${
              isSelected ? 'bg-primary-foreground' : 'bg-accent-blue'
            }`}
          />
        )}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={`font-semibold text-sm flex items-center gap-1.5 ${
                isSelected ? 'text-primary-foreground' : 'text-foreground'
              }`}
            >
              <span className="truncate">{option.label}</span>
              {badge && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                    isSelected
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : isLiveBadge
                        ? 'border border-accent-green/30 bg-accent-green/12 text-accent-green'
                        : 'border border-accent-blue/25 bg-accent-blue/10 text-accent-blue'
                  }`}
                >
                  {isLiveBadge && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected ? 'bg-primary-foreground' : 'bg-accent-green'
                      } ${isReducedMotion ? '' : 'animate-pulse'}`}
                    />
                  )}
                  {badge}
                </span>
              )}
            </p>
            <p
              className={`text-xs mt-0.5 tabular-nums ${
                isSelected ? 'text-primary-foreground/90' : 'text-muted'
              }`}
            >
              {formatStepsLabel(option.steps)}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="flex items-baseline justify-end gap-1.5 whitespace-nowrap">
              {targetRangeText && (
                <span
                  data-testid="calorie-target-dropdown-range"
                  className={`text-xs font-normal tabular-nums ${
                    isSelected ? 'text-primary-foreground/85' : 'text-muted'
                  }`}
                >
                  ({targetRangeText})
                </span>
              )}
              <span
                className={`text-base font-bold tabular-nums ${
                  isSelected ? 'text-primary-foreground' : 'text-foreground'
                }`}
              >
                {units.energy.value(option.targetCalories || 0)}
              </span>
            </p>
            <p
              className={`text-xs mt-0.5 tabular-nums ${
                isSelected ? 'text-primary-foreground/90' : 'text-muted'
              }`}
            >
              {formatTdeeLabel(option.tdee, option.difference, units.energy)}
            </p>
          </div>
        </div>
      </button>
    );
  };

  const isTop = anchorBox.placement === 'top';
  const hasRangesAction = typeof onManageStepRanges === 'function';
  const hasOptionsAction = typeof onOpenFullModal === 'function';

  return (
    <motion.div
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: isReducedMotion ? 0 : 0.18 }}
      className="fixed inset-0"
      style={{ zIndex: zIndex - 1 }}
    >
      <motion.div
        data-testid="calorie-target-backdrop"
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{
          duration: isReducedMotion ? 0 : 0.16,
          ease: 'easeOut',
        }}
        onTouchStart={handleBackdropTouchStart}
        onTouchMove={handleBackdropTouchMove}
        onTouchEnd={handleBackdropTouchEnd}
        onTouchCancel={handleBackdropPointerEnd}
        onPointerDown={handleBackdropPointerDown}
        onPointerMove={handleBackdropPointerMove}
        onPointerUp={handleBackdropPointerEnd}
        onPointerCancel={handleBackdropPointerEnd}
        onClick={handleBackdropClick}
        onWheel={handleBackdropWheel}
        className="fixed inset-0 bg-black/50 touch-none"
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Calorie target selector"
        initial={
          isReducedMotion
            ? { opacity: 1 }
            : { opacity: 0, y: isTop ? 8 : -8, scale: 0.97 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          isReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: isTop ? 6 : -6, scale: 0.97 }
        }
        transition={{
          duration: isReducedMotion ? 0 : 0.18,
          ease: DROPDOWN_EASE,
        }}
        onKeyDown={handleDialogKeyDown}
        onTouchStart={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        className="fixed z-10 rounded-2xl bg-surface border border-border p-3 shadow-2xl select-none"
        style={{
          left: anchorBox.left,
          width: anchorBox.width,
          ...(anchorBox.top != null ? { top: anchorBox.top } : {}),
          ...(anchorBox.bottom != null ? { bottom: anchorBox.bottom } : {}),
          transformOrigin: isTop ? 'bottom center' : 'top center',
          willChange: 'transform, opacity',
        }}
      >
        <div
          ref={listboxRef}
          role="listbox"
          aria-label="Calorie target options"
          className="space-y-1.5 overflow-y-auto overscroll-contain"
          style={{ maxHeight: anchorBox.maxListHeight }}
        >
          {!hasAnyOptions ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-highlight/30 px-4 py-5 text-center">
              <StepsIcon
                size={18}
                className="mx-auto text-muted mb-1.5"
                aria-hidden="true"
              />
              <p className="text-foreground text-sm font-semibold">
                No calorie targets available
              </p>
              <p className="text-muted text-xs mt-1">
                Add step ranges to choose a daily calorie target.
              </p>
              {hasRangesAction && (
                <button
                  type="button"
                  onClick={handleOpenRanges}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-accent-blue/15 px-3 py-1.5 text-xs font-semibold text-accent-blue md:hover:bg-accent-blue/25 focus-ring pressable-inline"
                >
                  <StepsIcon size={14} aria-hidden="true" />
                  Manage Step Ranges
                </button>
              )}
            </div>
          ) : (
            <>
              {trackedOptions.map(renderOptionRow)}

              {showQuickEstimatesDivider && (
                <div
                  role="separator"
                  aria-label="Quick Estimates"
                  className="flex items-center gap-2 pt-1.5 pb-0.5"
                >
                  <div className="h-px flex-1 bg-border/60" />
                  <span className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                    Quick Estimates
                  </span>
                  <div className="h-px flex-1 bg-border/60" />
                </div>
              )}

              {quickEstimateOptions.map(renderOptionRow)}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2.5 mt-2.5 border-t border-border/70">
          <span className="text-xs font-medium text-muted truncate tabular-nums">
            ±{units.energy.format(resolvedTolerance)} band
          </span>
          {(hasRangesAction || hasOptionsAction) && (
            <div
              role="group"
              aria-label="Calorie target actions"
              className="inline-flex items-center rounded-lg bg-surface-highlight/75 border border-border/75 overflow-hidden shrink-0"
            >
              {hasRangesAction && (
                <button
                  type="button"
                  onClick={handleOpenRanges}
                  aria-label="Manage step ranges"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight whitespace-nowrap"
                >
                  <StepsIcon
                    size={14}
                    className="text-accent-blue shrink-0"
                    aria-hidden="true"
                  />
                  <span>Ranges</span>
                </button>
              )}
              {hasRangesAction && hasOptionsAction && (
                <span
                  aria-hidden="true"
                  className="h-3.5 w-px shrink-0 bg-border"
                />
              )}
              {hasOptionsAction && (
                <button
                  type="button"
                  onClick={handleOpenFullModal}
                  aria-label="Open calorie target options"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight whitespace-nowrap"
                >
                  <Settings2
                    size={14}
                    className="text-accent-blue shrink-0"
                    aria-hidden="true"
                  />
                  <span>Options</span>
                </button>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

/**
 * Portal-rendered, GPU-animated dropdown for switching the active calorie target
 * inline on TrackerScreen. Stays zero-cost when closed by keeping all hooks and
 * store subscriptions inside the mounted layer.
 */
export const TrackerCalorieTargetDropdown = memo(
  function TrackerCalorieTargetDropdown({
    isOpen,
    onClose,
    anchorRef,
    options = [],
    selectedKey = null,
    onSelect,
    pinnedCalorieTargets,
    onTargetToleranceKcal,
    onOpenFullModal,
    onManageStepRanges,
    reducedMotion,
  }: TrackerCalorieTargetDropdownProps) {
    if (typeof document === 'undefined') return null;

    return createPortal(
      <AnimatePresence>
        {isOpen && (
          <CalorieTargetDropdownLayer
            key="calorie-target-dropdown"
            onClose={onClose}
            anchorRef={anchorRef}
            options={options}
            selectedKey={selectedKey}
            onSelect={onSelect}
            pinnedCalorieTargets={pinnedCalorieTargets}
            onTargetToleranceKcal={onTargetToleranceKcal}
            onOpenFullModal={onOpenFullModal}
            onManageStepRanges={onManageStepRanges}
            reducedMotion={reducedMotion}
          />
        )}
      </AnimatePresence>,
      document.body
    );
  }
);
