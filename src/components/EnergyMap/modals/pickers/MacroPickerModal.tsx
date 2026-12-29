import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  HelpCircle,
  Lock,
  Pencil,
  Save,
  Settings2,
  Unlock,
} from 'lucide-react';
import {
  CarbsIcon,
  FatIcon,
  ProteinIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { KG_PER_LB } from '../../../../utils/units/unitFormatter.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import { TefBurnCard } from '../../common/TefBurnCard.tsx';
import { MacroPresetSelect } from './MacroPresetSelect.tsx';
import { MacroInfoModal } from '../info/MacroInfoModal.tsx';
import {
  calculateTefFromMacros,
  TEF_CARB_RATE,
  TEF_FAT_RATE,
  TEF_PROTEIN_RATE,
} from '../../../../utils/calculations/calculations.ts';
import {
  applyMacroPreset,
  calculateMacroRecommendations,
  createMacroTriangleGeometry,
  EMPTY_MACRO_LOCKS,
  formatMacroSplitPercent,
  getMacroPresets,
  getSingleMacroGramRange,
  getUnlockedMacroGramRange,
  macroSplitFromConstrainedTrianglePoint,
  macroSplitToConstrainedTrianglePoint,
  matchActiveMacroPreset,
  MAX_MACRO_LOCKS,
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
  updateMacroSplitForGrams,
  MACRO_KEYS,
} from '../../../../utils/calculations/macroRecommendations.ts';
import { blurActiveElement } from '../../../../utils/visuals/domEvents.ts';
import type { Easing } from 'framer-motion';
import type {
  ChangeEvent,
  KeyboardEvent,
  PointerEvent,
  RefObject,
} from 'react';
import type { MacroKey, MacroLocks, MacroMap } from '../../../../types/food.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';
import type { UserData } from '../../../../types/userData.ts';

const TRIANGLE_WIDTH = 280;
const TRIANGLE_HEIGHT = 240;

// Depth-transition constants for the triangle <-> horizontal slider handoff.
// Reuses the app's signature sliding-pill easing (see WeightTrackerModal /
// RollingEnergyBalanceModal).
const MODE_SWITCH_DURATION = 0.28;
const MODE_SWITCH_EASE: Easing = [0.32, 0.72, 0, 1];
const TRIANGLE_BACKDROP_SCALE = 0.86;
const TRIANGLE_BACKDROP_OPACITY = 0.18;
const TRIANGLE_BACKDROP_BLUR = 'blur(2px)';
const MARKER_GLIDE_MS = 240;
const GRAM_STEP_AMOUNT = 5;
const roundToTenth = (value: number) => Math.round(value * 10) / 10;
const GHOST_PRESET_IDS = [
  'balanced',
  'high_protein',
  'high_carb',
  'lower_carb',
];

interface MacroChipItem {
  key: MacroKey;
  pct: number;
  grams: number;
  rangePercent: number;
}

const MACRO_META = {
  protein: {
    label: 'Protein',
    icon: ProteinIcon,
    accentClass: 'text-accent-red',
    colorVar: 'rgb(var(--accent-red))',
  },
  fats: {
    label: 'Fats',
    icon: FatIcon,
    accentClass: 'text-accent-yellow',
    colorVar: 'rgb(var(--accent-yellow))',
  },
  carbs: {
    label: 'Carbs',
    icon: CarbsIcon,
    accentClass: 'text-accent-teal',
    colorVar: 'rgb(var(--accent-teal))',
  },
};

const triangleGeometry = createMacroTriangleGeometry({
  width: TRIANGLE_WIDTH,
  height: TRIANGLE_HEIGHT,
});

const getRelativePoint = (event: PointerEvent, element: Element) => {
  const rect = element.getBoundingClientRect();
  const clientX = event?.clientX ?? 0;
  const clientY = event?.clientY ?? 0;
  const width = rect.width || TRIANGLE_WIDTH;
  const height = rect.height || TRIANGLE_HEIGHT;
  const x = ((clientX - rect.left) / width) * TRIANGLE_WIDTH;
  const y = ((clientY - rect.top) / height) * TRIANGLE_HEIGHT;
  return { x, y };
};

interface MacroChipProps {
  macroKey: MacroKey;
  label: string;
  pct: number;
  grams: number;
  accentClass: string;
  barColorVar: string;
  /** Where the grams sit in the macro's range, 0..100. */
  rangePercent: number;
  isLocked: boolean;
  isSelected: boolean;
  onSelect?: (macroKey: MacroKey) => void;
}

const MacroChip = React.memo(
  ({
    macroKey,
    label,
    pct,
    grams,
    accentClass,
    barColorVar,
    rangePercent,
    isLocked,
    isSelected,
    onSelect,
  }: MacroChipProps) => {
    const handleClick = useCallback(() => {
      onSelect?.(macroKey);
    }, [macroKey, onSelect]);

    return (
      <button
        type="button"
        onClick={handleClick}
        aria-expanded={isSelected}
        aria-label={`${label} ${grams}g${isLocked ? ', pinned' : ''}`}
        className={`rounded-xl border px-2.5 py-2.5 flex flex-col gap-1.5 transition-all text-left pressable-card focus-ring ${
          isSelected
            ? 'border-accent-blue bg-accent-blue/10 ring-1 ring-accent-blue/30'
            : isLocked
              ? 'border-accent-blue/45 bg-surface-highlight/60 md:hover:border-accent-blue'
              : 'border-border/50 bg-surface-highlight/50 md:hover:border-border'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 min-w-0">
            <span
              className={`text-[11px] font-semibold uppercase tracking-wide truncate ${accentClass}`}
            >
              {label}
            </span>
            {isLocked ? (
              <Lock
                size={11}
                aria-hidden="true"
                className="shrink-0 text-muted"
              />
            ) : null}
          </div>
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={`shrink-0 text-muted transition-transform duration-200 ${
              isSelected ? 'rotate-180 text-foreground' : ''
            }`}
          />
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-base font-bold text-foreground leading-none tabular-nums">
            {grams}
          </span>
          <span className="text-[11px] text-muted">g</span>
          <span
            className={`text-xs font-bold ml-auto tabular-nums ${accentClass}`}
          >
            {pct}%
          </span>
        </div>
        <div
          className="w-full h-[3px] rounded-full overflow-hidden"
          style={{ backgroundColor: 'rgb(var(--foreground) / 0.12)' }}
        >
          <div
            className="h-full rounded-full transition-[width] duration-200 ease-out"
            style={{
              width: `${rangePercent}%`,
              backgroundColor: barColorVar,
            }}
          />
        </div>
      </button>
    );
  }
);

MacroChip.displayName = 'MacroChip';

interface MacroPickerModalProps extends PickerModalBaseProps {
  value: MacroMap;
  onChange?: (nextSplit: MacroMap) => void;
  onLocksChange?: (nextLocks: MacroLocks) => void;
  macroLocks?: MacroLocks | null;
  targetCalories: number;
  userData: UserData;
  targetLabel?: string;
  onOpenCalorieTargetModal?: () => void;
  onToggleSmartTefLiveTargetMode?: (nextEnabled: boolean) => void;
  onSave?: (nextSplit: MacroMap) => void;
}

export const MacroPickerModal = ({
  isOpen,
  isClosing,
  value,
  onChange,
  onLocksChange,
  macroLocks,
  targetCalories,
  userData,
  targetLabel,
  onOpenCalorieTargetModal,
  onToggleSmartTefLiveTargetMode,
  onCancel,
  onSave,
}: MacroPickerModalProps) => {
  const units = useUnits();
  const prefersReducedMotion = useReducedMotionPreference();
  const infoModal = useAnimatedModal(false);

  const triangleRef = useRef<HTMLDivElement>(null);
  const pointerCaptureIdRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const markerAnimRafRef = useRef<number | null>(null);
  const lineProteinRef = useRef<SVGLineElement>(null);
  const lineFatsRef = useRef<SVGLineElement>(null);
  const lineCarbsRef = useRef<SVGLineElement>(null);
  const haloRef = useRef<SVGCircleElement>(null);
  const handleOuterRef = useRef<SVGCircleElement>(null);
  const handleInnerRef = useRef<SVGCircleElement>(null);
  const gramInputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);

  const [selectedMacroKey, setSelectedMacroKey] = useState<MacroKey | null>(
    null
  );
  const [isEditingGrams, setIsEditingGrams] = useState(false);
  const [gramInputText, setGramInputText] = useState('');
  const [lastAppliedPresetId, setLastAppliedPresetId] = useState<string | null>(
    null
  );
  const [readOnlyPulseKey, setReadOnlyPulseKey] = useState(0);
  const [isTefExpanded, setIsTefExpanded] = useState(false);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setSelectedMacroKey(null);
      setIsEditingGrams(false);
      setGramInputText('');
      setLastAppliedPresetId(null);
      setReadOnlyPulseKey(0);
      setIsTefExpanded(false);
    }
  }

  const draftSplit = useMemo(
    () => normalizeMacroRecommendationSplit(value),
    [value]
  );
  const draftLocks = useMemo(
    () => normalizeMacroLocks(macroLocks),
    [macroLocks]
  );
  const lockedKeys = useMemo(
    () => MACRO_KEYS.filter((key) => draftLocks[key] != null),
    [draftLocks]
  );
  const hasTwoLocks = lockedKeys.length >= MAX_MACRO_LOCKS;
  const hasOneLock = lockedKeys.length === 1;

  const recommendations = useMemo(
    () =>
      calculateMacroRecommendations({
        targetCalories,
        macroSplit: draftSplit,
        userData,
        macroLocks: draftLocks,
      }),
    [draftSplit, targetCalories, userData, draftLocks]
  );

  const presets = useMemo(
    () => getMacroPresets({ targetCalories, userData }),
    [targetCalories, userData]
  );

  const activePresetId = useMemo(
    () =>
      matchActiveMacroPreset({
        macroSplit: draftSplit,
        macroLocks: draftLocks,
        targetCalories,
        userData,
        preferredPresetId: lastAppliedPresetId,
      }),
    [draftSplit, draftLocks, targetCalories, userData, lastAppliedPresetId]
  );

  const ghostPresetPoints = useMemo(
    () =>
      presets
        .filter((preset) => GHOST_PRESET_IDS.includes(preset.id))
        .map((preset) => ({
          id: preset.id,
          ...macroSplitToConstrainedTrianglePoint(
            preset.split,
            triangleGeometry,
            {
              targetCalories,
              userData,
              macroLocks: EMPTY_MACRO_LOCKS,
            }
          ),
        })),
    [presets, targetCalories, userData]
  );

  const markerPoint = useMemo(
    () =>
      macroSplitToConstrainedTrianglePoint(draftSplit, triangleGeometry, {
        targetCalories,
        userData,
        macroLocks: draftLocks,
      }),
    [draftSplit, targetCalories, userData, draftLocks]
  );

  const displayedPointRef = useRef(markerPoint);

  const applyPointToSvgRefs = useCallback((point: { x: number; y: number }) => {
    const x = String(point.x);
    const y = String(point.y);
    lineProteinRef.current?.setAttribute('x1', x);
    lineProteinRef.current?.setAttribute('y1', y);
    lineFatsRef.current?.setAttribute('x1', x);
    lineFatsRef.current?.setAttribute('y1', y);
    lineCarbsRef.current?.setAttribute('x1', x);
    lineCarbsRef.current?.setAttribute('y1', y);
    haloRef.current?.setAttribute('cx', x);
    haloRef.current?.setAttribute('cy', y);
    handleOuterRef.current?.setAttribute('cx', x);
    handleOuterRef.current?.setAttribute('cy', y);
    handleInnerRef.current?.setAttribute('cx', x);
    handleInnerRef.current?.setAttribute('cy', y);
  }, []);

  // Glide the triangle marker smoothly on discrete changes (presets, +/-5g,
  // typed grams, nudging a 2-lock pin) while keeping pointer drag 1:1 instant
  // and mutating only SVG attributes in rAF (zero React re-renders per frame).
  useLayoutEffect(() => {
    if (!isOpen) {
      if (markerAnimRafRef.current != null) {
        cancelAnimationFrame(markerAnimRafRef.current);
        markerAnimRafRef.current = null;
      }
      displayedPointRef.current = markerPoint;
      applyPointToSvgRefs(markerPoint);
      return undefined;
    }

    if (
      isDraggingRef.current ||
      prefersReducedMotion ||
      typeof requestAnimationFrame !== 'function'
    ) {
      if (markerAnimRafRef.current != null) {
        cancelAnimationFrame(markerAnimRafRef.current);
        markerAnimRafRef.current = null;
      }
      displayedPointRef.current = markerPoint;
      applyPointToSvgRefs(markerPoint);
      return undefined;
    }

    const start = { ...displayedPointRef.current };
    const dx = markerPoint.x - start.x;
    const dy = markerPoint.y - start.y;
    if (Math.hypot(dx, dy) < 0.25) {
      displayedPointRef.current = markerPoint;
      applyPointToSvgRefs(markerPoint);
      return undefined;
    }

    if (markerAnimRafRef.current != null) {
      cancelAnimationFrame(markerAnimRafRef.current);
    }

    const startTime =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startTime);
      const t = Math.min(1, elapsed / MARKER_GLIDE_MS);
      const eased = 1 - (1 - t) ** 3;
      const current = {
        x: start.x + dx * eased,
        y: start.y + dy * eased,
      };
      displayedPointRef.current = current;
      applyPointToSvgRefs(current);

      if (t < 1) {
        markerAnimRafRef.current = requestAnimationFrame(step);
      } else {
        markerAnimRafRef.current = null;
      }
    };

    markerAnimRafRef.current = requestAnimationFrame(step);
    return () => {
      if (markerAnimRafRef.current != null) {
        cancelAnimationFrame(markerAnimRafRef.current);
        markerAnimRafRef.current = null;
      }
    };
  }, [markerPoint, isOpen, prefersReducedMotion, applyPointToSvgRefs]);

  const handlePointerSelection = useCallback(
    (event: PointerEvent) => {
      if (!triangleRef.current) return;
      if (hasTwoLocks || hasOneLock) return;
      setLastAppliedPresetId(null);
      const point = getRelativePoint(event, triangleRef.current);
      onChange?.(
        macroSplitFromConstrainedTrianglePoint(point, triangleGeometry, {
          targetCalories,
          userData,
          macroLocks: draftLocks,
        })
      );
    },
    [onChange, targetCalories, userData, draftLocks, hasTwoLocks, hasOneLock]
  );

  const handlePointerDown = useCallback(
    (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType !== 'touch') return;
      if (hasTwoLocks) {
        setReadOnlyPulseKey((prev) => prev + 1);
        return;
      }
      if (hasOneLock) return;
      isDraggingRef.current = true;
      pointerCaptureIdRef.current = event.pointerId;
      triangleRef.current?.setPointerCapture?.(event.pointerId);
      handlePointerSelection(event);
    },
    [handlePointerSelection, hasTwoLocks, hasOneLock]
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      if (pointerCaptureIdRef.current !== event.pointerId) return;
      handlePointerSelection(event);
    },
    [handlePointerSelection]
  );

  const handlePointerEnd = useCallback((event: PointerEvent) => {
    if (pointerCaptureIdRef.current !== event.pointerId) return;
    pointerCaptureIdRef.current = null;
    isDraggingRef.current = false;
    triangleRef.current?.releasePointerCapture?.(event.pointerId);
  }, []);

  const splitPercent = useMemo(
    () => formatMacroSplitPercent(recommendations.grams),
    [recommendations.grams]
  );

  const { protein, carbs, fats } = recommendations.grams;
  const { protein: pV, fats: fV, carbs: cV } = triangleGeometry.vertices;

  const smartTefEnabled = Boolean(userData?.smartTefEnabled);
  const useTargetsForLiveTdee = Boolean(
    (userData?.smartTefQuickEstimatesTargetMode ?? true) &&
    (userData?.smartTefLiveCardTargetMode ?? false)
  );

  const tefBreakdown = useMemo(() => {
    if (!smartTefEnabled) {
      return null;
    }
    const safeProtein = Math.max(0, Number(protein) || 0);
    const safeCarbs = Math.max(0, Number(carbs) || 0);
    const safeFats = Math.max(0, Number(fats) || 0);

    return {
      proteinGrams: roundToTenth(safeProtein),
      carbsGrams: roundToTenth(safeCarbs),
      fatsGrams: roundToTenth(safeFats),
      proteinTefCalories: roundToTenth(safeProtein * 4 * TEF_PROTEIN_RATE),
      carbsTefCalories: roundToTenth(safeCarbs * 4 * TEF_CARB_RATE),
      fatsTefCalories: roundToTenth(safeFats * 9 * TEF_FAT_RATE),
      roundedTotalCalories: calculateTefFromMacros({
        proteinGrams: safeProtein,
        carbsGrams: safeCarbs,
        fatsGrams: safeFats,
      }),
    };
  }, [smartTefEnabled, protein, carbs, fats]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      setIsEditingGrams(false);
      const { split, macroLocks: nextLocks } = applyMacroPreset(presetId, {
        targetCalories,
        userData,
      });
      setLastAppliedPresetId(presetId);
      onChange?.(split);
      onLocksChange?.(nextLocks);
    },
    [onChange, onLocksChange, targetCalories, userData]
  );

  const handleToggleLock = useCallback(
    (key: MacroKey) => {
      setLastAppliedPresetId(null);
      const nextLocks = { ...draftLocks };
      if (nextLocks[key] != null) {
        nextLocks[key] = null;
      } else {
        if (lockedKeys.length >= MAX_MACRO_LOCKS) return;
        nextLocks[key] = Math.round(recommendations.grams[key]);
      }
      onLocksChange?.(normalizeMacroLocks(nextLocks));
    },
    [draftLocks, lockedKeys.length, recommendations.grams, onLocksChange]
  );

  const handleClearLocks = useCallback(() => {
    setLastAppliedPresetId(null);
    onLocksChange?.({ ...EMPTY_MACRO_LOCKS });
  }, [onLocksChange]);

  const handleSelectMacroChip = useCallback((macroKey: MacroKey) => {
    setIsEditingGrams(false);
    setSelectedMacroKey((prev) => (prev === macroKey ? null : macroKey));
  }, []);

  const handleCommitGrams = useCallback(
    (key: MacroKey, nextGrams: number) => {
      setLastAppliedPresetId(null);
      const result = updateMacroSplitForGrams({
        key,
        targetGrams: nextGrams,
        macroSplit: draftSplit,
        macroLocks: draftLocks,
        targetCalories,
        userData,
      });
      onChange?.(result.split);
      if (draftLocks[key] != null) {
        onLocksChange?.(result.macroLocks);
      }
    },
    [draftSplit, draftLocks, targetCalories, userData, onChange, onLocksChange]
  );

  const handleStartEditGrams = useCallback(() => {
    if (!selectedMacroKey) return;
    const rounded = Math.round(recommendations.grams[selectedMacroKey] ?? 0);
    skipBlurCommitRef.current = false;
    setGramInputText(String(rounded));
    setIsEditingGrams(true);
  }, [selectedMacroKey, recommendations.grams]);

  useEffect(() => {
    if (!isEditingGrams) return undefined;
    gramInputRef.current?.focus();
    gramInputRef.current?.select?.();

    // Capture-phase window listener runs before ModalShell's document-capture
    // Escape handler, so Escape cancels inline typing instead of closing the modal.
    const handleWindowEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      skipBlurCommitRef.current = true;
      setIsEditingGrams(false);
    };

    window.addEventListener('keydown', handleWindowEscape, true);
    return () =>
      window.removeEventListener('keydown', handleWindowEscape, true);
  }, [isEditingGrams, selectedMacroKey]);

  const handleCommitTypedGrams = useCallback(() => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      setIsEditingGrams(false);
      return;
    }
    if (!selectedMacroKey) {
      setIsEditingGrams(false);
      return;
    }
    const parsed = Number.parseFloat(gramInputText);
    if (Number.isFinite(parsed)) {
      handleCommitGrams(selectedMacroKey, parsed);
    }
    setIsEditingGrams(false);
  }, [selectedMacroKey, gramInputText, handleCommitGrams]);

  const handleGramInputKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleCommitTypedGrams();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        skipBlurCommitRef.current = true;
        setIsEditingGrams(false);
      }
    },
    [handleCommitTypedGrams]
  );

  const handleOpenInfo = useCallback(() => {
    blurActiveElement();
    infoModal.open();
  }, [infoModal]);

  const handleSave = useCallback(() => {
    onSave?.(normalizeMacroRecommendationSplit(draftSplit));
  }, [draftSplit, onSave]);

  const relaxedMacros = useMemo(
    () => recommendations.macroLocks?.relaxedKeys ?? [],
    [recommendations.macroLocks]
  );

  const absorbedKey = useMemo(
    () => MACRO_KEYS.find((key) => draftLocks[key] == null) ?? null,
    [draftLocks]
  );

  const showRelaxedNotice = relaxedMacros.length > 0;
  const showReadOnlyNotice =
    hasTwoLocks && Boolean(absorbedKey) && !showRelaxedNotice;

  const triangleForegroundState = useMemo(
    () =>
      prefersReducedMotion
        ? { scale: 1, opacity: 1 }
        : { scale: 1, opacity: 1, filter: 'blur(0px)' },
    [prefersReducedMotion]
  );

  const triangleBackdropState = useMemo(
    () =>
      prefersReducedMotion
        ? { scale: 1, opacity: TRIANGLE_BACKDROP_OPACITY }
        : {
            scale: TRIANGLE_BACKDROP_SCALE,
            opacity: TRIANGLE_BACKDROP_OPACITY,
            filter: TRIANGLE_BACKDROP_BLUR,
          },
    [prefersReducedMotion]
  );

  const sliderEnterFrom = prefersReducedMotion
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.96, y: 10 };
  const sliderEnterTo = prefersReducedMotion
    ? { opacity: 1 }
    : { opacity: 1, scale: 1, y: 0 };
  const sliderExitTo = prefersReducedMotion
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.98, y: 6 };

  const gramRange = useMemo(
    () =>
      getUnlockedMacroGramRange({
        grams: recommendations.grams,
        macroLocks: draftLocks,
        targetCalories,
        userData,
      }),
    [recommendations.grams, draftLocks, targetCalories, userData]
  );

  const sliderFirst = gramRange.first;
  const sliderSecond = gramRange.second;
  const sliderFirstMeta = sliderFirst ? MACRO_META[sliderFirst] : null;
  const sliderSecondMeta = sliderSecond ? MACRO_META[sliderSecond] : null;
  const sliderFirstGrams = sliderFirst ? recommendations.grams[sliderFirst] : 0;
  const sliderSecondGrams = sliderSecond
    ? recommendations.grams[sliderSecond]
    : 0;
  const sliderMirror = gramRange.min + gramRange.max;

  const sliderFirstRatioPercent = useMemo(() => {
    const firstKcal = sliderFirstGrams * (sliderFirst === 'fats' ? 9 : 4);
    const secondKcal = sliderSecondGrams * (sliderSecond === 'fats' ? 9 : 4);
    const total = firstKcal + secondKcal;
    if (total <= 0) return 50;
    return Math.round((firstKcal / total) * 100);
  }, [sliderFirstGrams, sliderSecondGrams, sliderFirst, sliderSecond]);

  const handleSliderChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (!sliderFirst || !sliderSecond) return;
      setLastAppliedPresetId(null);
      const firstGrams = sliderMirror - Number(event.target.value);
      const firstKcal = firstGrams * (sliderFirst === 'fats' ? 9 : 4);
      const lockedKey = lockedKeys[0];
      const lockedCalories = lockedKey
        ? recommendations.grams[lockedKey] * (lockedKey === 'fats' ? 9 : 4)
        : 0;
      const residualCalories = Math.max(
        0,
        (Number(targetCalories) || 0) - lockedCalories
      );
      const secondGrams = Math.max(
        0,
        (residualCalories - firstKcal) / (sliderSecond === 'fats' ? 9 : 4)
      );

      const nextSplit = { ...draftSplit };
      nextSplit[sliderFirst] = firstKcal;
      nextSplit[sliderSecond] = secondGrams * (sliderSecond === 'fats' ? 9 : 4);
      if (lockedKey) {
        nextSplit[lockedKey] = lockedCalories;
      }

      onChange?.(normalizeMacroRecommendationSplit(nextSplit));
    },
    [
      onChange,
      draftSplit,
      sliderFirst,
      sliderSecond,
      sliderMirror,
      lockedKeys,
      targetCalories,
      recommendations.grams,
    ]
  );

  // Focused macro tray state
  const selectedMeta = selectedMacroKey ? MACRO_META[selectedMacroKey] : null;
  const trayRange = useMemo(
    () =>
      selectedMacroKey
        ? getSingleMacroGramRange({
            key: selectedMacroKey,
            grams: recommendations.grams,
            macroLocks: draftLocks,
            targetCalories,
            userData,
          })
        : { min: 0, max: 0, editable: false, reason: null },
    [
      selectedMacroKey,
      recommendations.grams,
      draftLocks,
      targetCalories,
      userData,
    ]
  );

  const selectedGrams = selectedMacroKey
    ? (recommendations.grams[selectedMacroKey] ?? 0)
    : 0;
  const selectedRoundedGrams = Math.round(selectedGrams);
  const clampedTrayGrams = Math.min(
    Math.max(selectedRoundedGrams, trayRange.min),
    trayRange.max
  );
  const isSelectedLocked = selectedMacroKey
    ? draftLocks[selectedMacroKey] != null
    : false;
  const canLockSelected = !hasTwoLocks || isSelectedLocked;

  const isMetricWeight = units.bodyWeight.linearUnit === 'kg';
  const weightUnitLabel = units.bodyWeight.linearUnit;
  const selectedRateText = useMemo(() => {
    if (!selectedMacroKey) return '';
    const denomKg =
      selectedMacroKey === 'protein'
        ? recommendations.bounds.massForProteinKg
        : recommendations.bounds.bodyweightKg;
    const perKg = selectedGrams / (denomKg || 70);
    const rate = isMetricWeight ? perKg : perKg * KG_PER_LB;
    const leanSuffix =
      selectedMacroKey === 'protein' &&
      recommendations.bounds.leanMassKg != null
        ? ' lean'
        : '';
    return `${rate.toFixed(1)} g/${weightUnitLabel}${leanSuffix}`;
  }, [
    selectedMacroKey,
    selectedGrams,
    recommendations.bounds.massForProteinKg,
    recommendations.bounds.bodyweightKg,
    recommendations.bounds.leanMassKg,
    isMetricWeight,
    weightUnitLabel,
  ]);

  const chipItems = useMemo((): MacroChipItem[] => {
    const computeRangePercent = (key: MacroKey, gramsValue: number) => {
      const keyBounds = recommendations.bounds[key];
      const min =
        key === 'carbs' ? recommendations.bounds.carbs.softMin : keyBounds.min;
      const max = keyBounds.max;
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
        return 50;
      }
      const pct = ((gramsValue - min) / (max - min)) * 100;
      return Math.min(100, Math.max(6, Math.round(pct)));
    };

    return [
      {
        key: 'protein',
        pct: splitPercent.protein,
        grams: protein,
        rangePercent: computeRangePercent('protein', protein),
      },
      {
        key: 'fats',
        pct: splitPercent.fats,
        grams: fats,
        rangePercent: computeRangePercent('fats', fats),
      },
      {
        key: 'carbs',
        pct: splitPercent.carbs,
        grams: carbs,
        rangePercent: computeRangePercent('carbs', carbs),
      },
    ];
  }, [splitPercent, protein, fats, carbs, recommendations.bounds]);

  const lockedOneKey = hasOneLock ? lockedKeys[0] : null;
  const lockedOneMeta = lockedOneKey ? MACRO_META[lockedOneKey] : null;

  const trayCardContent =
    selectedMacroKey && selectedMeta ? (
      <div className="rounded-xl border border-border/60 bg-surface-highlight/50 p-3.5">
        {prefersReducedMotion ? (
          <div>
            {renderTrayBody({
              selectedMacroKey,
              selectedMeta,
              trayRange,
              selectedRateText,
              selectedRoundedGrams,
              clampedTrayGrams,
              isSelectedLocked,
              canLockSelected,
              lockedKeys,
              isEditingGrams,
              gramInputText,
              gramInputRef,
              setGramInputText,
              handleStartEditGrams,
              handleCommitTypedGrams,
              handleGramInputKeyDown,
              handleCommitGrams,
              handleToggleLock,
              handleClearLocks,
            })}
          </div>
        ) : (
          <motion.div
            key={selectedMacroKey}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
          >
            {renderTrayBody({
              selectedMacroKey,
              selectedMeta,
              trayRange,
              selectedRateText,
              selectedRoundedGrams,
              clampedTrayGrams,
              isSelectedLocked,
              canLockSelected,
              lockedKeys,
              isEditingGrams,
              gramInputText,
              gramInputRef,
              setGramInputText,
              handleStartEditGrams,
              handleCommitTypedGrams,
              handleGramInputKeyDown,
              handleCommitGrams,
              handleToggleLock,
              handleClearLocks,
            })}
          </motion.div>
        )}
      </div>
    ) : null;

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onCancel}
        contentClassName="p-4 md:p-6 w-full max-w-lg"
      >
        {/* Header */}
        <div className="relative text-center mb-3 px-7">
          <h3 className="text-foreground font-bold text-xl">Macro Split</h3>
          <p className="text-muted text-xs mt-1 tracking-wide">
            Pick a preset, drag, or tap a macro to fine-tune.
          </p>
          <button
            type="button"
            onClick={handleOpenInfo}
            aria-label="Macro split info"
            className="absolute right-0 top-0 -m-1 rounded-full p-2 text-muted transition-all pressable-inline focus-ring md:hover:text-foreground"
          >
            <HelpCircle size={20} />
          </button>
        </div>

        {/* Preset dropdown */}
        <div className="mb-3">
          <MacroPresetSelect
            value={activePresetId}
            presets={presets}
            onSelect={handleSelectPreset}
          />
        </div>

        {/* Fixed-size transition box: 0-lock & 2-lock keep the triangle visible
            and sharp; 1-lock recedes the triangle behind the 1D slider. */}
        <div className="relative h-[264px] w-full">
          <motion.div
            className="absolute inset-0 flex items-center justify-center"
            initial={false}
            animate={
              hasOneLock ? triangleBackdropState : triangleForegroundState
            }
            transition={{
              duration: MODE_SWITCH_DURATION,
              ease: MODE_SWITCH_EASE,
            }}
            style={{
              zIndex: 0,
              pointerEvents: hasOneLock ? 'none' : 'auto',
            }}
          >
            <div
              ref={triangleRef}
              className={`relative w-full max-w-[272px] touch-none select-none ${
                hasTwoLocks
                  ? 'cursor-default'
                  : 'cursor-grab active:cursor-grabbing'
              }`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
            >
              <svg
                viewBox={`0 0 ${TRIANGLE_WIDTH} ${TRIANGLE_HEIGHT}`}
                className="w-full h-auto overflow-visible"
              >
                {/* Triangle face */}
                <polygon
                  points={`${pV.x},${pV.y} ${fV.x},${fV.y} ${cV.x},${cV.y}`}
                  fill="rgb(var(--surface-highlight))"
                  fillOpacity="0.4"
                  stroke="rgb(var(--border))"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />

                {/* Faint ghost preset dots */}
                {ghostPresetPoints.map((ghost) => (
                  <circle
                    key={ghost.id}
                    cx={ghost.x}
                    cy={ghost.y}
                    r="3"
                    fill="rgb(var(--muted))"
                    opacity={activePresetId === ghost.id ? 0.5 : 0.25}
                  />
                ))}

                {/* Guide lines from handle to each vertex (positions updated by ref) */}
                <line
                  ref={lineProteinRef}
                  x2={pV.x}
                  y2={pV.y}
                  stroke="rgb(var(--accent-red))"
                  strokeWidth="1"
                  strokeOpacity="0.35"
                  strokeDasharray="4 3"
                />
                <line
                  ref={lineFatsRef}
                  x2={fV.x}
                  y2={fV.y}
                  stroke="rgb(var(--accent-yellow))"
                  strokeWidth="1"
                  strokeOpacity="0.35"
                  strokeDasharray="4 3"
                />
                <line
                  ref={lineCarbsRef}
                  x2={cV.x}
                  y2={cV.y}
                  stroke="rgb(var(--accent-teal))"
                  strokeWidth="1"
                  strokeOpacity="0.35"
                  strokeDasharray="4 3"
                />

                {/* Vertex dots */}
                <circle
                  cx={pV.x}
                  cy={pV.y}
                  r="4"
                  fill="rgb(var(--accent-red))"
                  opacity="0.85"
                />
                <circle
                  cx={fV.x}
                  cy={fV.y}
                  r="4"
                  fill="rgb(var(--accent-yellow))"
                  opacity="0.85"
                />
                <circle
                  cx={cV.x}
                  cy={cV.y}
                  r="4"
                  fill="rgb(var(--accent-teal))"
                  opacity="0.85"
                />

                {/* Grab halo (hidden in read-only 2-lock mode) */}
                <circle
                  ref={haloRef}
                  r="14"
                  fill="rgb(var(--accent-blue))"
                  fillOpacity={hasTwoLocks ? 0 : 0.16}
                />

                {/* Handle (solid draggable dot vs ringed read-only pin marker) */}
                <circle
                  ref={handleOuterRef}
                  r={hasTwoLocks ? 7 : 7.5}
                  fill={
                    hasTwoLocks
                      ? 'rgb(var(--surface))'
                      : 'rgb(var(--accent-blue))'
                  }
                  stroke={
                    hasTwoLocks
                      ? 'rgb(var(--accent-blue))'
                      : 'rgb(var(--surface))'
                  }
                  strokeWidth={2}
                />
                <circle
                  ref={handleInnerRef}
                  r="2.5"
                  fill="rgb(var(--accent-blue))"
                  opacity={hasTwoLocks ? 1 : 0}
                />
              </svg>

              {/* Vertex labels */}
              <div className="pointer-events-none absolute left-1/2 -top-2.5 -translate-x-1/2 flex flex-col items-center">
                <span className="text-[11px] font-semibold text-accent-red tracking-wider uppercase">
                  Protein
                </span>
                <span className="text-[9px] text-accent-red/70 leading-tight">
                  Recovery &amp; Repair
                </span>
              </div>
              <div className="pointer-events-none absolute -left-2 -bottom-2.5 flex flex-col items-center">
                <span className="text-[11px] font-semibold text-accent-yellow tracking-wider uppercase">
                  Fats
                </span>
                <span className="text-[9px] text-accent-yellow/70 leading-tight">
                  Hormonal Baseline
                </span>
              </div>
              <div className="pointer-events-none absolute -right-2 -bottom-2.5 flex flex-col items-center">
                <span className="text-[11px] font-semibold text-accent-teal tracking-wider uppercase">
                  Carbs
                </span>
                <span className="text-[9px] text-accent-teal/70 leading-tight">
                  Performance Energy
                </span>
              </div>
            </div>
          </motion.div>

          {/* Slider layer: arrives on top after the triangle starts receding. */}
          <AnimatePresence>
            {hasOneLock && sliderFirstMeta && sliderSecondMeta ? (
              <motion.div
                key="slider"
                className="absolute inset-0 z-10 flex flex-col items-center justify-center px-4"
                initial={sliderEnterFrom}
                animate={{
                  ...sliderEnterTo,
                  transition: {
                    duration: MODE_SWITCH_DURATION,
                    ease: MODE_SWITCH_EASE,
                    delay: prefersReducedMotion ? 0 : 0.08,
                  },
                }}
                exit={{
                  ...sliderExitTo,
                  transition: {
                    duration: MODE_SWITCH_DURATION,
                    ease: MODE_SWITCH_EASE,
                  },
                }}
              >
                {lockedOneKey && lockedOneMeta ? (
                  <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-accent-blue/30 bg-accent-blue/10 px-3 py-1 text-xs font-semibold text-accent-blue tabular-nums">
                    <Lock size={12} aria-hidden="true" />
                    <span>
                      {lockedOneMeta.label} pinned at{' '}
                      {Math.round(recommendations.grams[lockedOneKey])}g
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleLock(lockedOneKey)}
                      className="underline md:hover:opacity-80 focus-ring rounded-sm"
                    >
                      Unpin
                    </button>
                  </div>
                ) : null}

                <div className="w-full max-w-[320px]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex flex-col items-start">
                      <span
                        className={`text-xs font-semibold tracking-wider uppercase ${sliderFirstMeta.accentClass}`}
                      >
                        {sliderFirstMeta.label}
                      </span>
                      <span className="text-[10px] text-muted leading-tight tabular-nums">
                        {sliderFirstGrams}g · {sliderFirstRatioPercent}%
                      </span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span
                        className={`text-xs font-semibold tracking-wider uppercase ${sliderSecondMeta.accentClass}`}
                      >
                        {sliderSecondMeta.label}
                      </span>
                      <span className="text-[10px] text-muted leading-tight tabular-nums">
                        {100 - sliderFirstRatioPercent}% · {sliderSecondGrams}g
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={gramRange.min}
                    max={gramRange.max}
                    step={1}
                    value={sliderMirror - sliderFirstGrams}
                    onChange={handleSliderChange}
                    aria-label={`Balance ${sliderFirstMeta.label} vs ${sliderSecondMeta.label}`}
                    aria-valuetext={`${sliderFirstMeta.label} ${sliderFirstGrams}g, ${sliderSecondMeta.label} ${sliderSecondGrams}g`}
                    style={{
                      // A fixed blend, not a split at the thumb: a split would
                      // grow the left colour while the left macro shrinks.
                      background: `linear-gradient(to right, ${sliderFirstMeta.colorVar}, ${sliderSecondMeta.colorVar})`,
                    }}
                    className="w-full cursor-pointer transition-all appearance-none h-3 rounded-lg"
                  />
                  <p className="text-center text-[11px] text-muted mt-2">
                    {lockedOneMeta?.label} stays pinned —{' '}
                    {sliderFirstMeta.label.toLowerCase()} &amp;{' '}
                    {sliderSecondMeta.label.toLowerCase()} balance remaining
                    calories.
                  </p>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Status / hint row */}
        <div className="mt-2 mb-2.5 min-h-7 flex items-center justify-center px-1 text-center">
          {showRelaxedNotice ? (
            <p className="text-center text-[11px] text-accent-yellow">
              Pin temporarily relaxed: target too low to hold{' '}
              {relaxedMacros.join(', ')} at anchored grams
            </p>
          ) : showReadOnlyNotice ? (
            <motion.div
              key={readOnlyPulseKey}
              initial={false}
              animate={
                readOnlyPulseKey > 0 && !prefersReducedMotion
                  ? { scale: [1, 1.04, 1] }
                  : { scale: 1 }
              }
              transition={{ duration: 0.24, ease: MODE_SWITCH_EASE }}
              className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-accent-blue/30 bg-accent-blue/10 px-3 py-1 text-[11px] text-accent-blue"
            >
              <Lock size={11} aria-hidden="true" />
              <span>
                Read-only ·{' '}
                <span className="font-semibold">
                  {absorbedKey ? MACRO_META[absorbedKey].label : null}
                </span>{' '}
                absorbs daily changes
              </span>
              <button
                type="button"
                onClick={handleClearLocks}
                className="font-semibold underline md:hover:opacity-80 focus-ring rounded-sm"
              >
                Unpin all
              </button>
            </motion.div>
          ) : (
            <div className="inline-flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted">
              <span>Tap a macro to fine-tune or pin</span>
              {lockedKeys.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearLocks}
                  className="inline-flex items-center gap-1 font-medium text-accent-blue bg-accent-blue/10 px-2.5 py-1 rounded-full transition-all pressable-inline focus-ring md:hover:bg-accent-blue/20 tabular-nums"
                >
                  <Unlock size={11} aria-hidden="true" />
                  Unpin all ({lockedKeys.length}/{MAX_MACRO_LOCKS})
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* Macro chips */}
        <div className="grid grid-cols-3 gap-2">
          {chipItems.map((item) => {
            const meta = MACRO_META[item.key];
            return (
              <MacroChip
                key={item.key}
                macroKey={item.key}
                label={meta.label}
                pct={item.pct}
                grams={item.grams}
                accentClass={meta.accentClass}
                barColorVar={meta.colorVar}
                rangePercent={item.rangePercent}
                isLocked={draftLocks[item.key] != null}
                isSelected={selectedMacroKey === item.key}
                onSelect={handleSelectMacroChip}
              />
            );
          })}
        </div>

        {/* Smoothly resizing focused macro edit/pin tray */}
        {prefersReducedMotion ? (
          selectedMacroKey ? (
            <div className="pt-3">{trayCardContent}</div>
          ) : null
        ) : (
          <AnimatePresence initial={false}>
            {selectedMacroKey ? (
              <motion.div
                key="macro-tray-shell"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{
                  height: { duration: 0.24, ease: MODE_SWITCH_EASE },
                  opacity: { duration: 0.18, ease: 'easeOut' },
                }}
                style={{ overflow: 'hidden' }}
              >
                <div className="pt-3">{trayCardContent}</div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        )}

        {/* Target TEF Burn (when Smart TEF is enabled) */}
        {smartTefEnabled && tefBreakdown ? (
          <TefBurnCard
            className="mt-3"
            breakdown={tefBreakdown}
            expanded={isTefExpanded}
            onToggle={() => setIsTefExpanded((prev) => !prev)}
            title="Target TEF Burn"
            subtitle={
              useTargetsForLiveTdee
                ? 'Used for live TDEE · Tap for details'
                : 'Tap for breakdown & TDEE mode'
            }
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  Use targets in live TDEE
                </p>
                <p className="text-[11px] text-muted leading-snug">
                  Use these macro targets instead of logged food for
                  today&apos;s TEF.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={useTargetsForLiveTdee}
                aria-label="Use macro targets for live TDEE"
                onClick={() =>
                  onToggleSmartTefLiveTargetMode?.(!useTargetsForLiveTdee)
                }
                className="inline-flex shrink-0 items-center rounded-full focus-ring pressable-inline"
              >
                <span
                  className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-300 ${
                    useTargetsForLiveTdee
                      ? 'bg-accent-emerald border-accent-emerald/70 shadow-[0_0_10px_rgb(var(--accent-emerald)/0.4)]'
                      : 'bg-surface-highlight border-border shadow-none'
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                      useTargetsForLiveTdee ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>
          </TefBurnCard>
        ) : null}

        {/* Calorie total */}
        <div className="mt-3 relative">
          <button
            type="button"
            onClick={onOpenCalorieTargetModal}
            className="w-full bg-surface-highlight/50 border border-border/50 rounded-xl px-3 py-2 text-left flex items-center justify-between md:hover:bg-surface-highlight transition-all shadow-xs pressable-card focus-ring"
            aria-label="Change calorie target"
            title="Change calorie target"
          >
            <div className="flex-1 min-w-0">
              <p className="text-muted text-xs mb-0.5">Active target</p>
              <p className="text-foreground text-sm font-semibold truncate tabular-nums">
                {units.energy.value(targetCalories || 0, { grouping: false })}{' '}
                {units.energy.unit}
                <span className="text-muted font-normal ml-2">
                  ({targetLabel})
                </span>
              </p>
            </div>
            <Settings2 size={18} className="text-muted" />
          </button>
        </div>

        {/* Actions */}
        <div className="flex gap-2 md:gap-3 mt-4">
          <button
            onClick={onCancel}
            type="button"
            className="flex-1 bg-surface-highlight text-foreground px-4 py-3 rounded-lg transition-all active:scale-95 font-medium focus-ring press-feedback md:hover:bg-surface text-sm"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            type="button"
            className="flex-1 bg-primary active:brightness-110 text-primary-foreground px-4 py-3 rounded-lg flex items-center justify-center gap-2 transition-all active:scale-95 font-medium focus-ring press-feedback text-sm"
          >
            <Save size={16} />
            Save
          </button>
        </div>
      </ModalShell>

      <MacroInfoModal
        isOpen={infoModal.isOpen}
        isClosing={infoModal.isClosing}
        onClose={infoModal.requestClose}
      />
    </>
  );
};

interface TrayBodyOptions {
  selectedMacroKey: MacroKey;
  selectedMeta: (typeof MACRO_META)[MacroKey];
  trayRange: ReturnType<typeof getSingleMacroGramRange>;
  selectedRateText: string;
  selectedRoundedGrams: number;
  clampedTrayGrams: number;
  isSelectedLocked: boolean;
  canLockSelected: boolean;
  lockedKeys: MacroKey[];
  isEditingGrams: boolean;
  gramInputText: string;
  gramInputRef: RefObject<HTMLInputElement>;
  setGramInputText: (text: string) => void;
  handleStartEditGrams: () => void;
  handleCommitTypedGrams: () => void;
  handleGramInputKeyDown: (event: KeyboardEvent) => void;
  handleCommitGrams: (key: MacroKey, nextGrams: number) => void;
  handleToggleLock: (key: MacroKey) => void;
  handleClearLocks: () => void;
}

function renderTrayBody({
  selectedMacroKey,
  selectedMeta,
  trayRange,
  selectedRateText,
  selectedRoundedGrams,
  clampedTrayGrams,
  isSelectedLocked,
  canLockSelected,
  lockedKeys,
  isEditingGrams,
  gramInputText,
  gramInputRef,
  setGramInputText,
  handleStartEditGrams,
  handleCommitTypedGrams,
  handleGramInputKeyDown,
  handleCommitGrams,
  handleToggleLock,
  handleClearLocks,
}: TrayBodyOptions) {
  if (!trayRange.editable) {
    const lockedLabelText = lockedKeys
      .map((key) => MACRO_META[key]?.label)
      .filter(Boolean)
      .join(' & ');

    return (
      <div className="text-center space-y-2.5">
        <p className="text-xs text-muted leading-relaxed">
          <span className="text-foreground font-semibold">
            {selectedMeta.label}
          </span>{' '}
          auto-fills remaining calories while{' '}
          <span className="text-foreground font-semibold">
            {lockedLabelText || 'two macros'}
          </span>{' '}
          stay pinned.
        </p>
        <button
          type="button"
          onClick={handleClearLocks}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground md:hover:border-accent-blue transition-colors focus-ring"
        >
          <Unlock size={12} aria-hidden="true" className="text-muted" />
          Unpin all
        </button>
      </div>
    );
  }

  const traySliderPercent =
    trayRange.max > trayRange.min
      ? Math.min(
          100,
          Math.max(
            0,
            ((clampedTrayGrams - trayRange.min) /
              (trayRange.max - trayRange.min)) *
              100
          )
        )
      : 50;

  const SelectedIcon = selectedMeta.icon;

  return (
    <div className="space-y-3.5">
      {/* Row 1: Studio Scrubber Header + Monochrome Pin Pill */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {SelectedIcon ? (
            <SelectedIcon
              size={17}
              aria-hidden="true"
              className={`shrink-0 ${selectedMeta.accentClass}`}
            />
          ) : null}
          <span className="text-base font-bold text-foreground shrink-0">
            {selectedMeta.label}
          </span>
          <span className="text-sm text-muted truncate tabular-nums">
            · {selectedRateText}
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleToggleLock(selectedMacroKey)}
          disabled={!canLockSelected}
          aria-label={
            isSelectedLocked
              ? `Pinned at ${selectedRoundedGrams}g`
              : canLockSelected
                ? `Pin at ${selectedRoundedGrams}g`
                : 'Max 2 pinned'
          }
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors pressable-inline focus-ring ${
            isSelectedLocked
              ? 'bg-primary text-primary-foreground'
              : canLockSelected
                ? 'border border-border/60 bg-surface text-foreground md:hover:border-accent-blue'
                : 'border border-border/40 bg-surface text-muted opacity-45 cursor-not-allowed'
          }`}
        >
          <Lock size={14} aria-hidden="true" />
          <span>
            {isSelectedLocked ? 'Pinned' : canLockSelected ? 'Pin' : 'Max 2'}
          </span>
        </button>
      </div>

      {/* Row 2: Full-width visible filled track + min/max ticks */}
      <div className="pt-0.5">
        <input
          type="range"
          min={trayRange.min}
          max={trayRange.max}
          step={1}
          value={clampedTrayGrams}
          onChange={(event) =>
            handleCommitGrams(selectedMacroKey, Number(event.target.value))
          }
          aria-label={`Adjust ${selectedMeta.label} grams`}
          style={{
            '--value': `${traySliderPercent}%`,
            background: `linear-gradient(to right, ${selectedMeta.colorVar} 0%, ${selectedMeta.colorVar} ${traySliderPercent}%, rgb(var(--foreground) / 0.14) ${traySliderPercent}%, rgb(var(--foreground) / 0.14) 100%)`,
          }}
          className="w-full h-2 rounded-full appearance-none cursor-pointer"
        />
        <div className="flex items-center justify-between text-[11px] text-muted tabular-nums mt-1.5">
          <span>{trayRange.min}g min</span>
          <span>{trayRange.max}g max</span>
        </div>
      </div>

      {/* Row 3: Centered thumb-friendly [-5g] [66g] [+5g] trio */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() =>
            handleCommitGrams(
              selectedMacroKey,
              clampedTrayGrams - GRAM_STEP_AMOUNT
            )
          }
          disabled={clampedTrayGrams <= trayRange.min}
          aria-label={`Decrease ${selectedMeta.label} by ${GRAM_STEP_AMOUNT} grams`}
          className="h-10 rounded-xl border border-border/60 bg-surface text-xs font-bold text-foreground transition-colors pressable-inline focus-ring md:hover:border-accent-blue disabled:opacity-35 disabled:cursor-not-allowed"
        >
          −{GRAM_STEP_AMOUNT}g
        </button>

        {isEditingGrams ? (
          <input
            ref={gramInputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={gramInputText}
            onChange={(event) =>
              setGramInputText(event.target.value.replace(/[^\d.]/g, ''))
            }
            onBlur={handleCommitTypedGrams}
            onKeyDown={handleGramInputKeyDown}
            aria-label={`Enter ${selectedMeta.label} grams`}
            className="h-10 w-full rounded-xl border border-accent-blue bg-surface px-2 text-center text-sm font-bold text-foreground tabular-nums focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={handleStartEditGrams}
            aria-label={`Edit ${selectedMeta.label} grams`}
            title="Tap to type exact grams"
            className="h-10 rounded-xl border border-border/60 bg-surface px-2 text-sm font-bold text-foreground tabular-nums flex items-center justify-center gap-1.5 transition-colors pressable-inline focus-ring md:hover:border-accent-blue"
          >
            <span>{selectedRoundedGrams}g</span>
            <Pencil
              size={12}
              aria-hidden="true"
              className="text-muted shrink-0"
            />
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            handleCommitGrams(
              selectedMacroKey,
              clampedTrayGrams + GRAM_STEP_AMOUNT
            )
          }
          disabled={clampedTrayGrams >= trayRange.max}
          aria-label={`Increase ${selectedMeta.label} by ${GRAM_STEP_AMOUNT} grams`}
          className="h-10 rounded-xl border border-border/60 bg-surface text-xs font-bold text-foreground transition-colors pressable-inline focus-ring md:hover:border-accent-blue disabled:opacity-35 disabled:cursor-not-allowed"
        >
          +{GRAM_STEP_AMOUNT}g
        </button>
      </div>
    </div>
  );
}
