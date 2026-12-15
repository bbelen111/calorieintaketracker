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

const STABLE_EMPTY = [];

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
    const confirmDialog = confirmHeading.closest('[role="dialog"]');
    expect(
      within(confirmDialog).getByText(/Remove "Chicken Breast" from Lunch\?/)
    ).toBeInTheDocument();
    expect(onDeleteMealEntry).not.toHaveBeenCalled();

    // Canceling closes the confirmation without deleting
    await user.click(
      within(confirmDialog).getByRole('button', { name: 'Cancel' })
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
    ).closest('[role="dialog"]');
    await user.click(
      within(secondDialog).getByRole('button', { name: 'Delete' })
    );

    await waitFor(() =>
      expect(onDeleteMealEntry).toHaveBeenCalledWith('lunch', 'entry-1')
    );
  });
});
