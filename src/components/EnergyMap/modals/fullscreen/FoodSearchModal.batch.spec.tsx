import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodSearchModal } from './FoodSearchModal';
import { buildLookupContextEntryKey } from '../../../../services/foodLookupContext';
import { runRagChatPipeline } from '../../../../services/ragChatPipeline';
import type { Mock } from 'vitest';
import type { UserEvent } from '@testing-library/user-event';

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
  AI_CHAT_RAG_ENABLED: true,
  MAX_IMAGE_ATTACHMENTS: 3,
  fetchMacrosWithGrounding: vi.fn(),
  sendOpenRouterMessage: vi.fn(),
  sendOpenRouterExtraction: vi.fn(),
  sendOpenRouterPresentation: vi.fn(),
  validateAttachmentFile: vi.fn(() => ({ valid: true })),
  OpenRouterError: class OpenRouterError extends Error {},
}));

const STABLE_LISTS = {
  favourites: [],
  pinnedFoods: [],
  cachedFoods: [],
  mealNutritionEntries: [],
};

const SAMPLE_ENTRIES = [
  {
    name: 'Chicken Sandwich',
    grams: 200,
    calories: 546,
    protein: 22.3,
    carbs: 79.6,
    fats: 15.2,
    category: 'protein',
    source: 'local',
    confidence: 'high',
    rationale: 'Matched local catalog entry.',
    assumptions: [],
  },
  {
    name: 'Medium Fries',
    grams: 117,
    calories: 194,
    protein: 2.4,
    carbs: 22.6,
    fats: 10.7,
    category: 'carbs',
    source: 'local',
    confidence: 'high',
    rationale: 'Matched local catalog entry.',
    assumptions: [],
  },
];

const mockTwoEntryChatReply = () => {
  (runRagChatPipeline as Mock).mockImplementation(
    async ({ assistantMessageId }: { assistantMessageId: string }) => {
      const firstKey = buildLookupContextEntryKey(
        assistantMessageId,
        0,
        SAMPLE_ENTRIES[0].name
      );
      const secondKey = buildLookupContextEntryKey(
        assistantMessageId,
        1,
        SAMPLE_ENTRIES[1].name
      );
      return {
        result: {
          text: 'Parsed your meal.',
          foodParser: {
            messageType: 'food_entries',
            entries: SAMPLE_ENTRIES,
          },
        },
        lookupContext: {
          [firstKey]: {
            status: 'resolved',
            usedSource: 'local',
            verificationMethod: 'lookup_per100g',
            matchConfidence: 'high',
            selectedName: 'Chicken sandwich',
          },
          [secondKey]: {
            status: 'resolved',
            usedSource: 'local',
            verificationMethod: 'lookup_per100g',
            matchConfidence: 'high',
            selectedName: 'French fries',
          },
        },
        schemaVersion: 'v1.1',
        extractionSchemaVersion: 'v1.1',
        presentationSkipped: true,
        mode: 'rag',
      };
    }
  );
};

const openChatAndSendMeal = async (user: UserEvent) => {
  await user.click(screen.getByRole('button', { name: 'AI Chat' }));
  const input = await screen.findByPlaceholderText(
    'Describe food + portion...'
  );
  await user.type(input, 'chicken sandwich and medium fries');
  await user.click(screen.getByRole('button', { name: 'Send message' }));
  await screen.findByText('Chicken Sandwich');
  await screen.findByText('Medium Fries');
};

describe('FoodSearchModal AI chat batch actions', () => {
  beforeEach(() => {
    (runRagChatPipeline as Mock).mockReset();
    mockTwoEntryChatReply();
  });

  it('updates every entry card and the batch footer when Log all is clicked', async () => {
    const user = userEvent.setup();
    const onSelectFavourite = vi.fn();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectFavourite={onSelectFavourite}
        {...STABLE_LISTS}
      />
    );

    await openChatAndSendMeal(user);

    expect(screen.getByText('(2 remaining)')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Log entry' })).toHaveLength(
      2
    );

    await user.click(screen.getByRole('button', { name: 'Log all' }));

    await waitFor(() => {
      expect(screen.getByText('(0 remaining)')).toBeInTheDocument();
    });

    expect(onSelectFavourite).toHaveBeenCalledTimes(2);
    const [firstLogged, firstOptions] = onSelectFavourite.mock.calls[0];
    const [secondLogged, secondOptions] = onSelectFavourite.mock.calls[1];
    expect(firstLogged.name).toBe('Chicken Sandwich');
    expect(secondLogged.name).toBe('Medium Fries');
    expect(firstLogged.foodId).not.toBe(secondLogged.foodId);
    expect(firstLogged.aiLookupUsed).toBe(true);
    expect(secondLogged.aiLookupUsed).toBe(true);
    expect(firstOptions).toEqual({ closeModal: false });
    expect(secondOptions).toEqual({ closeModal: false });

    // Both cards and both batch buttons reflect the logged state and are disabled.
    expect(screen.queryByRole('button', { name: 'Log entry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log all' })).toBeNull();
    const loggedButtons = screen.getAllByRole('button', { name: 'Logged' });
    expect(loggedButtons).toHaveLength(4);
    loggedButtons.forEach((button) => expect(button).toBeDisabled());
    const allLoggedButtons = screen.getAllByRole('button', {
      name: 'All logged',
    });
    expect(allLoggedButtons).toHaveLength(2);
    allLoggedButtons.forEach((button) => expect(button).toBeDisabled());
  });

  it('logs only remaining unlogged entries and closes on Log all & exit after a partial log', async () => {
    const user = userEvent.setup();
    const onSelectFavourite = vi.fn();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectFavourite={onSelectFavourite}
        {...STABLE_LISTS}
      />
    );

    await openChatAndSendMeal(user);

    // Log the first entry individually.
    const logEntryButtons = screen.getAllByRole('button', {
      name: 'Log entry',
    });
    await user.click(logEntryButtons[0]);

    await waitFor(() => {
      expect(screen.getByText('(1 remaining)')).toBeInTheDocument();
    });
    expect(onSelectFavourite).toHaveBeenCalledTimes(1);

    // Now click "Log all & exit" — should log ONLY Medium Fries, with closeModal: true.
    await user.click(screen.getByRole('button', { name: 'Log all & exit' }));

    await waitFor(() => {
      expect(screen.getByText('(0 remaining)')).toBeInTheDocument();
    });
    expect(onSelectFavourite).toHaveBeenCalledTimes(2);
    const [secondLogged, secondOptions] = onSelectFavourite.mock.calls[1];
    expect(secondLogged.name).toBe('Medium Fries');
    expect(secondOptions).toEqual({ closeModal: true });
  });
});
