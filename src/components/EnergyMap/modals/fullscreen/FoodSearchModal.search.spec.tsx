import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodSearchModal } from './FoodSearchModal.tsx';
import {
  searchFoodsLocal,
  searchFoodsOnline,
} from '../../../../services/foodSearch.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../../utils/visuals/motionPreference.ts';
import type { LocalFoodPage } from '../../../../services/foodSearch.ts';

type OnlineFoodPage = Awaited<ReturnType<typeof searchFoodsOnline>>;
type ObserverCallback = (entries: { isIntersecting: boolean }[]) => void;

vi.mock('../../../../services/foodSearch.ts', async (importOriginal) => ({
  ...(await importOriginal()),
  searchFoodsLocal: vi.fn(),
  searchFoodsOnline: vi.fn(),
}));

vi.mock('../../../../services/foodCatalog.ts', () => ({
  getDistinctSubcategories: vi.fn(async () => []),
  searchFoods: vi.fn(async () => []),
  getFoodById: vi.fn(),
  getFoodsByIds: vi.fn(async () => []),
  warmUpFoodCatalog: vi.fn(),
}));

vi.mock('../../../../services/openrouter.ts', () => ({
  AI_CHAT_RAG_ENABLED: false,
  MAX_IMAGE_COUNT: 3,
  validateAttachmentFile: vi.fn(() => ({ valid: true })),
  OpenRouterError: class OpenRouterError extends Error {},
}));

const STABLE_LISTS = {
  favourites: [],
  pinnedFoods: [],
  cachedFoods: [],
  mealNutritionEntries: [],
};

const makeFood = (id: string, name: string, source = 'local') => ({
  id,
  name,
  category: 'carbs',
  source,
  per100g: {
    calories: 100,
    protein: 3,
    carbs: 20,
    fats: 1,
    fiber: null,
    sodium: null,
    saturatedFats: null,
    sugars: null,
  },
  portions: [],
});

const installFakeIntersectionObserver = () => {
  const instances: FakeIntersectionObserver[] = [];

  class FakeIntersectionObserver {
    declare callback: ObserverCallback;
    declare disconnected: boolean;

    constructor(callback: ObserverCallback) {
      this.callback = callback;
      this.disconnected = false;
      instances.push(this);
    }

    observe() {}

    disconnect() {
      this.disconnected = true;
    }

    trigger(isIntersecting = true) {
      this.callback([{ isIntersecting }]);
    }
  }

  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return instances;
};

