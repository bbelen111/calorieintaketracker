import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CardHintAnchor, CardHintFooter } from './CardHint';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference';

const HintSubject = ({ pending }: { pending: boolean }) => (
  <>
    <CardHintAnchor
      show={!pending}
      hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
      size={14}
    />
    <CardHintFooter
      show={pending}
      hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
      className="pt-3"
    >
      <span>Tap for details</span>
    </CardHintFooter>
  </>
);

const queryAnchor = () =>
  document.querySelector(
    `[data-card-hint-anchor="${CARD_HINT_KEYS.ACTIVITY_STEPS}"]`
  );
const queryFooter = () =>
  document.querySelector(
    `[data-card-hint-footer="${CARD_HINT_KEYS.ACTIVITY_STEPS}"]`
  );

afterEach(() => {
  resetMotionMode();
});

describe('CardHint primitives', () => {
  it('shows the footer while pending, then swaps to the anchor instantly with reduced motion', () => {
    setMotionMode('reduced');
    const { rerender } = render(<HintSubject pending />);

    expect(queryFooter()).toHaveTextContent('Tap for details');
    expect(queryAnchor()).toBeNull();

    rerender(<HintSubject pending={false} />);

    expect(queryFooter()).toBeNull();
    expect(queryAnchor()).toBeInTheDocument();
    expect(queryAnchor()).toHaveAttribute('aria-hidden', 'true');
  });

  it('reveals the anchor right away and collapses the footer away under full motion', async () => {
    setMotionMode('full');
    const { rerender } = render(<HintSubject pending />);

    expect(queryFooter()).toHaveTextContent('Tap for details');
    expect(queryAnchor()).toBeNull();

    rerender(<HintSubject pending={false} />);

    expect(queryAnchor()).toBeInTheDocument();
    await waitFor(() => expect(queryFooter()).toBeNull());
  });

  it('shows an already-seen anchor immediately on mount without an entrance wait', () => {
    setMotionMode('full');
    render(<HintSubject pending={false} />);

    expect(queryAnchor()).toBeInTheDocument();
    expect(queryFooter()).toBeNull();
  });
});
