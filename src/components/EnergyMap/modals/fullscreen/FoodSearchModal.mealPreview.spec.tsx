import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FoodSearchModal } from './FoodSearchModal';

vi.mock('../../../../services/foodSearch', async (importOriginal) => ({
  ...(await importOriginal()),
  searchFoodsLocal: vi.fn(async () => ({ results: [], nextOffset: 0 })),
}));

vi.mock('../../../../services/foodCatalog', () => ({
  getDistinctSubcategories: vi.fn(async () => []),
  searchFoods: vi.fn(async () => []),
  getFoodById: vi.fn(),
  getFoodsByIds: vi.fn(async () => []),
  warmUpFoodCatalog: vi.fn(),
}));

vi.mock('../../../../services/ragChatPipeline', async (importOriginal) => ({
  ...(await importOriginal()),
  runRagChatPipeline: vi.fn(),
}));

vi.mock('../../../../services/ragTelemetry', async (importOriginal) => ({
  ...(await importOriginal()),
  recordRagImplicitFeedback: vi.fn(async () => {}),
}));

vi.mock('../../../../services/openrouter', () => ({
  AI_CHAT_RAG_ENABLED: false,
  MAX_IMAGE_ATTACHMENTS: 3,
  fetchMacrosWithGrounding: vi.fn(),
  sendOpenRouterMessage: vi.fn(),
  sendOpenRouterExtraction: vi.fn(),
  sendOpenRouterPresentation: vi.fn(),
  validateAttachmentFile: vi.fn(() => ({ valid: true })),
  OpenRouterError: class OpenRouterError extends Error {},
}));

const STABLE_EMPTY: never[] = [];

const MEAL_ENTRIES = [
  {
    id: 'entry-1',
    name: 'Chicken Breast',
    grams: 170,
    calories: 287,
    protein: 52,
    carbs: 0,
    fats: 6,
  },
];

describe('FoodSearchModal meal preview delete confirmation', () => {
  it('requires confirmation before deleting a meal entry from the preview drawer', async () => {
    const user = userEvent.setup();
    const onDeleteMealEntry = vi.fn();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectFood={vi.fn()}
        onOpenManualEntry={vi.fn()}
        favourites={STABLE_EMPTY}
        pinnedFoods={STABLE_EMPTY}
        cachedFoods={STABLE_EMPTY}
        selectedMealType="lunch"
        mealNutritionEntries={MEAL_ENTRIES}
        onDeleteMealEntry={onDeleteMealEntry}
      />
    );

    await user.click(screen.getByRole('button', { name: /In meal/i }));
    expect(await screen.findByText('Current Lunch')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete meal entry' }));

    const confirmHeading = await screen.findByRole('heading', {
      name: 'Delete Food Entry',
    });
    const confirmDialog =
      confirmHeading.closest<HTMLElement>('[role="dialog"]');
    expect(
      within(confirmDialog!).getByText(/Remove "Chicken Breast" from Lunch\?/)
    ).toBeInTheDocument();
    expect(onDeleteMealEntry).not.toHaveBeenCalled();

    // Canceling closes the confirmation without deleting
    await user.click(
      within(confirmDialog!).getByRole('button', { name: 'Cancel' })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Delete Food Entry' })
      ).toBeNull()
    );
    expect(onDeleteMealEntry).not.toHaveBeenCalled();

    // Confirming triggers the delete callback
    await user.click(screen.getByRole('button', { name: 'Delete meal entry' }));
    const secondDialog = (
      await screen.findByRole('heading', { name: 'Delete Food Entry' })
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(secondDialog!).getByRole('button', { name: 'Delete' })
    );

    await waitFor(() =>
      expect(onDeleteMealEntry).toHaveBeenCalledWith('lunch', 'entry-1')
    );
  });

  it('shows item counts for each meal type in the dropdown and switches meals', async () => {
    const user = userEvent.setup();
    const onSwitchMealType = vi.fn();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectFood={vi.fn()}
        onOpenManualEntry={vi.fn()}
        favourites={STABLE_EMPTY}
        pinnedFoods={STABLE_EMPTY}
        cachedFoods={STABLE_EMPTY}
        selectedMealType="breakfast"
        mealNutritionEntries={MEAL_ENTRIES}
        mealTypeItemCounts={{
          breakfast: 1,
          morning_snack: 0,
          lunch: 3,
          afternoon_snack: 2,
          dinner: 4,
          evening_snack: 0,
          other: 0,
        }}
        onSwitchMealType={onSwitchMealType}
      />
    );

    const headerGroup = screen.getByRole('group', { name: 'Meal actions' });
    await user.click(
      within(headerGroup).getByRole('button', { name: 'Breakfast' })
    );

    expect(
      await within(headerGroup).findByRole('button', {
        name: 'Breakfast, 1 item',
      })
    ).toBeInTheDocument();
    expect(
      within(headerGroup).getByRole('button', { name: 'Lunch, 3 items' })
    ).toBeInTheDocument();
    expect(
      within(headerGroup).getByRole('button', {
        name: 'Afternoon Snack, 2 items',
      })
    ).toBeInTheDocument();
    expect(
      within(headerGroup).getByRole('button', { name: 'Dinner, 4 items' })
    ).toBeInTheDocument();
    expect(
      within(headerGroup).getByRole('button', {
        name: 'Morning Snack, 0 items',
      })
    ).toBeInTheDocument();

    await user.click(
      within(headerGroup).getByRole('button', { name: 'Lunch, 3 items' })
    );
    expect(onSwitchMealType).toHaveBeenCalledWith('lunch');
  });

  it('falls back to the selected meal entry count when mealTypeItemCounts is omitted', async () => {
    const user = userEvent.setup();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectFood={vi.fn()}
        onOpenManualEntry={vi.fn()}
        favourites={STABLE_EMPTY}
        pinnedFoods={STABLE_EMPTY}
        cachedFoods={STABLE_EMPTY}
        selectedMealType="lunch"
        mealNutritionEntries={MEAL_ENTRIES}
      />
    );

    const headerGroup = screen.getByRole('group', { name: 'Meal actions' });
    await user.click(
      within(headerGroup).getByRole('button', { name: 'Lunch' })
    );

    expect(
      await within(headerGroup).findByRole('button', { name: 'Lunch, 1 item' })
    ).toBeInTheDocument();
    expect(
      within(headerGroup).getByRole('button', { name: 'Breakfast, 0 items' })
    ).toBeInTheDocument();
  });
});
