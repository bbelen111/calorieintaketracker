import { useCallback } from 'react';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { isCardHintKey } from '../constants/onboarding/cardHints.ts';

/**
 * Per-card tap-hint state. Subscribes only to this key's boolean so flipping
 * one hint re-renders just the card that owns it. Read the `cardHintsSeen`
 * slice, not `userData.cardHintsSeen`, which only catches up later.
 *
 * Returns `{ isSeen, markSeen }`. `markSeen` is idempotent and safe to call
 * from a card's activation handler right before its existing opener runs.
 */
export const useCardHint = (hintKey: string) => {
  const validKey = isCardHintKey(hintKey) ? hintKey : null;
  const isSeen = useEnergyMapStore((state) =>
    validKey ? state.cardHintsSeen[validKey] === true : false
  );
  const markCardHintSeen = useEnergyMapStore((state) => state.markCardHintSeen);

  const markSeen = useCallback(() => {
    if (validKey && typeof markCardHintSeen === 'function') {
      markCardHintSeen(validKey);
    }
  }, [markCardHintSeen, validKey]);

  return { isSeen, markSeen };
};
