import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useLayoutEffect,
} from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { useMotionMode } from '../../../hooks/useMotionMode.ts';
import {
  KEYBOARD_GLIDE_EASING,
  KEYBOARD_GLIDE_MS,
  useKeyboardGlide,
} from '../../../hooks/useKeyboardGlide.ts';
import {
  BASE_Z_INDEX,
  OVERLAY_FADE_MS,
  calculateLayerOpacity,
  modalStackManager,
  queueTask,
} from '../../../utils/visuals/modalStack.ts';
import {
  addModalLayer,
  removeModalLayer,
  setModalCovers,
} from '../../../utils/visuals/modalCover.ts';
import type { AnimationEvent, MouseEvent, ReactNode } from 'react';
import type { ModalId } from '../../../utils/visuals/modalStack.ts';

interface ModalShellProps {
  isOpen: boolean;
  isClosing?: boolean;
  children: ReactNode;
  overlayClassName?: string;
  contentClassName?: string;
  onClose?: (() => void) | null;
  closeOnEscape?: boolean;
  closeOnOverlayClick?: boolean;
  fullHeight?: boolean;
  allowBackdropBlur?: boolean;
  /** Called once per opening, when the entrance has finished and the sheet is opaque. */
  onEntered?: () => void;
}

type EnterPhase = 'prepare' | 'entering' | 'entered';

// ============================================================================
// MODAL STACK MANAGER - Tracks all open modals with stable ordering
// ============================================================================

// The singleton lives in `utils/visuals/modalStack.ts` (lane allocation,
// backdrop opacity math and the hardware-back dismissal), so all of it stays
// unit-testable without a DOM and the orchestrator can reach it too.

// ============================================================================
// BODY SCROLL LOCK MANAGER - Reference counted scroll lock
// ============================================================================

class BodyScrollLockManager {
  declare private lockCount: number;
  declare private originalStyles: Pick<
    CSSStyleDeclaration,
    'overflow' | 'paddingRight'
  > | null;

  constructor() {
    this.lockCount = 0;
    this.originalStyles = null;
  }

  lock() {
    if (typeof document === 'undefined') return;

    this.lockCount++;

    if (this.lockCount === 1) {
      const body = document.body;
      const scrollBarWidth =
        window.innerWidth - document.documentElement.clientWidth;

      // Store original styles
      this.originalStyles = {
        overflow: body.style.overflow,
        paddingRight: body.style.paddingRight,
      };

      // Apply lock
      body.style.overflow = 'hidden';
      if (scrollBarWidth > 0) {
        body.style.paddingRight = `${scrollBarWidth}px`;
      }
    }
  }

  unlock() {
    if (typeof document === 'undefined') return;

    this.lockCount = Math.max(0, this.lockCount - 1);

    if (this.lockCount === 0 && this.originalStyles) {
      const body = document.body;
      body.style.overflow = this.originalStyles.overflow;
      body.style.paddingRight = this.originalStyles.paddingRight;
      this.originalStyles = null;
    }
  }

  cleanup() {
    if (typeof document === 'undefined') return;
    if (this.lockCount > 0 && this.originalStyles) {
      const body = document.body;
      body.style.overflow = this.originalStyles.overflow;
      body.style.paddingRight = this.originalStyles.paddingRight;
      this.originalStyles = null;
      this.lockCount = 0;
    }
  }
}

// Singleton instance
const scrollLockManager = new BodyScrollLockManager();

// Backstop if `animationend` never fires. It must stay far above the 200ms
// entrance: it counts from the React commit, and a busy phone can paint the first
// frame of a heavy sheet hundreds of milliseconds later. A short timer removes
// the animation before it has played, so the sheet just appears.
const MODAL_ENTER_SETTLE_FALLBACK_MS = 1000;

// The class every fullscreen sheet has, always with an opaque background.
const FULLSCREEN_CLASS = /(^|\s)w-screen h-screen(\s|$)/;

// ============================================================================
// MODAL SHELL COMPONENT
// ============================================================================

