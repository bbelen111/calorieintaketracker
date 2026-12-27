import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActivityHeaderActions } from './ActivityHeaderActions';

describe('ActivityHeaderActions', () => {
  it('exposes only the buttons for the current state while both stay mounted', async () => {
    const user = userEvent.setup();
    const handlers = {
      onBack: vi.fn(),
      onOpenSettings: vi.fn(),
      onOpenCalendar: vi.fn(),
    };
    const { rerender } = render(
      <ActivityHeaderActions isHubOpen={false} {...handlers} />
    );
    const order = screen.getByRole('button', {
      name: 'Customize Activity order',
    });
    await user.click(order);
    await user.click(
      screen.getByRole('button', { name: 'Open Activity Calendar' })
    );
    expect(handlers.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenCalendar).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', { name: 'Back to Activity' })
    ).toBeNull();

    rerender(<ActivityHeaderActions isHubOpen {...handlers} />);
    expect(order).toBeInTheDocument();
    expect(order.closest('[inert]')).not.toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    const back = screen.getByRole('button', { name: 'Back to Activity' });
    expect(back).not.toHaveAttribute('inert');
    await user.click(back);
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
  });
});
