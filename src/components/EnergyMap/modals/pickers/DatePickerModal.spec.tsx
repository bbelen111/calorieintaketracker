import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DatePickerModal } from './DatePickerModal';

describe('DatePickerModal', () => {
  it('behaves identically to plain mode when markedDates is omitted', () => {
    const onSelect = vi.fn();
    render(
      <DatePickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedDate="2026-03-10"
        onSelect={onSelect}
      />
    );

    expect(screen.queryByText(/logged in/)).toBeNull();
    expect(screen.queryByText('Empty')).toBeNull();
    expect(screen.queryByText(/already has an entry/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '2026-03-08' }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-08');
  });

  it('shows monthly logged count, dots, legend, and selects marked days immediately', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const markedDates = new Map([
      ['2026-03-05', '74.2 kg'],
      ['2026-03-09', '74.0 kg'],
    ]);

    render(
      <DatePickerModal
        isOpen
        isClosing={false}
        onClose={onClose}
        selectedDate="2026-03-10"
        onSelect={onSelect}
        markedDates={markedDates}
      />
    );

    expect(screen.getByText('2 logged in Mar')).toBeInTheDocument();
    expect(screen.getByText('Logged')).toBeInTheDocument();
    expect(screen.getByText('Selected')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
    expect(screen.queryByText('Edit existing')).toBeNull();
    expect(screen.queryByText('Pick anyway')).toBeNull();

    // Tapping an open date selects immediately
    fireEvent.click(screen.getByRole('button', { name: '2026-03-08' }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-08');

    // Marked days are no longer gated by a conflict prompt — they select directly
    fireEvent.click(
      screen.getByRole('button', { name: '2026-03-05 (logged)' })
    );
    expect(onSelect).toHaveBeenCalledWith('2026-03-05');
  });
});
