import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BodyFatPicker } from '../forms/BodyFatEntryModal';
import { DailyActivityCustomModal } from '../forms/DailyActivityCustomModal';
import { AgePickerModal } from './AgePickerModal';
import { CaloriesPerHourPickerModal } from './CaloriesPerHourPickerModal';
import { CustomTdeeModifierPickerModal } from './CustomTdeeModifierPickerModal';
import { DurationPickerModal } from './DurationPickerModal';
import { EpocWindowPickerModal } from './EpocWindowPickerModal';
import { FoodPortionModal } from './FoodPortionModal';
import { HeartRatePicker } from './HeartRatePickerModal';
import { HeightPickerModal } from './HeightPickerModal';
import { MetValuePickerModal } from './MetValuePickerModal';
import { NumericValuePickerModal } from './NumericValuePickerModal';
import { StepGoalPickerModal } from './StepGoalPickerModal';
import { TimePickerModal } from './TimePickerModal';
import type { ComponentType } from 'react';
import type { FoodItem } from '../../../../types/food.ts';

type PickerCase = [
  name: string,
  Picker: ComponentType<Record<string, unknown>>,
  props: Record<string, unknown>,
  row: number,
  saved?: unknown,
];

// Every wheel moves to its opening value one frame after it opens. `fireEvent`
// is synchronous, so `tap` lands before that frame.
const tap = (value: number) =>
  fireEvent.click(document.querySelector(`[data-value="${value}"]`)!);

const settle = () =>
  act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });

const open = { isOpen: true, isClosing: false, onCancel: () => {} };

afterEach(() => vi.restoreAllMocks());

describe('a tap before the first frame', () => {
  it.each([
    ['age', AgePickerModal, { value: 30 }, 40, 40],
    ['calories per hour', CaloriesPerHourPickerModal, { value: 300 }, 400, 400],
    ['TDEE modifier', CustomTdeeModifierPickerModal, { value: 0 }, 5, 5],
    ['EPOC window', EpocWindowPickerModal, { value: 6 }, 12, 12],
    ['height', HeightPickerModal, { value: 170 }, 180, 180],
    [
      'MET value',
      MetValuePickerModal,
      { value: 5, min: 1, max: 20, step: 1 },
      8,
      8,
    ],
    [
      'number',
      NumericValuePickerModal,
      { value: 5, min: 1, max: 20, step: 1 },
      8,
      8,
    ],
    ['step goal', StepGoalPickerModal, { value: 8000 }, 12000, 12000],
    // Two or three wheels: the ones left alone keep the opening value.
    ['duration', DurationPickerModal, { minutes: 90 }, 5, 330],
    ['time', TimePickerModal, { value: '14:30' }, 5, '17:30'],
  ] as unknown as PickerCase[])(
    'is kept by the %s picker',
    async (_, Picker, props, row, saved) => {
      const onSave = vi.fn();
      render(<Picker {...open} {...props} onSave={onSave} />);

      tap(row);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: /save/i }));

      expect(onSave).toHaveBeenCalledWith(saved);
    }
  );

  it('is kept by the food portion wheels', async () => {
    const onAddFood = vi.fn();
    render(
      <FoodPortionModal
        isOpen
        isClosing={false}
        onClose={() => {}}
        onAddFood={onAddFood}
        initialGrams={150.5}
        selectedFood={
          {
            id: 'rice',
            name: 'Rice',
            per100g: { calories: 130, protein: 2.7, carbs: 28, fats: 0.3 },
          } as unknown as FoodItem
        }
      />
    );

    tap(200);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^log entry$/i }));

    expect(onAddFood.mock.calls[0][0].grams).toBe(200.5);
  });

  it('keeps the other half of the body fat value', async () => {
    const onChange = vi.fn();
    render(<BodyFatPicker value={15.5} onChange={onChange} />);

    tap(20);
    await settle();

    expect(onChange).toHaveBeenLastCalledWith(20.5);
  });

  // These two keep the tapped number either way; it is the wheel that would
  // move back to the opening value.
  it.each([
    ['heart rate', HeartRatePicker, { value: 120 }, 140],
    [
      'custom activity',
      DailyActivityCustomModal,
      { ...open, dayType: 'training', value: 20 },
      25,
    ],
  ] as unknown as PickerCase[])(
    'is where the %s wheel ends up',
    async (_, Picker, props, row) => {
      const scrollTo = vi.spyOn(window.Element.prototype, 'scrollTo');
      render(<Picker {...props} />);

      tap(row);
      await settle();

      // The opening move is instant and the tap's own is smooth.
      expect(
        scrollTo.mock.calls.map(
          ([target]) => (target as unknown as ScrollToOptions).behavior
        )
      ).toEqual(['instant', 'smooth']);
    }
  );
});
