import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CardioTypeListModal } from './CardioTypeListModal';
import { TrainingTypeListModal } from './TrainingTypeListModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';

const INITIAL_STORE = useEnergyMapStore.getState();
const HINT = 'Hold a type to pin it to the top';

describe.each([
  [
    'CardioTypeListModal',
    CardioTypeListModal,
    'cardioTypes',
    'pinnedCardioTypes',
  ],
  [
    'TrainingTypeListModal',
    TrainingTypeListModal,
    'trainingTypes',
    'pinnedTrainingTypes',
  ],
] as const)('%s', (name, Modal, catalogKey, pinnedKey) => {
  let types: [string, { label: string }][];

  beforeEach(() => {
    vi.useFakeTimers();
    useEnergyMapStore.setState(INITIAL_STORE);
    types = Object.entries(useEnergyMapStore.getState()[catalogKey]);
  });
  afterEach(() => vi.useRealTimers());

  const renderModal = () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <Modal
        isOpen
        isClosing={false}
        selectedType={types[0][0]}
        onSelect={onSelect}
        onClose={onClose}
      />
    );
    return { onSelect, onClose };
  };
  const row = (label: string) =>
    screen.getByText(label).closest('[role=listitem]');

  it('marks a tapped type and applies it only on Save', () => {
    const { onSelect } = renderModal();
    const [key, { label }] = types[1];
    fireEvent.click(row(label)!);

    expect(onSelect).not.toHaveBeenCalled();
    expect(row(label)).toHaveAttribute('aria-current', 'true');
    expect(row(types[0][1].label)).toHaveAttribute('aria-current', 'false');

    // Still named once a search hides its row
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } });
    expect(screen.getByText(`Selected: ${label}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(key);
  });

  it('drops the tapped type on Cancel', () => {
    const { onSelect, onClose } = renderModal();
    fireEvent.click(row(types[1][1].label)!);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows the pin hint once, and holding a type pins without choosing it', () => {
    renderModal();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    expect(useEnergyMapStore.getState().userData.hasSeenTypePinHint).toBe(true);

    const [key, { label }] = types[1];
    fireEvent.pointerDown(row(label)!);
    act(() => vi.advanceTimersByTime(700));
    fireEvent.pointerUp(row(label)!);
    fireEvent.click(row(label)!);

    expect(useEnergyMapStore.getState()[pinnedKey]).toContain(key);
    expect(row(label)).toHaveAttribute('aria-current', 'false');
  });

  it('does not show the pin hint again', () => {
    useEnergyMapStore.getState().markTypePinHintSeen();
    renderModal();
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
