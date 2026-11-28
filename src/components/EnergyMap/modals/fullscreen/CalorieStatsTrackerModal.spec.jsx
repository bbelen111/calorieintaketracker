import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CalorieStatsTrackerModal } from './CalorieStatsTrackerModal';

describe('CalorieStatsTrackerModal', () => {
  it('renders nothing while closed', () => {
    render(
      <CalorieStatsTrackerModal
        isOpen={false}
        isClosing={false}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders the fullscreen placeholder header and body when open', () => {
    render(
      <CalorieStatsTrackerModal isOpen isClosing={false} onClose={vi.fn()} />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Calorie Stats' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Coming soon' })
    ).toBeInTheDocument();
  });

  it('calls onClose from the back button and Escape key', () => {
    const onClose = vi.fn();
    render(
      <CalorieStatsTrackerModal isOpen isClosing={false} onClose={onClose} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
