import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FoodPortionModal } from './FoodPortionModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { getDefaultEnergyMapData } from '../../../../utils/data/storage.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../../../constants/units/units.ts';
import type { UnitPreferences } from '../../../../types/userData.ts';

const setUnits = (overrides: Partial<UnitPreferences>) =>
  act(() => {
    useEnergyMapStore.setState({
      userData: {
        ...getDefaultEnergyMapData(),
        unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, ...overrides },
      },
    });
  });

const settle = () =>
  act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });

const FOOD = {
  id: 'usda_rice',
  name: 'Rice',
  category: 'carbs',
  per100g: {
    calories: 130,
    protein: 2.7,
    carbs: 28,
    fats: 0.3,
    fiber: null,
    sodium: null,
    saturatedFats: null,
    sugars: null,
  },
  portions: [{ id: 'cup', label: '1 cup', grams: 158 }],
};

const renderModal = (props = {}) =>
  render(
    <FoodPortionModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      selectedFood={FOOD}
      {...props}
    />
  );

describe('FoodPortionModal', () => {
  it('logs by default: Log entry, Log & exit and favourite are offered', async () => {
    const user = userEvent.setup();
    const onAddFood = vi.fn();
    renderModal({ onAddFood, onSaveAsFavourite: vi.fn() });

    expect(
      screen.getByRole('button', { name: /log & exit/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /save as favourite/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^log entry$/i }));

    expect(onAddFood).toHaveBeenCalledTimes(1);
    expect(onAddFood.mock.calls[0][0]).toMatchObject({
      foodId: 'usda_rice',
      category: 'carbs',
      grams: 100,
      calories: 130,
    });
  });

  it('editing offers Save entry only and saves without closing the search modal', async () => {
    const user = userEvent.setup();
    const onAddFood = vi.fn();
    renderModal({ isEditing: true, onAddFood, onSaveAsFavourite: vi.fn() });

    expect(
      screen.getByRole('button', { name: /^save entry$/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /save & exit/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /log & exit/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /favourite/i })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^save entry$/i }));

    expect(onAddFood).toHaveBeenCalledTimes(1);
    expect(onAddFood).toHaveBeenCalledWith(
      expect.objectContaining({
        foodId: 'usda_rice',
        category: 'carbs',
        grams: 100,
        calories: 130,
      }),
      { closePortionModal: true, closeSearchModal: false }
    );
  });

  describe('ingredient mode', () => {
    it('replaces the logging actions with a single confirm button', () => {
      renderModal({
        ingredientMode: true,
        onConfirmIngredient: vi.fn(),
        onAddFood: vi.fn(),
        onSaveAsFavourite: vi.fn(),
      });

      expect(
        screen.getByRole('button', { name: /^add to recipe$/i })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /log entry/i })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /log & exit/i })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /favourite/i })
      ).not.toBeInTheDocument();
    });

    it('honours a custom confirm label', () => {
      renderModal({
        ingredientMode: true,
        confirmLabel: 'Use this amount',
        onConfirmIngredient: vi.fn(),
      });

      expect(
        screen.getByRole('button', { name: /^use this amount$/i })
      ).toBeInTheDocument();
    });

    it('returns the food and grams without logging anything', async () => {
      const user = userEvent.setup();
      const onConfirmIngredient = vi.fn();
      const onAddFood = vi.fn();
      renderModal({
        ingredientMode: true,
        initialGrams: 250,
        onConfirmIngredient,
        onAddFood,
      });

      await user.click(
        screen.getByRole('button', { name: /^add to recipe$/i })
      );

      expect(onAddFood).not.toHaveBeenCalled();
      expect(onConfirmIngredient).toHaveBeenCalledTimes(1);
      expect(onConfirmIngredient).toHaveBeenCalledWith({
        food: FOOD,
        grams: 250,
        portionLabel: null,
      });
    });
  });

  describe('entries above 1000g', () => {
    afterEach(() => {
      setUnits(DEFAULT_UNIT_PREFERENCES);
    });

    it('preserves initialGrams above 1000g when confirming without changing the picker', async () => {
      const user = userEvent.setup();
      const onAddFood = vi.fn();
      renderModal({
        isEditing: true,
        initialGrams: 1500,
        onAddFood,
      });
      await settle();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));

      expect(onAddFood).toHaveBeenCalledTimes(1);
      expect(onAddFood.mock.calls[0][0]).toMatchObject({
        grams: 1500,
        calories: 1950,
      });
    });

    it('preserves a custom portion total of 1500g when reopened for edit', async () => {
      const user = userEvent.setup();
      const onLogFood = vi.fn();
      const foodWithLargePortion = {
        ...FOOD,
        portions: [{ id: 'bowl', label: '1 bowl', grams: 150 }],
      };

      const { unmount } = renderModal({
        selectedFood: foodWithLargePortion,
        onAddFood: onLogFood,
      });
      await settle();

      await user.click(screen.getByRole('button', { name: /grammes/i }));
      await user.click(screen.getByRole('option', { name: /1 bowl/i }));
      fireEvent.click(screen.getByText('10'));
      await settle();

      await user.click(screen.getByRole('button', { name: /^log entry$/i }));
      expect(onLogFood).toHaveBeenCalledTimes(1);
      const loggedGrams = onLogFood.mock.calls[0][0].grams;
      expect(loggedGrams).toBe(1500);
      unmount();

      const onSaveFood = vi.fn();
      renderModal({
        selectedFood: foodWithLargePortion,
        isEditing: true,
        initialGrams: loggedGrams,
        onAddFood: onSaveFood,
      });
      await settle();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));

      expect(onSaveFood).toHaveBeenCalledTimes(1);
      expect(onSaveFood.mock.calls[0][0]).toMatchObject({
        grams: 1500,
        calories: 1950,
      });
    });

    it('preserves and edits initialGrams above 1000g in ounces mode', async () => {
      setUnits({ foodWeight: 'oz' });
      const user = userEvent.setup();
      const onAddFood = vi.fn();
      renderModal({
        isEditing: true,
        initialGrams: 1500,
        onAddFood,
      });
      await settle();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));
      expect(onAddFood.mock.calls[0][0].grams).toBe(1500);

      fireEvent.click(screen.getByText('51'));
      await settle();
      await user.click(screen.getByRole('button', { name: /^save entry$/i }));
      expect(onAddFood.mock.calls[1][0].grams).toBe(1471.3);
    });

    it('caps extended initialGrams at 10000g', async () => {
      const user = userEvent.setup();
      const onAddFood = vi.fn();
      renderModal({
        isEditing: true,
        initialGrams: 12000,
        onAddFood,
      });
      await settle();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));

      expect(onAddFood).toHaveBeenCalledTimes(1);
      expect(onAddFood.mock.calls[0][0].grams).toBe(10000);
    });

    it('renders a bounded virtual window when initialGrams is 10000g', async () => {
      const user = userEvent.setup();
      const onAddFood = vi.fn();
      renderModal({
        isEditing: true,
        initialGrams: 10000,
        onAddFood,
      });
      await settle();

      const wheelRows = document.querySelectorAll('[data-value]');
      // Whole wheel should be virtualized (<< 10000 rows), plus 10 decimal rows.
      const wholeRows = Array.from(wheelRows).filter((el) =>
        el.closest('.w-\\[220px\\]')
      );
      expect(wholeRows.length).toBeLessThanOrEqual(150);
      expect(
        document.querySelector('.w-\\[220px\\] [data-value="10000"]')
      ).not.toBeNull();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));
      expect(onAddFood.mock.calls[0][0].grams).toBe(10000);
    });

    it('slides the virtualized whole wheel window on scroll and confirms 5000g', async () => {
      const user = userEvent.setup();
      const onAddFood = vi.fn();
      renderModal({
        isEditing: true,
        initialGrams: 10000,
        onAddFood,
      });
      await settle();

      const wholeContainer = document.querySelector(
        '.w-\\[220px\\] .overflow-y-auto'
      ) as HTMLDivElement;
      expect(wholeContainer).not.toBeNull();
      const topSpacer = wholeContainer.firstElementChild as HTMLDivElement;
      Object.defineProperty(wholeContainer, 'clientHeight', {
        configurable: true,
        value: 192,
      });
      Object.defineProperty(topSpacer, 'offsetHeight', {
        configurable: true,
        value: 64,
      });
      Object.defineProperty(wholeContainer, 'scrollTop', {
        configurable: true,
        writable: true,
        value: 4999 * 64,
      });

      fireEvent.scroll(wholeContainer);
      await settle();

      expect(
        document.querySelector('.w-\\[220px\\] [data-value="5000"]')
      ).not.toBeNull();
      expect(
        document.querySelector('.w-\\[220px\\] [data-value="10000"]')
      ).toBeNull();

      await user.click(screen.getByRole('button', { name: /^save entry$/i }));
      expect(onAddFood.mock.calls[0][0].grams).toBe(5000);
    });
  });
});