export const ModalShell = ({
  isOpen,
  isClosing = false,
  children,
  overlayClassName = '',
  contentClassName = '',
  onClose = null,
  closeOnEscape = true,
  closeOnOverlayClick = true,
  fullHeight = false,
  allowBackdropBlur = false,
  onEntered,
}: ModalShellProps) => {
  const motionMode = useMotionMode();
  const isMotionOff = motionMode === 'off';
  // Reduced / off motion (the Animations preference) keeps the keyboard change instant.
  const reduceMotion = motionMode !== 'full';

  const modalIdRef = useRef<ModalId | null>(null);
  const zIndexRef = useRef(BASE_Z_INDEX);
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [isTopmost, setIsTopmost] = useState(false);
  const [stackDepth, setStackDepth] = useState(0);
  const [enterPhase, setEnterPhase] = useState<EnterPhase>('prepare');
  const hasRegisteredRef = useRef(false);
  const isNative = Capacitor.isNativePlatform();
  const shouldFullHeight = fullHeight && isNative;
  const sanitizedOverlayClassName = overlayClassName
    .split(/\s+/)
    .filter(Boolean)
    .filter((className) => !/^!?bg-/.test(className))
    .join(' ');

  // The latest `onClose` / `closeOnEscape` / `isMotionOff`, readable by
  // handlers/effects without re-registering or re-triggering entrance.
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  const isMotionOffRef = useRef(isMotionOff);
  const onEnteredRef = useRef(onEntered);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;
    isMotionOffRef.current = isMotionOff;
    onEnteredRef.current = onEntered;
  });

  // Two-frame entrance handshake so Frame 1 completes mount, layout, forced
  // reflows, and initial texture upload invisibly at `prepare`, then Frame 2
  // starts the entrance animation and backdrop fade cleanly from t = 0.
  const shouldEnter = isOpen && !isClosing;
  useLayoutEffect(() => {
    if (!shouldEnter) {
      setEnterPhase('prepare');
      return undefined;
    }

    if (isMotionOffRef.current) {
      setEnterPhase('entered');
      return undefined;
    }

    setEnterPhase('prepare');

    if (
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      setEnterPhase('entering');
      return undefined;
    }

    let raf1: number | null = null;
    let raf2: number | null = null;
    raf1 = window.requestAnimationFrame(() => {
      raf1 = null;
      raf2 = window.requestAnimationFrame(() => {
        raf2 = null;
        setEnterPhase('entering');
      });
    });

    return () => {
      if (raf1 !== null) {
        window.cancelAnimationFrame(raf1);
      }
      if (raf2 !== null) {
        window.cancelAnimationFrame(raf2);
      }
    };
  }, [shouldEnter]);

  const effectiveEnterPhase = isMotionOff ? 'entered' : enterPhase;

  // Fallback timer so `'entering'` always settles to `'entered'` (releasing
  // `will-change`) even if `animationend` does not fire.
  useEffect(() => {
    if (effectiveEnterPhase !== 'entering' || isClosing) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setEnterPhase('entered');
    }, MODAL_ENTER_SETTLE_FALLBACK_MS);

    return () => window.clearTimeout(timer);
  }, [effectiveEnterPhase, isClosing]);

  const hasEntered = shouldEnter && effectiveEnterPhase === 'entered';
  useEffect(() => {
    if (hasEntered) {
      onEnteredRef.current?.();
    }
  }, [hasEntered]);

  const handleContentAnimationEnd = useCallback(
    (e: AnimationEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget && !isClosing) {
        setEnterPhase((prev) => (prev === 'entering' ? 'entered' : prev));
      }
    },
    [isClosing]
  );

  // Register modal on open / unregister on close (useLayoutEffect for synchronous execution)
  useLayoutEffect(() => {
    if (!isOpen || hasRegisteredRef.current) return;

    const { id, zIndex } = modalStackManager.register(false);
    modalIdRef.current = id;
    zIndexRef.current = zIndex;
    hasRegisteredRef.current = true;

    // Android hardware back dismisses the topmost modal exactly like Escape
    // (see `ModalStackManager.closeTopmost`), whatever level it lives at. A modal
    // that opts out of Escape is not dismissed by back either - the press is
    // still consumed so it cannot fall through and close its parent.
    modalStackManager.setCloseHandler(id, () => {
      if (!closeOnEscapeRef.current) return true;
      const handleClose = onCloseRef.current;
      if (typeof handleClose !== 'function') return false;
      handleClose();
      return true;
    });
    queueTask(() => {
      if (modalIdRef.current === id) {
        setStackDepth(modalStackManager.getDepth(id));
      }
    });

    const overlayNode = overlayRef.current;
    if (overlayNode) {
      overlayNode.style.zIndex = String(zIndex);
      addModalLayer(id, overlayNode, zIndex);
    }

    // Lock scroll
    scrollLockManager.lock();

    return () => {
      if (modalIdRef.current !== null) {
        modalStackManager.unregister(modalIdRef.current);
        removeModalLayer(modalIdRef.current);
        modalIdRef.current = null;
        hasRegisteredRef.current = false;
      }

      scrollLockManager.unlock();
    };
  }, [isOpen]);

  // Handle isClosing state changes
  useLayoutEffect(() => {
    if (modalIdRef.current !== null) {
      modalStackManager.setClosing(modalIdRef.current, isClosing);
    }
  }, [isClosing]);

  // A fullscreen sheet at rest hides all below it, so that is not drawn. This ends
  // in the commit that starts the exit, before it can show.
  const coversScreen = hasEntered && FULLSCREEN_CLASS.test(contentClassName);
  useLayoutEffect(() => {
    if (modalIdRef.current !== null) {
      setModalCovers(modalIdRef.current, coversScreen);
    }
  }, [coversScreen]);

  // Subscribe to stack changes for topmost calculation
  useEffect(() => {
    if (!isOpen) {
      setIsTopmost(false);
      setStackDepth(0);
      return undefined;
    }

    const updateStackState = () => {
      const myId = modalIdRef.current;
      if (myId === null) return;

      const { id: topId } = modalStackManager.getTopModal();
      setIsTopmost(myId === topId);
      setStackDepth(modalStackManager.getDepth(myId));
    };

    // Initial calculation
    updateStackState();

    // Subscribe to changes
    return modalStackManager.subscribe(updateStackState);
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    if (!isOpen || !closeOnEscape || !onClose) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTopmost && !isClosing) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape, true);
    return () => document.removeEventListener('keydown', handleEscape, true);
  }, [isOpen, closeOnEscape, onClose, isTopmost, isClosing]);

  // Focus trap
  useEffect(() => {
    if (!isOpen || !contentRef.current || !isTopmost) return;

    const focusableSelector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

    const getFocusableElements = () => {
      return (
        contentRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ||
        []
      );
    };

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !isTopmost) return;

      const focusableElements = getFocusableElements();
      if (focusableElements.length === 0) return;

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          lastElement?.focus();
          e.preventDefault();
        }
      } else {
        if (document.activeElement === lastElement) {
          firstElement?.focus();
          e.preventDefault();
        }
      }
    };

    document.addEventListener('keydown', handleTab);
    return () => document.removeEventListener('keydown', handleTab);
  }, [isOpen, isTopmost]);

  // Handle overlay click
  const handleOverlayClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (
        closeOnOverlayClick &&
        onClose &&
        isTopmost &&
        !isClosing &&
        e.target === e.currentTarget
      ) {
        onClose();
      }
    },
    [closeOnOverlayClick, onClose, isTopmost, isClosing]
  );

  /*
    Keyboard behaviour is owned by the platform + CSS, never by JS height writes.

    On Android the manifest's `adjustResize` makes the layout viewport the visible
    band, so everything below is inert there. On iOS the keyboard overlays a
    full-height WebView (`resize: "none"`), so the covered height arrives as
    `--keyboard-inset` (hooks/useKeyboardVisible.ts) and is applied as *padding* on
    the centering wrapper plus a `min()` cap on the content — never as a measured
    `height` write, which is what used to make the backdrop stop covering the
    screen (app content showing through below the modal) and leave the modal's
    lower half behind the keyboard.
  */

  // Android resizes the window for the keyboard, which snaps a centred modal to its
  // new centre in one frame; glide it there instead (see the hook for why this is
  // an animation of the result, not a change to the layout contract above).
  useKeyboardGlide({ enabled: isOpen && !shouldFullHeight, contentRef });

  // Early return if not open
  if (!isOpen || typeof document === 'undefined') return null;

  const layerOpacity = calculateLayerOpacity(stackDepth);
  const backdropOpacity =
    !isClosing && effectiveEnterPhase !== 'prepare' ? layerOpacity : 0;

  // Keyboard-aware sizing for the *centered* overlays. On Android `adjustResize`
  // already ends the layout viewport at the keyboard, so `--keyboard-inset` is 0
  // and both values below reduce to today's resting behaviour (`p-4` gutter,
  // `90dvh` cap). On iOS the keyboard overlays the WebView, so the inset shortens
  // the centering band *and* caps the content to what is left of it — otherwise a
  // tall modal would overflow the band symmetrically (clipped at the top) with its
  // action row behind the keyboard. Never a measured `height` write.
  const centeredOverlayPadding = shouldFullHeight
    ? undefined
    : 'max(calc(var(--spacing) * 4), var(--keyboard-inset, 0px))';
  const centeredContentMaxHeight = shouldFullHeight
    ? undefined
    : 'min(90dvh, calc(100dvh - var(--keyboard-inset, 0px) - var(--spacing) * 8))';

  // iOS delivers the keyboard as `--keyboard-inset`, which changes the two values
  // above instantly; transition them so the centred sheet glides to its new band
  // instead of snapping (Android's window resize is smoothed by `useKeyboardGlide`
  // above). Reduced motion keeps the instant behaviour.
  const smoothKeyboardChanges = !shouldFullHeight && !reduceMotion;
  const keyboardTransition = (property: string) =>
    `${property} ${KEYBOARD_GLIDE_MS}ms ${KEYBOARD_GLIDE_EASING}`;

  const overlay = (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      style={{
        // `isolation: isolate` forms a CSS Backdrop Root that blocks child
        // `backdrop-filter: blur(...)` from sampling the page beneath the
        // modal; glass popovers opt out via `allowBackdropBlur`.
        isolation: allowBackdropBlur ? undefined : 'isolate',
        transition: smoothKeyboardChanges
          ? keyboardTransition('padding-bottom')
          : undefined,
        paddingBottom: centeredOverlayPadding,
      }}
      className={`${sanitizedOverlayClassName} modal-overlay-wrapper fixed inset-0 mt-0! bg-transparent flex justify-center ${
        shouldFullHeight ? 'items-stretch p-0' : 'items-center p-4'
      }`}
      onClick={handleOverlayClick}
    >
      <div
        ref={contentRef}
        data-modal-phase={effectiveEnterPhase}
        onAnimationEnd={handleContentAnimationEnd}
        className={`modal-content relative ${
          allowBackdropBlur
            ? 'overflow-visible'
            : 'bg-surface overflow-y-auto scrollbar-thin scrollbar-thumb-[rgb(var(--border)/0.7)] scrollbar-track-[rgb(var(--surface)/1)]'
        } ${isClosing ? 'closing' : ''} ${
          shouldFullHeight
            ? 'h-full w-full rounded-none border-0'
            : allowBackdropBlur
              ? 'max-h-[90dvh]'
              : 'max-h-[90dvh] rounded-2xl border border-border/60 shadow-2xl'
        } ${contentClassName}`}
        // No `pointer-events` toggle for covered modals: every wrapper is
        // `fixed inset-0` and stacked in opening order, so the one above already
        // takes the taps. The property is inherited, so flipping it here restyled
        // the whole covered sheet as the next modal animated in.
        style={{
          maxHeight: centeredContentMaxHeight,
          transition: smoothKeyboardChanges
            ? keyboardTransition('max-height')
            : undefined,
        }}
      >
        {children}
      </div>
      {/* The backdrop is its own layer so that it fades with `opacity`, on the
          compositor. Fading the wrapper's `background-color` repainted the whole
          screen on every frame of the entrance. `-z-1` keeps it behind the sheet
          inside the wrapper's stacking context. */}
      <div
        aria-hidden="true"
        data-modal-backdrop
        className="absolute inset-0 -z-1 pointer-events-none"
        style={{
          backgroundColor: 'rgb(var(--overlay-base))',
          opacity: backdropOpacity,
          transition: `opacity ${OVERLAY_FADE_MS}ms ease-out`,
        }}
      />
    </div>
  );

  return createPortal(overlay, document.body);
};

// ============================================================================
// CLEANUP ON MODULE UNLOAD (for HMR/Fast Refresh)
// ============================================================================

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    scrollLockManager.cleanup();
  });
}
