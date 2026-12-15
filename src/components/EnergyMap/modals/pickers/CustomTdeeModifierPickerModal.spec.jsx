import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CustomTdeeModifierPickerModal } from './CustomTdeeModifierPickerModal';

describe('CustomTdeeModifierPickerModal', () => {
  it('renders percentage options from -25% to +25% and highlights the initial value', () => {
    render(
      <CustomTdeeModifierPickerModal
        isOpen
        isClosing={false}
        value={10}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />
    );

    expect(screen.getByText('Custom TDEE Modifier')).toBeInTheDocument();
    expect(screen.getByText('-25%')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText('+10%')).toHaveClass('scale-110');
    expect(screen.getByText('+25%')).toBeInTheDocument();
  });

  it('saves the selected positive or negative percentage and cancels cleanly', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(
      <CustomTdeeModifierPickerModal
        isOpen
        isClosing={false}
        value={0}
        onCancel={onCancel}
        onSave={onSave}
      />
    );

    await user.click(screen.getByText('-3%'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(-3);

    await user.click(screen.getByText('+10%'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenLastCalledWith(10);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
