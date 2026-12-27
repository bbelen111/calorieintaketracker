import { useCallback, useEffect, useState } from 'react';

interface OneTimeHintOptions {
  canShow: boolean;
  hasSeen: boolean;
  onSeen?: () => void;
}

const HINT_DURATION_MS = 5000;

/**
 * A helper shown once, ever: it appears the first time `canShow` is true, is
 * recorded as seen right away (`onSeen` persists it), and goes after a few
 * seconds or on `dismiss()`. The local latch covers the render before the
 * persisted flag lands.
 */
export const useOneTimeHint = ({
  canShow,
  hasSeen,
  onSeen,
}: OneTimeHintOptions) => {
  const [hasShown, setHasShown] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  if (canShow && !hasSeen && !hasShown) {
    setHasShown(true);
    setIsVisible(true);
  }

  useEffect(() => {
    if (!isVisible) return undefined;
    onSeen?.();
    const timer = setTimeout(() => setIsVisible(false), HINT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [isVisible, onSeen]);

  const dismiss = useCallback(() => setIsVisible(false), []);

  return { isVisible: isVisible && canShow, dismiss };
};