describe('FoodSearchModal - skeletons and infinite scroll', () => {
  beforeEach(() => {
    setMotionMode('reduced');
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    vi.mocked(searchFoodsLocal).mockReset();
    vi.mocked(searchFoodsOnline).mockReset();
    vi.mocked(searchFoodsLocal).mockResolvedValue({
      results: [],
      nextOffset: 0,
      hasMoreLocal: false,
    } as unknown as LocalFoodPage);
    vi.mocked(searchFoodsOnline).mockResolvedValue({
      results: [],
      source: 'cloud',
      errorsBySource: {},
    } as unknown as OnlineFoodPage);
  });

  afterEach(() => {
    resetMotionMode();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reveals the next local in-memory batch on scroll before fetching offset 500', async () => {
    const observers = installFakeIntersectionObserver();
    const firstPage = Array.from({ length: 300 }, (_, i) =>
      makeFood(
        `local_${String(i).padStart(3, '0')}`,
        `Local food ${String(i).padStart(3, '0')}`
      )
    );
    vi.mocked(searchFoodsLocal).mockResolvedValueOnce({
      results: firstPage,
      nextOffset: 300,
      hasMoreLocal: true,
    } as unknown as LocalFoodPage);

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );

    // Longer waits, and text instead of role lookups: a role lookup names every
    // button of 120 rows, which took most of this test's time.
    expect(
      await screen.findByText('120 foods found', {}, { timeout: 3000 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/show more/i)).toBeNull();
    expect(searchFoodsLocal).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(observers.length).toBeGreaterThan(0);
    });
    const activeObserver = observers.at(-1);
    act(() => {
      activeObserver!.trigger(true);
    });

    expect(
      await screen.findByText('240 foods found', {}, { timeout: 3000 })
    ).toBeInTheDocument();
    expect(searchFoodsLocal).toHaveBeenCalledTimes(1);
  });

  it('shows newly fetched online page-2 rows immediately without clamping or a second trigger', async () => {
    const observers = installFakeIntersectionObserver();
    const user = userEvent.setup();
    const page1 = Array.from({ length: 50 }, (_, i) =>
      makeFood(`cloud_${i}`, `Oat item ${String(i).padStart(2, '0')}`, 'cloud')
    );
    const page2 = [makeFood('cloud_50', 'Oat item 50', 'cloud')];
    vi.mocked(searchFoodsOnline)
      .mockResolvedValueOnce({
        results: page1,
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage)
      .mockResolvedValueOnce({
        results: page2,
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage);

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Online' }));
    await user.type(
      screen.getByPlaceholderText('Search the online food database...'),
      'oat'
    );

    expect(
      await screen.findByText('50 results', {}, { timeout: 3000 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/show more/i)).toBeNull();

    const activeObserver = observers.at(-1);
    act(() => {
      activeObserver!.trigger(true);
    });

    expect(await screen.findByText('Oat item 50')).toBeInTheDocument();
    expect(screen.getByText('51 results')).toBeInTheDocument();
    expect(searchFoodsOnline).toHaveBeenLastCalledWith({
      query: 'oat',
      onlinePage: 2,
      onlinePageSize: 50,
    });
  });

  it('keeps existing online rows dimmed with the progress bar while refining the query', async () => {
    installFakeIntersectionObserver();
    const user = userEvent.setup();
    let resolveSecond!: (page: OnlineFoodPage) => void;
    vi.mocked(searchFoodsOnline)
      .mockResolvedValueOnce({
        results: [makeFood('cloud_1', 'Chicken breast', 'cloud')],
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage)
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveSecond = resolve))
      );

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Online' }));
    const input = screen.getByPlaceholderText(
      'Search the online food database...'
    );
    await user.type(input, 'chicken');

    expect(
      await screen.findByText('Chicken breast', {}, { timeout: 3000 })
    ).toBeInTheDocument();

    // Typing another character starts refreshing without wiping the existing row.
    // ModalShell renders via a portal on document.body.
    await user.type(input, 's');
    expect(screen.getByText('Chicken breast')).toBeInTheDocument();
    expect(document.querySelector('.skeleton-shimmer')).toBeNull();
    expect(document.querySelector('.search-progress-bar')).toHaveClass(
      'opacity-100'
    );

    await waitFor(
      () => {
        expect(resolveSecond).toBeDefined();
      },
      { timeout: 2000 }
    );
    await act(async () => {
      resolveSecond({
        results: [makeFood('cloud_2', 'Chickpeas', 'cloud')],
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage);
    });

    expect(await screen.findByText('Chickpeas')).toBeInTheDocument();
  });

  it('pauses auto-loading behind an inline Retry row when loading the next online page fails', async () => {
    const observers = installFakeIntersectionObserver();
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const page1 = Array.from({ length: 50 }, (_, i) =>
      makeFood(`cloud_${i}`, `Bean item ${i}`, 'cloud')
    );
    vi.mocked(searchFoodsOnline)
      .mockResolvedValueOnce({
        results: page1,
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage)
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce({
        results: [makeFood('cloud_50', 'Bean item 50', 'cloud')],
        source: 'cloud',
        errorsBySource: {},
      } as unknown as OnlineFoodPage);

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Online' }));
    await user.type(
      screen.getByPlaceholderText('Search the online food database...'),
      'bean'
    );

    expect(
      await screen.findByText('50 results', {}, { timeout: 3000 })
    ).toBeInTheDocument();

    act(() => {
      observers.at(-1)!.trigger(true);
    });

    expect(
      await screen.findByText("Couldn't load more online results.")
    ).toBeInTheDocument();
    expect(screen.getByText('Bean item 0')).toBeInTheDocument();

    // Auto-loading is paused until the user taps Retry.
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Bean item 50')).toBeInTheDocument();
    expect(
      screen.queryByText("Couldn't load more online results.")
    ).not.toBeInTheDocument();
  });

  it('switches rapidly between Local, Online, and Favorites without flashing empty states or transition-all cards', async () => {
    installFakeIntersectionObserver();
    const user = userEvent.setup();
    vi.mocked(searchFoodsLocal).mockResolvedValue({
      results: [makeFood('local_1', 'Oatmeal local')],
      nextOffset: 1,
      hasMoreLocal: false,
    } as unknown as LocalFoodPage);
    vi.mocked(searchFoodsOnline).mockImplementation(
      () => new Promise(() => {})
    );

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
        favourites={[
          {
            id: 1,
            foodId: 'fav_1',
            name: 'Saved eggs',
            grams: 100,
            calories: 143,
            protein: 12.6,
            carbs: 0.7,
            fats: 9.5,
          },
        ]}
      />
    );

    expect(await screen.findByText('Oatmeal local')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Oatmeal local/i }).className
    ).not.toContain('transition-all');

    await user.type(screen.getByPlaceholderText('Search local foods...'), 'oa');
    await user.click(screen.getByRole('button', { name: 'Online' }));

    // Immediately shows the skeleton on Online with a 2+ char query — never the empty state.
    expect(
      screen.queryByText(
        'No online matches found. Try a different search term.'
      )
    ).not.toBeInTheDocument();
    expect(document.querySelector('.skeleton-shimmer')).toBeInTheDocument();

    // Rapid switches land synchronously without exit-wait gaps.
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    expect(screen.getByText('Saved eggs')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Saved eggs/i }).className
    ).not.toContain('transition-all');

    await user.click(screen.getByRole('button', { name: 'Local' }));
    expect(screen.getByText('Oatmeal local')).toBeInTheDocument();
  });

  it('logs a favourite saved without a weight with its own values', async () => {
    const user = userEvent.setup();
    const onSelectFavourite = vi.fn();
    const onEditFavourite = vi.fn();

    render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
        onSelectFavourite={onSelectFavourite}
        onEditFavourite={onEditFavourite}
        favourites={[
          {
            id: 1,
            foodId: 'ai_1_0',
            name: 'Bean chili',
            source: 'ai',
            category: 'protein',
            isCustom: false,
            grams: null,
            per100g: null,
            calories: 420,
            protein: 24,
            carbs: 48,
            fats: 12,
            fiber: 14.5,
            sodium: 900,
            saturatedFats: null,
            sugars: 6,
          },
        ]}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await user.click(screen.getByRole('button', { name: /Bean chili/i }));

    // The portion wheel has nothing to scale, so it must not open.
    expect(onEditFavourite).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Add' }));

    expect(onSelectFavourite).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Bean chili',
        grams: null,
        calories: 420,
        protein: 24,
        fiber: 14.5,
        sodium: 900,
        saturatedFats: null,
        sugars: 6,
      })
    );
  });
});
