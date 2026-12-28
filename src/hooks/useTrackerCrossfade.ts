import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnimatedModal } from './useAnimatedModal.ts';

type Tracker = 'weight' | 'bodyFat';
type TrackerModal = Pick<
  AnimatedModal,
  'isOpen' | 'isClosing' | 'open' | 'requestClose' | 'forceClose'
>;
type Preload = () => unknown;

interface TrackerCrossfadeOptions {
  weightModal: TrackerModal;
  bodyFatModal: TrackerModal;
  preloadWeight: Preload;
  preloadBodyFat: Preload;
  onOpenWeight?: () => void;
  onOpenBodyFat?: () => void;
}

interface TrackerSwitch {
  target: Tracker;
  targetModal: TrackerModal;
  source: TrackerModal;
  preload: Preload;
  openTarget: () => void;
}

// Weight <-> Body Fat switch: the outgoing tracker is unmounted when the incoming
// one reports `onEntered`, i.e. once it is covered. This timer only matters if that
// never comes. It must outlast ModalShell's own 1000ms entrance backstop.
export const TRACKER_SWITCH_BACKSTOP_MS = 1500;

export const useTrackerCrossfade = ({
  weightModal,
  bodyFatModal,
  preloadWeight,
  preloadBodyFat,
  onOpenWeight,
  onOpenBodyFat,
}: TrackerCrossfadeOptions) => {
  // A crossfade that is playing: `source` is mounted under the fading `target`.
  const pendingSwitchRef = useRef<{
    target: Tracker;
    source: TrackerModal;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const trackerSwitchIdRef = useRef(0);
  // Per-tracker fade flag for Weight <-> Body Fat switches. Tracked
  // independently (never as a single active target) so switching away from a
  // crossfaded tracker never drops its `modal-content-fade` class while it is
  // still mounted underneath (which would re-trigger `.modal-content`'s
  // slide-up animation from opacity 0).
  const [fadeIn, setFadeIn] = useState<Record<Tracker, boolean>>({
    weight: false,
    bodyFat: false,
  });

  const { open: showWeightModal, requestClose: hideWeightModal } = weightModal;
  const { open: showBodyFatModal, requestClose: hideBodyFatModal } =
    bodyFatModal;

  const openWeight = useCallback(() => {
    onOpenWeight?.();
    setFadeIn((prev) => (prev.weight ? { ...prev, weight: false } : prev));
    showWeightModal();
  }, [onOpenWeight, showWeightModal]);

  const openBodyFat = useCallback(() => {
    onOpenBodyFat?.();
    setFadeIn((prev) => (prev.bodyFat ? { ...prev, bodyFat: false } : prev));
    showBodyFatModal();
  }, [onOpenBodyFat, showBodyFatModal]);

  // Ends the crossfade in progress and returns the tracker it left underneath.
  const takePendingSource = useCallback(() => {
    const pending = pendingSwitchRef.current;
    if (!pending) return null;
    clearTimeout(pending.timer);
    pendingSwitchRef.current = null;
    return pending.source;
  }, []);

  const handleEntered = useCallback(
    (tracker: Tracker) => {
      if (pendingSwitchRef.current?.target === tracker) {
        takePendingSource()?.forceClose();
      }
    },
    [takePendingSource]
  );
  const handleWeightEntered = useCallback(
    () => handleEntered('weight'),
    [handleEntered]
  );
  const handleBodyFatEntered = useCallback(
    () => handleEntered('bodyFat'),
    [handleEntered]
  );

  // Closing mid-crossfade closes both trackers: the incoming one will never
  // report `onEntered`, and the user is leaving, not going back to the other.
  const closeWeight = useCallback(() => {
    trackerSwitchIdRef.current += 1;
    takePendingSource()?.requestClose();
    hideWeightModal();
  }, [hideWeightModal, takePendingSource]);

  const closeBodyFat = useCallback(() => {
    trackerSwitchIdRef.current += 1;
    takePendingSource()?.requestClose();
    hideBodyFatModal();
  }, [hideBodyFatModal, takePendingSource]);

  // Weight <-> Body Fat switch is a crossfade, not close-then-open: the target
  // fades in (`modal-content-fade`) on top of the source, which stays fully
  // opaque underneath and is only unmounted once the target covers it, so the
  // app never shows through between the two. The source is force-closed on
  // purpose: it is entirely hidden by then, so there is no exit animation to cut.
  const runTrackerSwitch = useCallback(
    ({ target, targetModal, source, preload, openTarget }: TrackerSwitch) => {
      // Ignore re-entrant taps while a crossfade is already playing or if the
      // target is still mounted underneath: canceling the pending unmount would
      // leave the target trapped below the source's z-index lane.
      if (
        pendingSwitchRef.current !== null ||
        !source.isOpen ||
        source.isClosing ||
        targetModal.isOpen ||
        targetModal.isClosing
      ) {
        return;
      }
      const switchId = ++trackerSwitchIdRef.current;
      // The target's lazy chunk may not be loaded yet; wait for it so the fade
      // starts the moment the modal mounts instead of racing the unmount timer.
      Promise.resolve(preload())
        .catch(() => {})
        .then(() => {
          if (trackerSwitchIdRef.current !== switchId) return;
          // Flag after the opener: the plain opener clears only `target`'s flag,
          // and in the same batch setting `target: true` wins without touching
          // the outgoing source's flag.
          openTarget();
          setFadeIn((prev) =>
            prev[target] ? prev : { ...prev, [target]: true }
          );
          pendingSwitchRef.current = {
            target,
            source,
            timer: setTimeout(() => {
              takePendingSource()?.forceClose();
            }, TRACKER_SWITCH_BACKSTOP_MS),
          };
        });
    },
    [takePendingSource]
  );

  const switchToBodyFat = useCallback(() => {
    runTrackerSwitch({
      target: 'bodyFat',
      targetModal: bodyFatModal,
      source: weightModal,
      preload: preloadBodyFat,
      openTarget: openBodyFat,
    });
  }, [
    bodyFatModal,
    openBodyFat,
    preloadBodyFat,
    runTrackerSwitch,
    weightModal,
  ]);

  const switchToWeight = useCallback(() => {
    runTrackerSwitch({
      target: 'weight',
      targetModal: weightModal,
      source: bodyFatModal,
      preload: preloadWeight,
      openTarget: openWeight,
    });
  }, [bodyFatModal, openWeight, preloadWeight, runTrackerSwitch, weightModal]);

  useEffect(
    () => () => {
      trackerSwitchIdRef.current += 1;
      takePendingSource();
    },
    [takePendingSource]
  );

  return {
    fadeIn,
    openWeight,
    openBodyFat,
    closeWeight,
    closeBodyFat,
    handleWeightEntered,
    handleBodyFatEntered,
    switchToBodyFat,
    switchToWeight,
  };
};
