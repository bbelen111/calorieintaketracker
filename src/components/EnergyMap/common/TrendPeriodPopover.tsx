import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import {
  BASE_Z_INDEX,
  modalStackManager,
  queueTask,
} from '../../../utils/visuals/modalStack.ts';
import { RefreshText } from './RefreshText.tsx';
import { SegmentedToggle } from './SegmentedToggle.tsx';
import type { SyntheticEvent } from 'react';
import type { Easing } from 'framer-motion';
import type { BodyTrendDays } from '../../../constants/goals/bodyTrend.ts';

interface TrendPeriodPopoverProps {
  days: BodyTrendDays;
  onDaysChange: (days: BodyTrendDays) => void;
  /** The switch is only shown while a phase runs. */
  phase: {
    isOn: boolean;
    /** What the trends are held against, with the switch as it stands. */
    detail: string;
    onToggle: (isOn: boolean) => void;
  } | null;
}

const PERIODS = [
  { id: '7', label: '7 days' },
  { id: '14', label: '14 days' },
] as const;

const POPOVER_WIDTH_PX = 268;
const SCREEN_MARGIN_PX = 12;
const EASE: Easing = [0.22, 1, 0.36, 1];

// A portal's events still bubble through React to the screen carousel.
const keepFromCarousel = (event: SyntheticEvent) => event.stopPropagation();

/** The card's trend label, and the small panel it opens to change the trends. */
export const TrendPeriodPopover = ({
  days,
  onDaysChange,
  phase,
}: TrendPeriodPopoverProps) => {
  const reduceMotion = useReducedMotionPreference();
  const [isOpen, setIsOpen] = useState(false);
  const [box, setBox] = useState({ top: 0, right: SCREEN_MARGIN_PX });
  const [zIndex, setZIndex] = useState(BASE_Z_INDEX + 2);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setIsOpen(false), []);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const right = window.innerWidth - rect.right;
      setBox({
        top: rect.bottom + 6,
        right: Math.max(
          SCREEN_MARGIN_PX,
          Math.min(
            right,
            window.innerWidth - POPOVER_WIDTH_PX - SCREEN_MARGIN_PX
          )
        ),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [isOpen]);

  // On the shared modal stack, so Escape and the hardware back button close it.
  useEffect(() => {
    if (!isOpen) return undefined;
    let isActive = true;
    const { id, zIndex: assigned } = modalStackManager.register(false);
    queueTask(() => {
      if (isActive) setZIndex(assigned);
    });
    modalStackManager.setCloseHandler(id, () => {
      close();
      return true;
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && modalStackManager.getTopModal().id === id) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      isActive = false;
      window.removeEventListener('keydown', handleKeyDown);
      modalStackManager.unregister(id);
    };
  }, [isOpen, close]);

  const hidden = reduceMotion
    ? { opacity: 0 }
    : { opacity: 0, y: -6, scale: 0.97 };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="-my-2 -mr-2 ml-auto shrink-0 rounded-full p-2 press-feedback focus-ring"
      >
        <span className="flex items-center gap-1 whitespace-nowrap rounded-full border border-border bg-surface-highlight/60 py-1 pl-2.5 pr-1.5 text-xs text-foreground">
          <RefreshText
            text={phase?.isOn ? `${days}-day · Phase` : `${days}-day trends`}
          />
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          />
        </span>
      </button>
      {createPortal(
        <AnimatePresence>
          {isOpen && (
            <div
              key="trend-period"
              className="fixed inset-0"
              style={{ zIndex }}
              onTouchStart={keepFromCarousel}
              onTouchMove={keepFromCarousel}
              onTouchEnd={keepFromCarousel}
              onPointerDown={keepFromCarousel}
              onPointerMove={keepFromCarousel}
              onPointerUp={keepFromCarousel}
              onClick={keepFromCarousel}
            >
              <div
                aria-hidden="true"
                data-testid="trend-period-backdrop"
                onClick={close}
                className="absolute inset-0 touch-none"
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Trend options"
                initial={hidden}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={hidden}
                transition={{ duration: 0.18, ease: EASE }}
                className="absolute rounded-2xl border border-border bg-surface p-3.5 shadow-2xl"
                style={{
                  top: box.top,
                  right: box.right,
                  width: POPOVER_WIDTH_PX,
                  transformOrigin: 'top right',
                }}
              >
                <p className="mb-2 text-xs font-semibold text-muted">
                  Trend period
                </p>
                <SegmentedToggle
                  options={PERIODS}
                  value={days === 14 ? '14' : '7'}
                  onChange={(id) => onDaysChange(id === '14' ? 14 : 7)}
                  ariaLabel="Trend period"
                />
                {phase && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={phase.isOn}
                    aria-label="Compare with phase"
                    onClick={() => phase.onToggle(!phase.isOn)}
                    className="mt-3 flex w-full items-center justify-between gap-3 border-t border-border/60 pt-3 text-left focus-ring"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-foreground">
                        Compare with phase
                      </span>
                      <RefreshText
                        text={phase.detail}
                        className="block text-xs text-muted"
                      />
                    </span>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                        phase.isOn
                          ? 'border-accent-blue/70 bg-accent-blue'
                          : 'border-border bg-surface-highlight'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-200 ${phase.isOn ? 'translate-x-6' : 'translate-x-1'}`}
                      />
                    </span>
                  </button>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};
