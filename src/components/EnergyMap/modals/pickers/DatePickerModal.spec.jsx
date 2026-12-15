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

    fireEvent.click(screen.getByRole('button', { name: '2026-03-08' }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-08');
  });

  it('shows monthly logged count, dots, legend, and conflict prompt when markedDates and onEditExistingDate are passed', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const onEditExistingDate = vi.fn();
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
        onEditExistingDate={onEditExistingDate}
      />
    );

    expect(screen.getByText('2 logged in Mar')).toBeInTheDocument();
    expect(screen.getByText('Logged')).toBeInTheDocument();
    expect(screen.getByText('Selected')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();

    // Tapping an open date selects immediately
    fireEvent.click(screen.getByRole('button', { name: '2026-03-08' }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-08');

    // Tapping a marked date prompts Edit existing vs Pick anyway
    onSelect.mockClear();
    fireEvent.click(
      screen.getByRole('button', { name: '2026-03-05 (logged)' })
    );
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByText('2026-03-05 already has an entry (74.2 kg)')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit existing' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEditExistingDate).toHaveBeenCalledWith('2026-03-05');

    // Tapping again and choosing Pick anyway calls onSelect
    fireEvent.click(
      screen.getByRole('button', { name: '2026-03-09 (logged)' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pick anyway' }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-09');
  });
});
