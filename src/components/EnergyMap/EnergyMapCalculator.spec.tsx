import {
  act,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EnergyMapCalculator } from './EnergyMapCalculator.tsx';
import { EpocInfoModal } from './modals/info/EpocInfoModal.tsx';
import { CustomTdeeModifierInfoModal } from './modals/info/CustomTdeeModifierInfoModal.tsx';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../utils/data/dateKeys.ts';
import {
  AppMock,
  CapacitorMock,
  PreferencesMock,
} from '../../tests/mocks/capacitor.ts';
import {
  IN_APP_NOTIFICATION_KINDS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
} from '../../constants/notifications/notificationConfig.ts';
import {
  pushInAppNotification,
  reconcileNotifications,
  resetNotificationState,
} from '../../services/notifications.ts';
import { resetToastState } from '../../services/toast.ts';
import { makePhase } from '../../../tests/helpers/phasePlanFixtures.ts';
import type { ByRoleOptions, Matcher } from '@testing-library/react';
import type { FoodEntry, FoodFavourite } from '../../types/food.ts';
import type { EntityId } from '../../types/primitives.ts';
import type { DailySnapshots } from '../../types/snapshots.ts';
import type { PluginCallback } from '../../tests/mocks/capacitor.ts';

// The orchestrator schedules an idle food-catalog warm-up a few seconds after
// hydration (hooks/useFoodCatalogWarmUp.ts, covered by its own spec). Under
// jsdom it tries to load the sql.js WASM from a path that does not exist here,
// which (a) burns CPU in the middle of a test and (b) surfaces as an unhandled
// rejection that vitest warns "might cause false positive tests". Nothing in
// this file is about the warm-up, so it is stubbed out.
vi.mock('../../hooks/useFoodCatalogWarmUp.ts', () => ({
  useFoodCatalogWarmUp: () => {},
}));
// Likewise the idle loading of the lazy modals (hooks/useModalWarmUp.ts).
vi.mock('../../hooks/useModalWarmUp.ts', () => ({
  useModalWarmUp: () => {},
}));

// Food Search and the recipe ingredient page query the food catalog / online
// service on open. Real queries would need the sql.js WASM and the network, so
// they return empty pages; nothing here is about what they return.
vi.mock('../../services/foodSearch.ts', async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    searchFoodsLocal: vi.fn(async () => ({
      results: [],
      nextOffset: 0,
      hasMoreLocal: false,
    })),
    searchFoodsOnline: vi.fn(async () => ({
      results: [],
      errorsBySource: {},
    })),
  };
});

// Re-logging a recent food looks it up in the catalog first; here it is never
// found (same sql.js reason as above).
vi.mock('../../services/foodCatalog.ts', async (importOriginal) => {
  const actual = await importOriginal<object>();
  return { ...actual, getFoodById: vi.fn(async () => null) };
});

// These tests mount the whole app (five screens, the store, lazily loaded
// modals) and drive real user events, so they are the slowest in the UI tier:
// the heaviest takes ~2.6s ALONE, against vitest's 5s default. In a full run
// dozens of jsdom workers compete for the CPU and that doubles, which made
// them fail intermittently in TWO different ways, so there are two ceilings:
//
//  - the whole test timing out ("confirms before overwriting a weight entry"
//    hit vitest's 5s limit): `testTimeout` below;
//  - an async query giving up before a lazily loaded modal had rendered
//    ("Unable to find heading 'Weight Tracker'" after Testing Library's 1s
//    default for `findBy*` / `waitFor`): `asyncUtilTimeout` below.
//
// Both are ceilings for a loaded machine (especially under `npm run test:ui:coverage`,
// where V8 coverage + 144 isolated jsdom workers slow first-time `React.lazy(...)`
// compilation of heavy modals like `FoodSearchModal`, `CalorieMapModal`, and
// `QuickCardioModal` past 5s), not expectations: a query returns the instant it
// matches, so passing tests are no slower, and a real regression (the element
// never appears) still fails with its element error - just after 10s instead of
// 1s, well inside the test limit.
vi.setConfig({ testTimeout: 35_000 });
configure({ asyncUtilTimeout: 10_000 });

/**
 * Orchestrator integration tier.
 *
 * Mounts the real `EnergyMapCalculator` against the real store (Capacitor plugin
 * doubles from `src/tests/setup.ts` provide the web-shaped platform), so these
 * specs cover what no unit spec can: the hydration gate, all five carousel
 * screens, tab→chrome wiring, store→screen propagation, and a lazy modal
 * open/close round trip through the shared modal stack.
 *
 * Behaviour only on purpose: jsdom has no layout or paint, so anything purely
 * geometric stays with the pure-math specs (`tests/utils/carouselLoop.test.ts`)
 * rather than being asserted here.
 */
const INITIAL_STATE = useEnergyMapStore.getState();

const TODAY = getTodayDateKey();

const get = () => useEnergyMapStore.getState();

/** Cold-start hydration through the real `initialize()` path. */
const hydrateStore = async () => {
  await get().initialize();
  expect(get().isLoaded, 'store failed to hydrate').toBe(true);
};

describe('EnergyMapCalculator (orchestrator integration)', () => {
  beforeEach(async () => {
    // Pin wall-clock Date to 06:00 on TODAY (before every default notification
    // reminder window, which starts at 07:30) while keeping TODAY aligned with
    // the module-level constant and store's lastObservedDateKey.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T06:00:00`));
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    CapacitorMock.getPlatform.mockReturnValue('web');
    AppMock.addListener.mockClear();
    // Restore the pre-hydration state so every test starts from a cold start...
    useEnergyMapStore.setState(INITIAL_STATE);
    // ...and drop anything a previous test's debounced save persisted, since the
    // Preferences double is module-scoped for the whole file.
    await PreferencesMock.clear();
    await resetNotificationState();
    resetToastState();

    // The store's debounced save and absent IndexedDB log intentionally noisy
    // warnings in jsdom; keep the output readable.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  afterEach(async () => {
    await resetNotificationState();
    resetToastState();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * Pin the one-time coach-mark flag. A pending debounced save from an earlier
   * test can land mid-run and be reloaded by the next `initialize()`, so tests
   * that depend on this flag set it explicitly rather than assuming a default.
   */
  const setSwipeHintSeen = async (seen: boolean) => {
    await act(async () => {
      useEnergyMapStore.setState({
        userData: { ...get().userData, hasSeenSwipeHint: seen },
      });
    });
  };

  const renderApp = () => render(<EnergyMapCalculator />);

  const findTabBar = () => screen.findByRole('navigation', { name: 'Screens' });

  const tapTab = async (user: UserEvent, label: string) => {
    const tabBar = await findTabBar();
    await user.click(
      await within(tabBar).findByRole('button', { name: label })
    );
  };

  /**
   * The header's glanceable stat line. Scoped to the header zone on purpose:
   * screens render their own trend/summary copy, so a document-wide text query
   * would be ambiguous (and would not prove the header wiring).
   */
  const findHeaderStat = (matcher: Matcher) =>
    waitFor(() => {
      const header = document.querySelector('header');
      expect(header, 'header zone not mounted').toBeTruthy();
      return within(header!).getByText(matcher);
    });

  it('shows the loading state until the store hydrates', async () => {
    renderApp();

    expect(screen.getByText('Loading your data…')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Screens' })).toBeNull();

    await hydrateStore();

    // The gate opens once hydration lands — no flash of default data.
    await waitFor(() =>
      expect(
        screen.getByRole('navigation', { name: 'Screens' })
      ).toBeInTheDocument()
    );
    expect(screen.queryByText('Loading your data…')).toBeNull();
  });

  it('mounts all five screens exactly once behind the floating tab bar', async () => {
    renderApp();
    await hydrateStore();

    const tabBar = await findTabBar();
    expect(tabBar).toBeInTheDocument();

    // One slide per screen — the shell loops with per-slide transforms and never
    // clones slides.
    expect(document.querySelectorAll('.carousel-slide')).toHaveLength(5);

    for (const label of [
      'Logbook',
      'Tracker',
      'Home',
      'Activity',
      'Insights',
    ]) {
      expect(
        within(tabBar).getByRole('button', { name: label })
      ).toBeInTheDocument();
    }
  });

  it('starts on Home and retires the swipe coach mark when it is tapped', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(false);

    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // The coach mark is a one-time hint gated by the persisted store flag.
    const hintChip = await screen.findByRole('button', {
      name: /Swipe between screens/,
    });
    expect(get().userData.hasSeenSwipeHint).toBe(false);

    await user.click(hintChip);

    expect(get().userData.hasSeenSwipeHint).toBe(true);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Swipe between screens/ })
      ).toBeNull()
    );
    // …and the settings gear takes its place.
    expect(
      await screen.findByRole('button', { name: 'Open settings' })
    ).toBeInTheDocument();
  });

  it('drives the header stat line from the tab bar selection', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    // Home
    expect(
      await findHeaderStat('Daily Ledger · Browse history')
    ).toBeInTheDocument();

    // Logbook
    await tapTab(user, 'Logbook');
    expect(
      await findHeaderStat('Daily Ledger · Browse history')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Logbook' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // Tracker
    await tapTab(user, 'Tracker');
    expect(
      await findHeaderStat(/Burned · ≈[\d,]+ kcal today/)
    ).toBeInTheDocument();

    // Activity
    await tapTab(user, 'Activity');
    expect(
      await findHeaderStat(/Target · [\d,]+ kcal today/)
    ).toBeInTheDocument();

    // Insights — data-honest with no rolling history yet
    await tapTab(user, 'Insights');
    expect(
      await findHeaderStat('Rolling balance · View 7d history')
    ).toBeInTheDocument();
  });

  it('re-orders the tab bar and pages from Settings, staying on the same page', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    const tabBar = await findTabBar();

    const tabNames = () =>
      within(tabBar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'));

    await tapTab(user, 'Tracker');

    await act(async () => {
      get().handleUserDataChange('screenOrder', [
        'insights',
        'home',
        'activity',
        'logbook',
        'tracker',
      ]);
    });

    expect(tabNames()).toEqual([
      'Insights',
      'Home',
      'Activity',
      'Logbook',
      'Tracker',
    ]);
    // Still on the Tracker, now in the last slot, with its own header stat.
    expect(
      within(tabBar).getByRole('button', { name: 'Tracker' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      await findHeaderStat(/Burned · ≈[\d,]+ kcal today/)
    ).toBeInTheDocument();

    // The pages move with their tabs.
    const slides = document.querySelectorAll('.carousel-slide');
    expect(slides).toHaveLength(5);
    expect(
      within(slides[1] as HTMLElement).getByTestId('goal-plan-card')
    ).toBeInTheDocument();

    // Tabs lead to the page they name.
    await tapTab(user, 'Insights');
    expect(
      await findHeaderStat('Rolling balance · View 7d history')
    ).toBeInTheDocument();
  });

  it('takes Home’s “Start a phase” to the Logbook without opening the creation modal', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await user.click(
      await screen.findByRole('button', { name: /Start a phase/ })
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Logbook' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    );
    expect(screen.queryByRole('heading', { name: 'New phase' })).toBeNull();
  });

  it('propagates a logged food into the Tracker’s rendered totals', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await tapTab(user, 'Tracker');
    expect(
      await findHeaderStat(/^Burned · ≈[\d,]+ kcal today$/)
    ).toBeInTheDocument();

    await waitFor(() => {
      get().addFoodEntry(TODAY, 'lunch', {
        id: 'integration-entry',
        foodId: 'usda_171077',
        name: 'Chicken breast, raw',
        grams: 150,
        calories: 500,
        protein: 33.8,
        carbs: 0,
        fats: 3.9,
        timestamp: Date.now(),
      });
    });

    // Store mutation → orchestrator props → AppHeader → rendered net balance.
    expect(
      await findHeaderStat(/^Burned · ≈[\d,]+ kcal \([-−+][\d,]+ net\)$/)
    ).toBeInTheDocument();
  });

  it('opens and closes the lazy Settings modal through the modal stack', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    // The settings gear shares the header slot with the one-time swipe coach
    // mark, so retire that hint first (its own interaction is covered above).
    await setSwipeHintSeen(false);
    await user.click(
      await screen.findByRole('button', { name: /Swipe between screens/ })
    );

    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );

    // Lazy + Suspense: the fullscreen editor mounts on demand.
    expect(
      await screen.findByRole('button', { name: 'Back' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    );
  });

  it('routes Android back from a Settings subpage to the hub before closing', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(false);
    await user.click(
      await screen.findByRole('button', { name: /Swipe between screens/ })
    );

    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open Home & Tips' })
    );
    await user.click(await screen.findByRole('button', { name: /Top tile:/ }));
    expect(
      screen.getByRole('heading', { name: 'Choose a metric' })
    ).toBeInTheDocument();

    const pressAndroidBack = async () => {
      let handler: PluginCallback | undefined;
      await waitFor(() => {
        handler = AppMock.addListener.mock.calls.find(
          ([event]) => event === 'backButton'
        )?.[1];
        expect(handler).toBeTypeOf('function');
      });
      act(() => handler!());
    };

    // Choose a metric -> Home & Tips
    await pressAndroidBack();
    expect(
      screen.getByRole('heading', { name: 'Home & Tips' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Choose a metric' })
    ).toBeNull();

    // Home & Tips -> Settings hub
    await pressAndroidBack();
    expect(
      screen.getByRole('navigation', { name: 'Settings categories' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Home & Tips' })).toBeNull();

    // Settings hub -> close
    await pressAndroidBack();
    await waitFor(() =>
      expect(
        screen.queryByRole('navigation', { name: 'Settings categories' })
      ).toBeNull()
    );
  });

  it('closes a Settings child picker before navigating out of its subpage', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(false);
    await user.click(
      await screen.findByRole('button', { name: /Swipe between screens/ })
    );

    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open Profile & Health' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open age picker' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Select Age' })
    ).toBeInTheDocument();

    const pressAndroidBack = async () => {
      let handler: PluginCallback | undefined;
      await waitFor(() => {
        handler = AppMock.addListener.mock.calls.find(
          ([event]) => event === 'backButton'
        )?.[1];
        expect(handler).toBeTypeOf('function');
      });
      act(() => handler!());
    };

    await pressAndroidBack();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Select Age' })).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Profile & Health' })
    ).toBeInTheDocument();
  });

  /**
   * Regression: modals opened from INSIDE another modal (the Add Custom Food
   * form over Food Search, the recipe ingredient page over that) were not in the
   * orchestrator's priority list, so Android back skipped them and closed the
   * whole Food Search page underneath. Back must peel the stack one layer at a
   * time, top first, whatever level each layer lives at.
   */
  it('peels Food Search child modals one layer per Android back press', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    const pressAndroidBack = async () => {
      let handler: PluginCallback | undefined;
      await waitFor(() => {
        handler = AppMock.addListener.mock.calls.find(
          ([event]) => event === 'backButton'
        )?.[1];
        expect(handler).toBeTypeOf('function');
      });
      act(() => handler!());
    };
    const heading = (name: string) => screen.queryByRole('heading', { name });
    const gone = (name: string) =>
      waitFor(() => expect(heading(name)).toBeNull());

    // Home pill -> meal type -> Food Search.
    await user.click(
      await screen.findByRole('button', {
        name: /^Calories today, 0 of \d+ kcal\. Add meal$/,
      })
    );
    await user.click(await screen.findByRole('button', { name: 'Lunch' }));
    expect(
      await screen.findByRole('heading', { name: 'Add Food' })
    ).toBeInTheDocument();

    // Layer 1: the Add Custom Food form.
    await user.click(screen.getByRole('button', { name: 'Add Food' }));
    expect(
      await screen.findByRole('heading', { name: 'Add Custom Food' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await gone('Add Custom Food');
    // The page underneath is still there: this is the reported bug.
    expect(heading('Add Food')).toBeInTheDocument();

    // Layers 2 and 3: the recipe form, then the ingredient page above it.
    await user.click(screen.getByRole('button', { name: 'Add Food' }));
    await user.click(await screen.findByRole('button', { name: 'Recipe' }));
    await user.click(
      await screen.findByRole('button', { name: /add ingredient/i })
    );
    expect(
      await screen.findByRole('heading', { name: 'Add ingredient' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await gone('Add ingredient');
    expect(heading('New Recipe')).toBeInTheDocument();
    expect(heading('Add Food')).toBeInTheDocument();

    await pressAndroidBack();
    await gone('New Recipe');
    expect(heading('Add Food')).toBeInTheDocument();

    // Only now does back reach the Food Search page itself.
    await pressAndroidBack();
    await gone('Add Food');
  });

  it('confirms before overwriting a weight entry while adding', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    act(() => get().saveWeightEntry({ date: TODAY, weight: 75 }));
    await tapTab(user, 'Insights');
    await user.click(
      await screen.findByRole('button', { name: /Tap to open weight tracker/ })
    );
    expect(
      await screen.findByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();

    const emptyDate = getWindowDateKeys(TODAY, 7)[0];
    const emptySlot = document.querySelector('div.absolute.cursor-pointer');
    expect(emptySlot).toBeTruthy();
    await user.click(emptySlot!);
    await user.click(
      await screen.findByRole('button', { name: 'Add weight entry' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Add Weight Entry' })
    ).toBeInTheDocument();

    // Simulate the date becoming occupied while the add form is open.
    act(() => get().saveWeightEntry({ date: emptyDate, weight: 70 }));
    await user.click(
      screen.getByRole('button', {
        name: 'Save',
        exact: true,
      } as ByRoleOptions)
    );

    expect(
      await screen.findByRole('heading', { name: 'Overwrite weight entry?' })
    ).toBeInTheDocument();
    expect(
      get().userData.weightEntries.find((entry) => entry.date === emptyDate)!
        .weight
    ).toBe(70);

    const cancelButtons = screen.getAllByRole('button', {
      name: 'Cancel',
      exact: true,
    } as ByRoleOptions);
    await user.click(cancelButtons[cancelButtons.length - 1]);
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Overwrite weight entry?' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Add Weight Entry' })
    ).toBeInTheDocument();
    expect(
      get().userData.weightEntries.find((entry) => entry.date === emptyDate)!
        .weight
    ).toBe(70);

    await user.click(
      screen.getByRole('button', {
        name: 'Save',
        exact: true,
      } as ByRoleOptions)
    );
    await user.click(
      await screen.findByRole('button', {
        name: 'Overwrite',
        exact: true,
      } as ByRoleOptions)
    );

    await waitFor(() =>
      expect(
        get().userData.weightEntries.find((entry) => entry.date === emptyDate)!
          .weight
      ).toBe(75)
    );
  });

  it("shows today's calories in the Home meal pill and opens the meal flow", async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    // Home is the default screen. The pill is both the readout and the
    // add-meal action, so one labelled button proves the whole wiring.
    expect(await screen.findByTestId('goal-plan-card')).toBeInTheDocument();
    const mealPill = await screen.findByRole('button', {
      name: /^Calories today, 0 of \d+ kcal\. Add meal$/,
    });
    expect(mealPill).toHaveTextContent(/^Calories logged0kcal[\d,]+ left$/);

    await user.click(mealPill);

    // First step of the canonical flow: the meal-type picker.
    expect(
      await screen.findByRole('heading', { name: 'Select Meal' })
    ).toBeInTheDocument();
  });

  it('drives the Home meal pill from the store', async () => {
    renderApp();
    await hydrateStore();
    await findTabBar();

    await waitFor(() => {
      get().addFoodEntry(TODAY, 'lunch', {
        id: 'home-pill-entry',
        foodId: 'usda_171077',
        name: 'Chicken breast, raw',
        grams: 150,
        calories: 500,
        protein: 33.8,
        carbs: 0,
        fats: 3.9,
        timestamp: Date.now(),
      });
    });

    // Store mutation -> orchestrator props -> HomeScreen -> the pill's readout.
    expect(
      await screen.findByRole('button', { name: /^Calories today, 500 of/ })
    ).toBeInTheDocument();
  });

  it('lets the Home pill show another metric without adding an extra add-meal button', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await screen.findByRole('button', { name: /^Calories today,/ });

    await act(async () => {
      get().handleUserDataChange('heroActionMetric', 'steps');
    });

    // The pill swaps cleanly to steps with no extra "+" tacked on beside it.
    const stepsPill = await screen.findByRole('button', {
      name: /^Steps today,.*Open step tracker$/,
    });
    expect(stepsPill).toHaveTextContent(/^Steps0of [\d,]+ steps$/);
    expect(
      screen.queryByRole('button', { name: /^Calories today,/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add meal' })
    ).not.toBeInTheDocument();

    // Tapping the pill opens its target tracker.
    await user.click(stepsPill);
    expect(
      await screen.findByRole('heading', { name: 'Step Tracker' })
    ).toBeInTheDocument();
  });

  it('makes both Home tiles replaceable: Weight and Body Fat are just two options', async () => {
    renderApp();
    await hydrateStore();
    await findTabBar();

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', true);
      get().handleUserDataChange('heroActionMetric', 'calories');
      get().handleUserDataChange('heroTileLeftMetric', 'weight');
      get().handleUserDataChange('heroTileRightMetric', 'bodyFat');
    });

    // Out of the box Home looks as it always did.
    expect(
      await screen.findByRole('button', {
        name: /^Weight,.*Open weight tracker$/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Body fat,.*Open body fat tracker$/ })
    ).toBeInTheDocument();

    // Replace the Weight tile with steps: Weight is simply gone from Home.
    await act(async () => {
      get().handleUserDataChange('heroTileLeftMetric', 'steps');
    });
    expect(
      await screen.findByRole('button', { name: /^Steps today,/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Weight,/ })
    ).not.toBeInTheDocument();

    // Pointing the pill at a metric a tile already shows swaps them instead of
    // repeating it: steps moves up, the tile takes calories.
    await act(async () => {
      get().handleUserDataChange('heroActionMetric', 'steps');
    });
    expect(
      await screen.findByRole('button', { name: /^Calories today,/ })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /^Steps today,/ })
    ).toHaveLength(1);
  });

  it('steps Body Fat aside while tracking is off and brings it back with tracking', async () => {
    renderApp();
    await hydrateStore();
    await findTabBar();

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', true);
      get().handleUserDataChange('heroActionMetric', 'calories');
      get().handleUserDataChange('heroTileLeftMetric', 'weight');
      get().handleUserDataChange('heroTileRightMetric', 'bodyFat');
    });
    expect(
      await screen.findByRole('button', { name: /^Body fat,/ })
    ).toBeInTheDocument();

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', false);
    });

    // No hole in the row: Today's balance stands in.
    expect(
      await screen.findByRole('button', { name: /^Today’s balance,/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Body fat,/ })
    ).not.toBeInTheDocument();
    // The stored pick is untouched, so it returns with tracking.
    expect(get().userData.heroTileRightMetric).toBe('bodyFat');

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', true);
    });
    expect(
      await screen.findByRole('button', { name: /^Body fat,/ })
    ).toBeInTheDocument();
  });

  it('peels trend info modals on Android back without closing the weight or body fat tracker behind them', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', true);
      get().saveWeightEntry({ date: TODAY, weight: 75 });
      get().saveBodyFatEntry({ date: TODAY, bodyFat: 18 });
    });

    const pressAndroidBack = async () => {
      let handler: PluginCallback | undefined;
      await waitFor(() => {
        handler = AppMock.addListener.mock.calls.find(
          ([event]) => event === 'backButton'
        )?.[1];
        expect(handler).toBeTypeOf('function');
      });
      act(() => handler!());
    };

    // Weight Tracker -> Weight Trends info -> back closes only the info modal.
    await tapTab(user, 'Insights');
    await user.click(
      await screen.findByRole('button', { name: /Tap to open weight tracker/ })
    );
    expect(
      await screen.findByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Weight trend info' }));
    expect(
      await screen.findByRole('heading', { name: 'Weight Trends' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Weight Trends' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Weight Tracker' })
      ).toBeNull()
    );

    // Body Fat Tracker -> Body Fat Trends info -> back closes only the info modal.
    await user.click(
      await screen.findByRole('button', {
        name: /Tap to open body fat tracker/,
      })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Body fat trend info' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Trends' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Body Fat Trends' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeInTheDocument();

    await pressAndroidBack();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Body Fat Tracker' })
      ).toBeNull()
    );
  });

  it('crossfades cleanly across repeated Weight <-> Body Fat switches without stripping fadeIn from the outgoing sheet', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await act(async () => {
      get().handleUserDataChange('bodyFatTrackingEnabled', true);
    });

    const getSheet = (headingName: string) =>
      screen
        .getByRole('heading', { name: headingName })
        .closest('.modal-content');
    const getZIndex = (headingName: string) =>
      Number(
        screen
          .getByRole('heading', { name: headingName })
          .closest<HTMLElement>('.modal-overlay-wrapper')!.style.zIndex
      );

    // A switch unmounts the outgoing tracker when the incoming one's entrance
    // animation ends. jsdom plays no animations, so the test ends it. The
    // backstop timers (ModalShell's 1000ms, the switch's 1500ms) never run, or
    // they could beat the "both mounted" queries below on a busy machine.
    const BACKSTOPS_MS = [1000, 1500];
    const realSetTimeout = globalThis.setTimeout.bind(globalThis);
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(
      (callback, delay, ...args) =>
        BACKSTOPS_MS.includes(delay ?? 0)
          ? (-1 as unknown as ReturnType<typeof setTimeout>) // never a real id
          : realSetTimeout(callback, delay, ...args)
    );
    const finishCrossfade = async (incoming: string) => {
      const sheet = getSheet(incoming)!;
      await waitFor(() =>
        expect(sheet).toHaveAttribute('data-modal-phase', 'entering')
      );
      // React 18 listens for the prefixed event where `AnimationEvent` is absent.
      fireEvent(
        sheet,
        new Event(
          'AnimationEvent' in window ? 'animationend' : 'webkitAnimationEnd',
          { bubbles: true }
        )
      );
    };

    // Plain launch uses the default slide-up (no fade class).
    await tapTab(user, 'Insights');
    await user.click(
      await screen.findByRole('button', { name: /Tap to open weight tracker/ })
    );
    expect(
      await screen.findByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();
    expect(getSheet('Weight Tracker')).not.toHaveClass('modal-content-fade');

    // Switch 1: Weight -> Body Fat.
    await user.click(
      screen.getByRole('button', { name: 'Switch to body fat tracker' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeInTheDocument();
    expect(getSheet('Body Fat Tracker')).toHaveClass('modal-content-fade');
    expect(getZIndex('Body Fat Tracker')).toBeGreaterThan(
      getZIndex('Weight Tracker')
    );

    await finishCrossfade('Body Fat Tracker');
    expect(
      screen.queryByRole('heading', { name: 'Weight Tracker' })
    ).toBeNull();
    expect(getSheet('Body Fat Tracker')).toHaveClass('modal-content-fade');

    // Switch 2: Body Fat -> Weight. The outgoing Body Fat sheet MUST keep its
    // `modal-content-fade` class while mounted underneath so CSS never restarts
    // `.modal-content`'s slide-up animation from opacity 0.
    await user.click(
      screen.getByRole('button', { name: 'Switch to weight tracker' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();
    expect(getSheet('Body Fat Tracker')).toHaveClass('modal-content-fade');
    expect(getSheet('Weight Tracker')).toHaveClass('modal-content-fade');
    expect(getZIndex('Weight Tracker')).toBeGreaterThan(
      getZIndex('Body Fat Tracker')
    );

    await finishCrossfade('Weight Tracker');
    expect(
      screen.queryByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeNull();

    // Switch 3: Weight -> Body Fat. Outgoing Weight sheet likewise keeps fadeIn.
    await user.click(
      screen.getByRole('button', { name: 'Switch to body fat tracker' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeInTheDocument();
    expect(getSheet('Weight Tracker')).toHaveClass('modal-content-fade');
    expect(getSheet('Body Fat Tracker')).toHaveClass('modal-content-fade');
    expect(getZIndex('Body Fat Tracker')).toBeGreaterThan(
      getZIndex('Weight Tracker')
    );

    await finishCrossfade('Body Fat Tracker');
    expect(
      screen.queryByRole('heading', { name: 'Weight Tracker' })
    ).toBeNull();

    // Closing and re-opening normally restores the default slide-up.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Body Fat Tracker' })
      ).toBeNull()
    );
    const weightCard = (
      await screen.findByRole('heading', { name: 'Weight' })
    ).closest('button');
    await user.click(weightCard!);
    expect(
      await screen.findByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();
    expect(getSheet('Weight Tracker')).not.toHaveClass('modal-content-fade');
  });

  it('logs a recent food again through the portion picker or the manual form, never on tap', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    act(() => {
      get().addFoodEntry(TODAY, 'lunch', {
        id: 1,
        foodId: 'ai_1_0',
        name: 'Egg omelette',
        category: 'protein',
        source: 'ai',
        grams: 170,
        calories: 245,
        protein: 20,
        carbs: 2,
        fats: 17,
        timestamp: '2026-01-02T12:00:00.000Z',
      });
      get().addFoodEntry(TODAY, 'lunch', {
        id: 1,
        name: 'Home soup',
        grams: null,
        calories: 90,
        protein: 4,
        carbs: 10,
        fats: 3,
        timestamp: '2026-01-01T12:00:00.000Z',
      });
    });
    const dinner = () => get().userData.nutritionData[TODAY].dinner ?? [];
    const dialogOf = async (name: string) =>
      (await screen.findByRole('heading', { name })).closest('[role="dialog"]');

    await user.click(
      await screen.findByRole('button', { name: /^Calories today,.*Add meal$/ })
    );
    await user.click(await screen.findByRole('button', { name: 'Dinner' }));
    await user.click(await screen.findByRole('button', { name: 'Recents' }));

    // A weighed food opens the portion picker on its last amount.
    await user.click(
      await screen.findByRole('button', { name: /Egg omelette/ })
    );
    expect(await screen.findByText('For 170g:')).toBeInTheDocument();
    expect(dinner()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Log entry' }));
    await waitFor(() => expect(dinner()).toHaveLength(1));
    expect(dinner()[0]).toMatchObject({
      foodId: 'ai_1_0',
      name: 'Egg omelette',
      category: 'protein',
      source: 'ai',
      grams: 170,
      calories: 245,
    });
    await waitFor(() => expect(screen.queryByText('For 170g:')).toBeNull());

    // A weightless food opens the Manual Entry form filled in.
    await user.click(screen.getByRole('button', { name: /Home soup/ }));
    const form = await dialogOf('Manual Food Entry');
    expect(
      within(form as HTMLElement).getByDisplayValue('Home soup')
    ).toBeInTheDocument();
    expect(dinner()).toHaveLength(1);

    await user.click(
      within(form as HTMLElement).getByRole('button', { name: 'Log entry' })
    );
    await waitFor(() => expect(dinner()).toHaveLength(2));
    expect(dinner()[1]).toMatchObject({
      name: 'Home soup',
      grams: null,
      calories: 90,
    });
    expect(dinner()[1].id).not.toBe(dinner()[0].id);
  });

  it('saves custom foods into store, surfaces them in local search, and keeps them searchable across reloads', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp();
    await hydrateStore();
    await findTabBar();

    // Open Food Search for Lunch.
    await user.click(
      await screen.findByRole('button', {
        name: /^Calories today, 0 of \d+ kcal\. Add meal$/,
      })
    );
    await user.click(await screen.findByRole('button', { name: 'Lunch' }));
    expect(
      await screen.findByRole('heading', { name: 'Add Food' })
    ).toBeInTheDocument();

    // Open Add Custom Food, enter name + category + calories via wheel picker.
    await user.click(screen.getByRole('button', { name: 'Add Food' }));
    expect(
      await screen.findByRole('heading', { name: 'Add Custom Food' })
    ).toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText("e.g., Mom's Chicken Curry"),
      'Zesty Turkey Chili'
    );
    await user.click(screen.getByRole('button', { name: /^Proteins$/i }));
    await user.click(
      screen.getByRole('button', { name: 'Open calories picker' })
    );
    const pickerTitle = await screen.findByRole('heading', {
      name: /^Calories$/i,
    });
    const pickerDialog = pickerTitle.closest<HTMLElement>('[role="dialog"]');
    await user.click(within(pickerDialog!).getByText('25'));
    await user.click(
      within(pickerDialog!).getByRole('button', { name: /^save$/i })
    );

    await user.click(screen.getByRole('button', { name: /^save food$/i }));

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Add Custom Food' })
      ).toBeNull()
    );

    // Persisted in store favourites with its tags and surfaced right away in Local search.
    expect(
      get().foodFavourites.some(
        (fav) =>
          fav.name === 'Zesty Turkey Chili' &&
          fav.isCustom === true &&
          fav.tags?.includes('custom')
      )
    ).toBe(true);
    expect(
      await screen.findByText('Saved "Zesty Turkey Chili"')
    ).toBeInTheDocument();
    expect(await screen.findByText('Zesty Turkey Chili')).toBeInTheDocument();

    // Simulate a cold app remount (ephemeral session customFoods resets to []
    // while persisted store favourites remain).
    const persistedUserData = get().userData;
    unmount();
    useEnergyMapStore.setState({ ...INITIAL_STATE, isLoaded: false });
    renderApp();
    await act(async () => {
      useEnergyMapStore.setState({
        userData: persistedUserData,
        foodFavourites: persistedUserData.foodFavourites,
        recipes: persistedUserData.recipes,
        isLoaded: true,
      });
    });
    await findTabBar();

    await user.click(
      await screen.findByRole('button', {
        name: /^Calories today, 0 of \d+ kcal\. Add meal$/,
      })
    );
    await user.click(await screen.findByRole('button', { name: 'Lunch' }));
    expect(
      await screen.findByRole('heading', { name: 'Add Food' })
    ).toBeInTheDocument();

    // Searching in Local still finds the custom food after reload.
    await user.type(
      screen.getByPlaceholderText('Search local foods...'),
      'Zesty Turkey'
    );
    expect(await screen.findByText('Zesty Turkey Chili')).toBeInTheDocument();
  });

  it('saves a recipe from Add Custom Food, surfaces it in search, and dismisses the numeric wheel on Android back', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    // Seed one favourite food so the recipe ingredient picker has a pickable ingredient.
    act(() => {
      get().addFoodFavourite({
        foodId: 'user_seed_beef',
        name: 'Lean Ground Beef',
        category: 'protein',
        grams: 100,
        calories: 200,
        protein: 26,
        carbs: 0,
        fats: 10,
        isCustom: true,
        source: 'user',
        per100g: { calories: 200, protein: 26, carbs: 0, fats: 10 },
        portions: [],
      });
    });

    const pressAndroidBack = async () => {
      let handler: PluginCallback | undefined;
      await waitFor(() => {
        handler = AppMock.addListener.mock.calls.find(
          ([event]) => event === 'backButton'
        )?.[1];
        expect(handler).toBeTypeOf('function');
      });
      act(() => handler!());
    };

    await user.click(
      await screen.findByRole('button', {
        name: /^Calories today, 0 of \d+ kcal\. Add meal$/,
      })
    );
    await user.click(await screen.findByRole('button', { name: 'Lunch' }));
    await user.click(await screen.findByRole('button', { name: 'Add Food' }));

    // Open a numeric picker and press Android back: only the wheel picker closes.
    await user.click(
      screen.getByRole('button', { name: 'Open calories picker' })
    );
    expect(
      await screen.findByRole('heading', { name: /^Calories$/i })
    ).toBeInTheDocument();
    await pressAndroidBack();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /^Calories$/i })).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Add Custom Food' })
    ).toBeInTheDocument();

    // Switch to Recipe mode, pick the seeded ingredient, and save.
    await user.click(screen.getByRole('button', { name: /^Recipe$/i }));
    await user.type(
      screen.getByPlaceholderText('e.g., Beef bowl'),
      'Quick Beef Bowl'
    );
    await user.click(screen.getByRole('button', { name: /add ingredient/i }));
    const pickerHeading = await screen.findByRole('heading', {
      name: 'Add ingredient',
    });
    const pickerDialog = pickerHeading.closest<HTMLElement>('[role="dialog"]');
    const ingredientCard = await within(pickerDialog!).findByText(
      'Lean Ground Beef'
    );
    await user.click(ingredientCard);
    await user.click(
      await screen.findByRole('button', { name: /add to recipe/i })
    );
    await user.click(
      within(pickerDialog!).getByRole('button', { name: /^Done$/i })
    );

    await user.click(screen.getByRole('button', { name: /^save recipe$/i }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'New Recipe' })).toBeNull()
    );

    expect(
      get().recipes.some((recipe) => recipe.name === 'Quick Beef Bowl')
    ).toBe(true);
    expect(
      await screen.findByText('Saved recipe "Quick Beef Bowl"')
    ).toBeInTheDocument();
    expect(await screen.findByText('Quick Beef Bowl')).toBeInTheDocument();

    // Local search renders recipes like normal food items (no inline edit button).
    expect(
      screen.queryByRole('button', { name: /edit recipe quick beef bowl/i })
    ).toBeNull();

    // Favorites tab keeps both custom foods and recipes, and editing lives here.
    await user.click(screen.getByRole('button', { name: /^Favorites$/i }));
    expect(await screen.findByText('Lean Ground Beef')).toBeInTheDocument();
    expect(screen.getByText('Quick Beef Bowl')).toBeInTheDocument();

    // Edit the normal custom food right from Favorites.
    await user.click(
      screen.getByRole('button', { name: 'Edit custom food Lean Ground Beef' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Edit Custom Food' })
    ).toBeInTheDocument();
    const customNameInput = screen.getByPlaceholderText(
      "e.g., Mom's Chicken Curry"
    );
    await user.clear(customNameInput);
    await user.type(customNameInput, 'Extra Lean Beef');
    await user.click(screen.getByRole('button', { name: /^save changes$/i }));

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Edit Custom Food' })
      ).toBeNull()
    );
    expect(await screen.findByText('Extra Lean Beef')).toBeInTheDocument();
    expect(
      get().foodFavourites.filter((fav) => fav.foodId === 'user_seed_beef')
    ).toHaveLength(1);
    expect(
      get().foodFavourites.find((fav) => fav.foodId === 'user_seed_beef')?.name
    ).toBe('Extra Lean Beef');

    // Edit the recipe right from Favorites too.
    await user.click(
      screen.getByRole('button', { name: 'Edit recipe Quick Beef Bowl' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Edit Recipe' })
    ).toBeInTheDocument();
    const recipeNameInput = screen.getByPlaceholderText('e.g., Beef bowl');
    await user.clear(recipeNameInput);
    await user.type(recipeNameInput, 'Power Beef Bowl');
    await user.click(screen.getByRole('button', { name: /^save changes$/i }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Edit Recipe' })).toBeNull()
    );
    expect(await screen.findByText('Power Beef Bowl')).toBeInTheDocument();
    expect(
      get().recipes.some((recipe) => recipe.name === 'Power Beef Bowl')
    ).toBe(true);
  });

  it('opens Calorie Stats from both TrackerScreen and Tracker Calendar and stacks back cleanly', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    // Navigate to Tracker and open Calorie Stats directly from the split pill.
    await tapTab(user, 'Tracker');
    await user.click(screen.getByRole('button', { name: 'Stats' }));

    expect(
      await screen.findByRole('heading', { name: 'Calorie Stats' })
    ).toBeInTheDocument();

    // Closing returns to Tracker.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Calorie Stats' })
      ).toBeNull()
    );

    // Open Tracker Calendar, then open Calorie Stats from its footer.
    await user.click(screen.getByRole('button', { name: 'Calendar' }));
    const calendarDialog = await screen.findByRole('dialog');
    await within(calendarDialog).findByRole('heading', { name: 'Food' });
    await user.click(
      within(calendarDialog).getByRole('button', { name: 'Calorie Stats' })
    );

    const statsHeading = await screen.findByRole('heading', {
      name: 'Calorie Stats',
    });
    const statsDialog = statsHeading.closest<HTMLElement>('[role="dialog"]');
    expect(statsDialog).toBeInTheDocument();

    // Closing Calorie Stats returns to Tracker Calendar underneath.
    await user.click(
      within(statsDialog!).getByRole('button', { name: 'Back' })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Calorie Stats' })
      ).toBeNull()
    );
    expect(
      within(calendarDialog).getByRole('heading', { name: 'Food' })
    ).toBeInTheDocument();

    // Going to a day leaves both for the Tracker.
    await user.click(
      within(calendarDialog).getByRole('button', { name: 'Calorie Stats' })
    );
    await screen.findByRole('heading', { name: 'Calorie Stats' });
    await user.click(screen.getByRole('button', { name: 'Log food' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('goes from Calorie Stats to the food calendar and back without stacking more', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await tapTab(user, 'Tracker');
    await user.click(screen.getByRole('button', { name: 'Stats' }));
    await screen.findByRole('heading', { name: 'Calorie Stats' });

    await user.click(
      screen.getByRole('button', { name: 'Open food calendar' })
    );
    const calendar = (
      await screen.findByRole('heading', { name: 'Food' })
    ).closest<HTMLElement>('[role="dialog"]')!;
    await user.click(
      within(calendar).getByRole('button', { name: 'Calorie Stats' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Food' })).toBeNull()
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      screen.getByRole('heading', { name: 'Calorie Stats' })
    ).toBeInTheDocument();

    // Picking a day in the calendar leaves both for the Tracker.
    await user.click(
      screen.getByRole('button', { name: 'Open food calendar' })
    );
    await screen.findByRole('heading', { name: 'Food' });
    await user.click(
      screen.getByRole('button', { name: 'Jump to current month' })
    );
    await user.click(
      await screen.findByRole('button', { name: /^Log food for / })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens unified Calorie Map from Home with Edit Ranges header button and inline target controls', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await user.click(
      screen.getByRole('button', { name: /Choose & compare daily targets/i })
    );
    expect(
      await screen.findByRole('button', { name: 'Edit Ranges' })
    ).toBeInTheDocument();
    expect(screen.getByText('Step-Based Targets')).toBeInTheDocument();
  });

  it('opens Goal picker and Calorie Map from Settings Food & Macros and persists the selected target', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(true);

    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open Food & Macros' })
    );

    // Open Goal picker on top of Settings, pick Lean Bulk, and save.
    await user.click(screen.getByRole('button', { name: 'Open goal picker' }));
    const goalHeading = await screen.findByRole('heading', {
      name: 'Select Goal',
    });
    const goalDialog = goalHeading.closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(goalDialog!).getByRole('button', { name: /Lean Bulk/ })
    );
    await user.click(
      within(goalDialog!).getByRole('button', { name: 'Switch Goal' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Select Goal' })).toBeNull()
    );
    expect(get().userData.selectedGoal).toBe('bulking');

    // Open unified Calorie Map on top of Settings, pick Daily Step Target (locks in active fallback), and close back to Settings.
    await user.click(screen.getByRole('button', { name: 'Open Calorie Map' }));
    const editRangesBtn = await screen.findByRole('button', {
      name: 'Edit Ranges',
    });
    const targetDialog = editRangesBtn.closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(targetDialog!).getByRole('button', {
        name: 'Select Daily Step Goal',
      })
    );
    await waitFor(() =>
      expect(get().userData.calorieTargetSelection.type).toBe('step_goal')
    );

    await user.click(
      within(targetDialog!).getByRole('button', { name: 'Back' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Edit Ranges' })).toBeNull()
    );

    expect(
      screen.getByRole('button', { name: 'Open Calorie Map' })
    ).toHaveTextContent('10,000 steps · daily target');
  });

  it('opens the in-app notification center from the header bell, tracks unread badge, and deep-links on tap', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(true);

    // Header bell sits alongside Settings and opens the compact overlay first.
    await user.click(
      await screen.findByRole('button', { name: 'Open notifications' })
    );
    expect(
      await screen.findByTestId('notifications-overlay')
    ).toBeInTheDocument();
    expect(screen.getByText('Notifications are off')).toBeInTheDocument();

    // Enable in-app notifications right from the empty state, then close back to header.
    await user.click(
      screen.getByRole('button', { name: 'Enable in-app notifications' })
    );
    expect(get().userData.notifications.enabled).toBe(true);
    expect(get().userData.notifications.inApp.enabled).toBe(true);

    await user.click(
      screen.getByRole('button', { name: 'Close notifications' })
    );
    await waitFor(() =>
      expect(screen.queryByTestId('notifications-overlay')).toBeNull()
    );

    // Push an in-app notification -> header bell shows unread badge & live banner.
    await act(async () => {
      await pushInAppNotification({
        id: 'step_check_in:test',
        dedupeKey: 'step_check_in:test',
        kind: IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN,
        title: 'Step goal check-in',
        body: '2,000 steps left to hit your 10,000 goal today.',
        channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
        extra: { route: NOTIFICATION_ROUTES.OPEN_STEP_TRACKER },
      });
    });

    const bellWithBadge = await screen.findByRole('button', {
      name: /Open notifications \(\d+ unread\)/,
    });
    expect(bellWithBadge).toBeInTheDocument();

    // Reopen overlay and tap the item -> marks read, closes overlay, opens Step Tracker.
    await user.click(bellWithBadge);
    const notifDialog = (
      await screen.findByTestId('notifications-overlay')
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(notifDialog!).getByRole('button', { name: /^Step goal check-in/ })
    );

    expect(
      await screen.findByRole('heading', { name: 'Step Tracker' })
    ).toBeInTheDocument();
  });

  it('counts the evening reminder down from the target the app shows', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await tapTab(user, 'Tracker');

    const { notifications } = get().userData;
    await act(async () => {
      get().handleUserDataChange('notifications', {
        ...notifications,
        enabled: true,
      });
      get().addFoodEntry(TODAY, 'lunch', {
        id: 'evening-entry',
        name: 'Chicken breast, raw',
        grams: 150,
        calories: 500,
        timestamp: Date.now(),
      } as FoodEntry);
    });

    const rangeLine = await screen.findByTestId('tracker-calorie-range');
    const [low, high] = rangeLine.textContent
      .match(/([\d,]+) – ([\d,]+)/)!
      .slice(1)
      .map((value) => Number(value.replaceAll(',', '')));
    const remaining = ((low + high) / 2 - 500).toLocaleString('en-US');

    // No arguments, as the notification center calls it: the target has to
    // come from what the app shows.
    let plan: Awaited<ReturnType<typeof reconcileNotifications>>;
    await act(async () => {
      plan = await reconcileNotifications();
    });
    expect(
      plan!.scheduled.find((item) => item.title === 'Evening review')!.body
    ).toBe(`1 meal logged (500 kcal) · ${remaining} kcal remaining vs target.`);
  });

  it('opens CalorieMapModal from Home and peels child modal then CalorieMapModal on Android back', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await user.click(
      screen.getByRole('button', { name: /Choose & compare daily targets/i })
    );
    const editRangesBtn = await screen.findByRole('button', {
      name: 'Edit Ranges',
    });

    await user.click(editRangesBtn);
    expect(
      await screen.findByRole('heading', { name: 'Step Ranges' })
    ).toBeInTheDocument();

    let handler: PluginCallback | undefined;
    await waitFor(() => {
      handler = AppMock.addListener.mock.calls.find(
        ([event]) => event === 'backButton'
      )?.[1];
      expect(handler).toBeTypeOf('function');
    });

    // First back closes Step Ranges, keeping Calorie Map open.
    act(() => handler!());
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Step Ranges' })).toBeNull()
    );
    expect(
      screen.getByRole('button', { name: 'Edit Ranges' })
    ).toBeInTheDocument();

    // Second back closes Calorie Map modal.
    act(() => handler!());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Edit Ranges' })).toBeNull()
    );
  });

  it('drills into Steps, Workout, and Cardio hubs under the persistent Activity top bar and returns via Back or Android back', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await tapTab(user, 'Activity');

    // 1. Steps hero -> StepsHubScreen under persistent Activity bar, and Tracker opens StepTrackerModal
    await user.click(screen.getByRole('button', { name: 'Open Hub' }));
    expect(
      await screen.findByRole('heading', { name: 'Activity / Steps', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to Activity' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Customize Activity order' })
    ).not.toBeInTheDocument();

    // Open Step Tracker fullscreen modal from StepsHubScreen
    // The hub's content mounts a frame after its title.
    await user.click(
      await screen.findByRole('button', { name: 'Open Step Tracker' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Step Tracker' })
    ).toBeInTheDocument();

    let handler: PluginCallback | undefined;
    await waitFor(() => {
      handler = AppMock.addListener.mock.calls.find(
        ([event]) => event === 'backButton'
      )?.[1];
      expect(handler).toBeTypeOf('function');
    });

    // Android back closes Step Tracker, keeping StepsHubScreen open
    act(() => handler!());
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Step Tracker' })).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Activity / Steps', level: 1 })
    ).toBeInTheDocument();

    // Tapping persistent Back button returns to Activity hero stack
    await user.click(screen.getByRole('button', { name: 'Back to Activity' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Activity / Steps', level: 1 })
      ).toBeNull()
    );
    expect(
      screen.getByRole('button', { name: 'Customize Activity order' })
    ).toBeInTheDocument();

    // 2. Workouts hero -> WorkoutHubScreen -> Android back returns to Activity hero stack
    const workoutsHero = (
      await screen.findByRole('heading', { name: 'Workouts' })
    ).closest('[role="button"]');
    await user.click(workoutsHero!);
    expect(await screen.findByText("Today's Sessions")).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Activity / Workouts', level: 1 })
    ).toBeInTheDocument();

    act(() => handler!());
    await waitFor(() =>
      expect(screen.queryByText("Today's Sessions")).toBeNull()
    );
    expect(
      screen.getByRole('button', { name: 'Log workout' })
    ).toBeInTheDocument();

    // 3. Cardio hero -> CardioHubScreen -> Back button returns to Activity hero stack
    const cardioHero = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest('[role="button"]');
    await user.click(cardioHero!);
    expect(await screen.findByText("Today's Sessions")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to Activity' }));
    await waitFor(() =>
      expect(screen.queryByText("Today's Sessions")).toBeNull()
    );
    expect(
      screen.getByRole('button', { name: 'Log cardio' })
    ).toBeInTheDocument();
  });

  it('keeps the Cardio hero hint dismissed after opening its hub and returning', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await tapTab(user, 'Activity');

    const cardioHero = await waitFor(() => {
      const hero = screen
        .getByRole('heading', { name: 'Cardio' })
        .closest('[role="button"]');
      expect(
        hero!.querySelector('[data-card-hint-footer="activityCardio"]')
      ).toHaveTextContent('Cardio hub');
      return hero;
    });

    await user.click(cardioHero!);
    expect(await screen.findByText("Today's Sessions")).toBeInTheDocument();
    expect(get().cardHintsSeen.activityCardio).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Back to Activity' }));
    await waitFor(() =>
      expect(screen.queryByText("Today's Sessions")).toBeNull()
    );

    const returnedCardioHero = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest('[role="button"]');
    expect(
      returnedCardioHero!.querySelector(
        '[data-card-hint-footer="activityCardio"]'
      )
    ).toBeNull();
    expect(
      returnedCardioHero!.querySelector(
        '[data-card-hint-anchor="activityCardio"]'
      )
    ).toBeInTheDocument();
  });

  it('opens QuickTrainingModal and QuickCardioModal from Home Quick Start shortcuts', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await user.click(screen.getByRole('button', { name: /Start Workout/i }));
    const trainingHeading = await screen.findByRole('heading', {
      name: 'Add Quick Training',
    });
    expect(trainingHeading).toBeInTheDocument();
    await user.click(
      within(trainingHeading.closest('[role="dialog"]')!).getByRole('button', {
        name: /Cancel/i,
      })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Add Quick Training' })
      ).toBeNull()
    );

    await user.click(screen.getByRole('button', { name: /Start Cardio/i }));
    expect(
      await screen.findByRole('heading', { name: 'Add Quick Cardio' })
    ).toBeInTheDocument();
  });

  it("navigates from Today's Activity Burn segments on the Activity bar to their hubs", async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    act(() => {
      const store = get();
      store.saveStepEntry({ date: TODAY, steps: 6000 });
      store.addTrainingSession({
        date: TODAY,
        type: store.userData.selectedTrainingType,
        activeDurationSeconds: 3600,
      });
      store.addCardioSession({
        date: TODAY,
        type: 'treadmill_run',
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'moderate',
      });
    });

    await tapTab(user, 'Activity');
    await user.click(
      await screen.findByRole('button', { name: 'Open Steps hub' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Activity / Steps', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to Activity' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to Activity' }));
    await user.click(
      await screen.findByRole('button', { name: 'Open Workout hub' })
    );
    expect(
      await screen.findByText('Strength sessions & training history')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to Activity' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to Activity' }));
    await user.click(
      await screen.findByRole('button', { name: 'Open Cardio hub' })
    );
    expect(
      await screen.findByText('Cardio sessions & activity history')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to Activity' })
    ).toBeInTheDocument();
  });

  it('drills into PhaseDetailScreen under the persistent Logbook top bar and returns via Back or Android back', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    act(() => {
      get().startPhase(
        makePhase({ name: 'Spring Cut', startDate: TODAY }, { from: TODAY })
      );
    });

    await tapTab(user, 'Logbook');
    const logbookSlide = screen
      .getByRole('heading', { name: 'Logbook', level: 1 })
      .closest<HTMLElement>('.carousel-slide');
    const phaseCard = await within(logbookSlide!).findByRole('button', {
      name: /Spring Cut/,
    });
    await user.click(phaseCard);

    expect(
      screen.getByRole('heading', { name: 'Logbook / Phase', level: 1 })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Spring Cut', level: 2 })
    ).toBeInTheDocument();
    expect(await screen.findByText('Assessment')).toBeInTheDocument();

    // Persistent Back button returns to Logbook list
    await user.click(screen.getByRole('button', { name: 'Back to Logbook' }));
    await waitFor(() => expect(screen.queryByText('Assessment')).toBeNull());
    expect(
      screen.getByRole('button', { name: 'New Phase' })
    ).toBeInTheDocument();

    // Re-open phase detail and return via Android hardware back
    await user.click(
      await within(logbookSlide!).findByRole('button', { name: /Spring Cut/ })
    );
    expect(await screen.findByText('Assessment')).toBeInTheDocument();

    let handler: PluginCallback | undefined;
    await waitFor(() => {
      handler = AppMock.addListener.mock.calls.find(
        ([event]) => event === 'backButton'
      )?.[1];
      expect(handler).toBeTypeOf('function');
    });

    act(() => handler!());
    await waitFor(() => expect(screen.queryByText('Assessment')).toBeNull());
    expect(
      screen.getByRole('button', { name: 'New Phase' })
    ).toBeInTheDocument();
  });

  it('hides the status bar vignette behind an ActivityDayModal opened from the Steps hub', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    const { container } = renderApp();
    await hydrateStore();
    await findTabBar();
    const vignette = () => container.querySelector('.status-bar-vignette');

    await tapTab(user, 'Activity');
    await user.click(screen.getByRole('button', { name: 'Open Hub' }));
    const dayDetails = await screen.findByRole('button', {
      name: 'Day details',
    });
    expect(vignette()).toHaveAttribute('data-hidden', 'false');

    await user.click(dayDetails);
    expect(await screen.findByText('Activity log')).toBeInTheDocument();
    expect(vignette()).toHaveAttribute('data-hidden', 'true');
  });

  it('hides the status bar vignette behind a phase sheet opened from Phase Detail', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    const { container } = renderApp();
    await hydrateStore();
    await findTabBar();
    const vignette = () => container.querySelector('.status-bar-vignette');

    act(() => {
      get().startPhase(
        makePhase({ name: 'Spring Cut', startDate: TODAY }, { from: TODAY })
      );
    });

    await tapTab(user, 'Logbook');
    const logbookSlide = screen
      .getByRole('heading', { name: 'Logbook', level: 1 })
      .closest<HTMLElement>('.carousel-slide');
    expect(logbookSlide).not.toBeNull();
    await user.click(
      await within(logbookSlide!).findByRole('button', { name: /Spring Cut/ })
    );
    const aboutPhases = await screen.findByRole('button', {
      name: 'About phases',
    });
    expect(vignette()).toHaveAttribute('data-hidden', 'false');

    await user.click(aboutPhases);
    expect(
      await screen.findByRole('heading', { name: 'Phases', level: 3 })
    ).toBeInTheDocument();
    expect(vignette()).toHaveAttribute('data-hidden', 'true');
  });

  it('keeps the status bar vignette hidden and dismisses EPOC and Custom TDEE Modifier info modals on Escape and backdrop click', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    const { container } = renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(false);
    const vignette = () => container.querySelector('.status-bar-vignette');

    await user.click(
      await screen.findByRole('button', { name: /Swipe between screens/ })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open Metabolic Adjustments' })
    );

    const openAndCheckDismissal = async (
      triggerName: string,
      closeLabel: string
    ) => {
      await user.click(
        await screen.findByRole('button', { name: triggerName })
      );
      await screen.findByRole('button', {
        name: closeLabel,
      });
      expect(vignette()).toHaveAttribute('data-hidden', 'true');

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: closeLabel })).toBeNull()
      );

      await user.click(
        await screen.findByRole('button', { name: triggerName })
      );
      const reopenedClose = await screen.findByRole('button', {
        name: closeLabel,
      });
      const dialog = reopenedClose.closest<HTMLElement>('[role="dialog"]');
      expect(dialog).not.toBeNull();
      fireEvent.click(dialog!);
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: closeLabel })).toBeNull()
      );
      // Confirm parent Settings modal stays open behind it.
      expect(
        screen.getByRole('button', { name: triggerName })
      ).toBeInTheDocument();
    };

    await openAndCheckDismissal('EPOC (Post-Exercise Burn)', 'Close EPOC info');
    await openAndCheckDismissal(
      'Custom TDEE Modifier',
      'Close custom TDEE modifier info'
    );
  });

  it('invokes onClose on Escape and backdrop click for EpocInfoModal and CustomTdeeModifierInfoModal', () => {
    const epocClose = vi.fn();
    const { unmount: unmountEpoc } = render(
      <EpocInfoModal isOpen isClosing={false} onClose={epocClose} />
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(epocClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(epocClose).toHaveBeenCalledTimes(2);
    unmountEpoc();

    const modifierClose = vi.fn();
    render(
      <CustomTdeeModifierInfoModal
        isOpen
        isClosing={false}
        onClose={modifierClose}
      />
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(modifierClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(modifierClose).toHaveBeenCalledTimes(2);
  });

  it('clears yesterday selection when opening Ledger Calendar after standalone DayLedgerModal', async () => {
    const user = userEvent.setup();
    const yesterday = getWindowDateKeys(TODAY, 2)[0];
    renderApp();
    await hydrateStore();
    await findTabBar();

    act(() => {
      get().handleUserDataChange('dailySnapshots', {
        [yesterday]: {
          date: yesterday,
          tdee: 2500,
          intake: 2150,
          deficit: 350,
          goalAtSnapshot: 'cutting',
          goalTarget: 300,
          bmr: 1650,
          stepCalories: 400,
          trainingBurn: 450,
          cardioBurn: 0,
          tef: 0,
          epoc: 0,
          stepCount: 8000,
          isTrainingDay: true,
        },
      } as unknown as DailySnapshots);
    });

    await tapTab(user, 'Logbook');
    await user.click(
      await screen.findByRole('button', { name: /^Yesterday,/ })
    );

    expect(await screen.findByText('Day summary')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Day summary')).toBeNull());

    await user.click(screen.getByRole('button', { name: /^Daily Balance,/ }));
    expect(await screen.findByText('Month balance')).toBeInTheDocument();

    const previewBtn = screen.getByText('View day summary').closest('button');
    expect(previewBtn).toHaveAttribute('aria-hidden', 'true');
  });

  it('links a day between the Ledger and Activity sheets without stacking them', async () => {
    const user = userEvent.setup();
    const [dayBefore, yesterday] = getWindowDateKeys(TODAY, 3);
    renderApp();
    await hydrateStore();
    await findTabBar();
    const day = (date: string, tdee: number) => ({
      [date]: { date, tdee, intake: 2150, deficit: tdee - 2150 },
    });
    act(() => {
      get().handleUserDataChange('dailySnapshots', {
        ...day(dayBefore, 2400),
        ...day(yesterday, 2500),
      } as unknown as DailySnapshots);
    });

    await tapTab(user, 'Logbook');
    await user.click(
      await screen.findByRole('button', { name: /^Yesterday,/ })
    );
    await screen.findByText('Day summary');
    await user.click(screen.getByRole('button', { name: /^Activity.*steps/ }));
    expect(await screen.findByText('Activity log')).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(2);

    // Back to the Ledger sheet underneath, now on the day Activity moved to.
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    await user.click(screen.getByRole('button', { name: /^Energy balance/ }));
    await waitFor(() => expect(screen.queryByText('Activity log')).toBeNull());
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toHaveTextContent('2,400');
  });

  it('opens Rolling Energy Balance from the Daily Ledger calendar and closes it before the calendar on back', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    await tapTab(user, 'Logbook');
    await user.click(
      await screen.findByRole('button', { name: /^Daily Balance/ })
    );
    expect(await screen.findByText('Month balance')).toBeInTheDocument();

    const calendarDialog = screen.getByRole('dialog');
    await user.click(
      within(calendarDialog).getByRole('button', { name: 'Rolling balance' })
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Rolling Energy Balance',
        level: 3,
      })
    ).toBeInTheDocument();

    let handler: PluginCallback | undefined;
    await waitFor(() => {
      handler = AppMock.addListener.mock.calls.find(
        ([event]) => event === 'backButton'
      )?.[1];
      expect(handler).toBeTypeOf('function');
    });

    // Back closes the stacked stats page first; the ledger calendar stays open.
    act(() => handler!());
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', {
          name: 'Rolling Energy Balance',
          level: 3,
        })
      ).toBeNull()
    );
    expect(screen.getByText('Month balance')).toBeInTheDocument();
  });

  it('shows Undo banner after switching goal and restores both selectedGoal and goalChangedAt on Undo', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(true);

    const originalChangedAt = Date.now() - 41 * 86_400_000;
    act(() => {
      get().setSelectedGoal('cutting', originalChangedAt);
    });
    expect(get().userData.selectedGoal).toBe('cutting');
    expect(get().userData.goalChangedAt).toBe(originalChangedAt);

    // Open Settings -> Food & Macros -> Goal picker
    await user.click(
      await screen.findByRole('button', { name: 'Open settings' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'Open Food & Macros' })
    );
    await user.click(screen.getByRole('button', { name: 'Open goal picker' }));

    const goalHeading = await screen.findByRole('heading', {
      name: 'Select Goal',
    });
    const goalDialog = goalHeading.closest<HTMLElement>('[role="dialog"]');
    expect(
      within(goalDialog!).getByRole('button', { name: 'Current Goal' })
    ).toBeDisabled();

    await user.click(
      within(goalDialog!).getByRole('button', { name: /Lean Bulk/ })
    );
    expect(
      within(goalDialog!).getByText(/Resets your Day \d+ counter to Day 1/)
    ).toBeInTheDocument();

    await user.click(
      within(goalDialog!).getByRole('button', { name: 'Switch Goal' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Select Goal' })).toBeNull()
    );

    expect(get().userData.selectedGoal).toBe('bulking');
    expect(get().userData.goalChangedAt).not.toBe(originalChangedAt);

    const undoBanner = await screen.findByRole('region', {
      name: 'Goal switch undo',
    });
    expect(
      within(undoBanner).getByText('Switched to Lean Bulk')
    ).toBeInTheDocument();
    expect(
      within(undoBanner).getByText(/Undo to restore Moderate Cut · Day \d+/)
    ).toBeInTheDocument();

    await user.click(within(undoBanner).getByRole('button', { name: 'Undo' }));

    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'Goal switch undo' })
      ).toBeNull()
    );
    expect(get().userData.selectedGoal).toBe('cutting');
    expect(get().userData.goalChangedAt).toBe(originalChangedAt);
  });

  it('shows food log toasts on log, edit, delete, meal delete, and rapid coalesced logs', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();
    await setSwipeHintSeen(true);

    // Seed two favourites and one existing lunch entry so we exercise:
    // 1) rapid coalesced quick-adds, 2) edit via FoodEntryModal, 3) delete entry, 4) delete meal.
    act(() => {
      get().addFoodFavourite({
        id: 'fav-chicken',
        name: 'Chicken breast',
        grams: 170,
        calories: 287,
        protein: 52,
        carbs: 0,
        fats: 6,
      } as FoodFavourite);
      get().addFoodFavourite({
        id: 'fav-rice',
        name: 'Jasmine rice',
        grams: 150,
        calories: 195,
        protein: 4,
        carbs: 42,
        fats: 0,
      } as FoodFavourite);
      get().addFoodEntry(TODAY, 'dinner', {
        id: 7001,
        name: 'Greek yogurt',
        grams: null,
        calories: 140,
        protein: 15,
        carbs: 8,
        fats: 4,
        timestamp: `${TODAY}T18:00:00.000Z`,
      });
    });

    // Open Meal flow -> Lunch -> Favorites -> log via portion picker twice (coalesced)
    await user.click(
      await screen.findByRole('button', { name: /^Calories today,.*Add meal$/ })
    );
    await user.click(await screen.findByRole('button', { name: 'Lunch' }));
    await screen.findByRole('heading', { name: 'Add Food' });

    await user.click(screen.getByRole('button', { name: /^Favorites$/i }));
    await user.click(await screen.findByText('Chicken breast'));
    expect(await screen.findByText('For 170g:')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Log entry' }));

    const toast = await screen.findByTestId('food-log-toast');
    expect(
      within(toast).getByText('Logged Chicken breast')
    ).toBeInTheDocument();
    expect(
      within(toast).getByText('Lunch · 170 g · 287 kcal')
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('For 170g:')).toBeNull());

    // Log Jasmine rice immediately via Log & exit -> coalesces into 2 foods
    await user.click(await screen.findByText('Jasmine rice'));
    expect(await screen.findByText('For 150g:')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Log & exit' }));

    await waitFor(() =>
      expect(
        within(screen.getByTestId('food-log-toast')).getByText('Logged 2 foods')
      ).toBeInTheDocument()
    );
    expect(
      within(screen.getByTestId('food-log-toast')).getByText('Lunch · 482 kcal')
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Add Food' })).toBeNull()
    );

    // Switch to Tracker screen, expand Dinner, and edit Greek yogurt (manual entry)
    await tapTab(user, 'Tracker');
    const dinnerHeader = await screen.findByRole('button', { name: /Dinner/ });
    await user.click(dinnerHeader);

    const dinnerCard = dinnerHeader.closest<HTMLElement>('div.rounded-xl');
    const entryRow = within(dinnerCard!)
      .getByText('Greek yogurt')
      .closest<HTMLElement>('div.bg-surface-highlight');
    const entryButtons = within(entryRow!).getAllByRole('button');
    // Edit button is first, Delete button is second
    await user.click(entryButtons[0]);

    const form = (
      await screen.findByRole('heading', { name: 'Edit Food Entry' })
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(within(form!).getByRole('button', { name: 'Save entry' }));

    await waitFor(() =>
      expect(
        within(screen.getByTestId('food-log-toast')).getByText(
          'Updated Greek yogurt'
        )
      ).toBeInTheDocument()
    );
    expect(
      within(screen.getByTestId('food-log-toast')).getByText(
        'Dinner · 140 kcal'
      )
    ).toBeInTheDocument();

    // Delete Greek yogurt entry -> Removed toast
    const updatedRow = within(dinnerCard!)
      .getByText('Greek yogurt')
      .closest<HTMLElement>('div.bg-surface-highlight');
    const updatedButtons = within(updatedRow!).getAllByRole('button');
    await user.click(updatedButtons[1]);

    const deleteFoodDialog = (
      await screen.findByRole('heading', { name: 'Delete Food Entry' })
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(deleteFoodDialog!).getByRole('button', { name: 'Delete' })
    );

    await waitFor(() =>
      expect(
        within(screen.getByTestId('food-log-toast')).getByText(
          'Removed Greek yogurt'
        )
      ).toBeInTheDocument()
    );
    expect(
      within(screen.getByTestId('food-log-toast')).getByText('Dinner')
    ).toBeInTheDocument();

    // Delete entire Lunch meal -> Removed Lunch · 2 foods
    const lunchHeader = await screen.findByRole('button', { name: /Lunch/ });
    await user.click(within(lunchHeader).getByTitle('Delete meal'));

    const deleteMealDialog = (
      await screen.findByRole('heading', { name: 'Delete Entire Meal' })
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(deleteMealDialog!).getByRole('button', { name: 'Delete All' })
    );

    await waitFor(() =>
      expect(
        within(screen.getByTestId('food-log-toast')).getByText('Removed Lunch')
      ).toBeInTheDocument()
    );
    expect(
      within(screen.getByTestId('food-log-toast')).getByText('2 foods')
    ).toBeInTheDocument();
  });

  it('immediately updates Home hero, Calorie Map, and AppHeader when cardio, NEAT override, weight, training edit, EPOC, or Smart TEF change', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await findTabBar();

    const readHeroCalories = () =>
      Number(
        screen
          .getByTestId('goal-plan-calories')
          .textContent.replace(/[^\d]/g, '')
      );
    const readHeaderTdee = () => {
      const header = document.querySelector('header');
      const match = header?.textContent.match(/Burned · ≈([\d,]+)\s*kcal/);
      return match ? Number(match[1].replace(/,/g, '')) : null;
    };
    const readRangeTarget = (rangeLabel: string) => {
      const btn = screen.getByRole('button', {
        name: `Select ${rangeLabel} range`,
      });
      const match = btn.textContent.match(/([\d,]+)\s*kcal/);
      return match ? Number(match[1].replace(/,/g, '')) : null;
    };

    // Start with a training session so editing it keeps selectedDay === 'training'.
    let trainingSessionId!: EntityId;
    act(() => {
      get().addTrainingSession({
        date: TODAY,
        type: 'trainingtype_1',
        activeDurationSeconds: 3600,
        effortType: 'intensity',
      });
      trainingSessionId = get().userData.trainingSessions[0].id;
    });

    // Switch to Tracker so AppHeader renders today's live burned TDEE while
    // Home's Goal hero stays mounted in the carousel alongside Calorie Map.
    await tapTab(user, 'Tracker');
    await user.click(screen.getByTestId('tracker-target-cue'));
    await screen.findByRole('button', { name: 'Edit Ranges' });

    const baselineHero = readHeroCalories();
    const baselineRange = readRangeTarget('10k');
    const baselineHeader = readHeaderTdee();
    expect(baselineHero).toBeGreaterThan(0);
    expect(baselineRange).toBeGreaterThan(0);
    expect(baselineHeader).toBeGreaterThan(0);

    // 1. Adding a cardio session updates Home hero, Calorie Map, and AppHeader.
    act(() => {
      get().addCardioSession({
        date: TODAY,
        type: 'bike_stationary',
        activeDurationSeconds: 2700,
        intensity: 'vigorous',
        effortType: 'intensity',
      });
    });

    await waitFor(() => {
      expect(readHeroCalories()).toBeGreaterThan(baselineHero);
      expect(readRangeTarget('10k')).toBeGreaterThan(baselineRange!);
      expect(readHeaderTdee()).toBeGreaterThan(baselineHeader!);
    });
    const afterCardioHero = readHeroCalories();
    const afterCardioRange = readRangeTarget('10k');
    const afterCardioHeader = readHeaderTdee();

    // 2. Editing an existing training session (still a training day) updates all three.
    act(() => {
      const session = get().userData.trainingSessions.find(
        (item) => item.id === trainingSessionId
      );
      get().updateTrainingSession(trainingSessionId, {
        ...session,
        activeDurationSeconds: 7200,
      });
    });

    await waitFor(() => {
      expect(readHeroCalories()).toBeGreaterThan(afterCardioHero);
      expect(readRangeTarget('10k')).toBeGreaterThan(afterCardioRange!);
      expect(readHeaderTdee()).toBeGreaterThan(afterCardioHeader!);
    });
    const afterTrainingEditHero = readHeroCalories();
    const afterTrainingEditRange = readRangeTarget('10k');
    const afterTrainingEditHeader = readHeaderTdee();

    // 3. Applying today's NEAT override updates all three.
    act(() => {
      get().setDailyNeatOverride(TODAY, {
        multiplier: 0.55,
        presetKey: 'custom',
        label: 'High NEAT',
      });
    });

    await waitFor(() => {
      expect(readHeroCalories()).toBeGreaterThan(afterTrainingEditHero);
      expect(readRangeTarget('10k')).toBeGreaterThan(afterTrainingEditRange!);
      expect(readHeaderTdee()).toBeGreaterThan(afterTrainingEditHeader!);
    });
    const afterNeatHero = readHeroCalories();
    const afterNeatRange = readRangeTarget('10k');
    const afterNeatHeader = readHeaderTdee();

    // 4. Updating weight via saveWeightEntry updates all three.
    act(() => {
      get().saveWeightEntry({ date: TODAY, weight: 95 });
    });

    await waitFor(() => {
      expect(readHeroCalories()).toBeGreaterThan(afterNeatHero);
      expect(readRangeTarget('10k')).toBeGreaterThan(afterNeatRange!);
      expect(readHeaderTdee()).toBeGreaterThan(afterNeatHeader!);
    });
    const afterWeightHero = readHeroCalories();
    const afterWeightRange = readRangeTarget('10k');
    const afterWeightHeader = readHeaderTdee();

    // 5. Toggling EPOC off lowers all three.
    act(() => {
      get().handleUserDataChange('epocEnabled', false);
    });

    await waitFor(() => {
      expect(readHeroCalories()).toBeLessThan(afterWeightHero);
      expect(readRangeTarget('10k')).toBeLessThan(afterWeightRange!);
      expect(readHeaderTdee()).toBeLessThan(afterWeightHeader!);
    });
    const afterEpocOffHero = readHeroCalories();
    const afterEpocOffRange = readRangeTarget('10k');
    const afterEpocOffHeader = readHeaderTdee();

    // 6. Toggling Smart TEF on updates all three.
    act(() => {
      get().handleUserDataChange('smartTefEnabled', true);
    });

    await waitFor(() => {
      expect(readHeroCalories()).not.toBe(afterEpocOffHero);
      expect(readRangeTarget('10k')).not.toBe(afterEpocOffRange);
      expect(readHeaderTdee()).not.toBe(afterEpocOffHeader);
    });
  });

  it('hides redundant Change Target inside Calorie Map Breakdown and shows it from Home Breakdown', async () => {
    const user = userEvent.setup();
    renderApp();
    await hydrateStore();
    await setSwipeHintSeen(true);

    // 1. Opened from Home -> Change Target is shown and opens Calorie Map.
    await user.click(
      await screen.findByRole('button', { name: /Tap for breakdown/i })
    );
    const changeTargetFromHome = await screen.findByRole('button', {
      name: /Change Target/i,
    });
    await user.click(changeTargetFromHome);

    const editRangesBtn = await screen.findByRole('button', {
      name: 'Edit Ranges',
    });
    const calorieMapDialog =
      editRangesBtn.closest<HTMLElement>('[role="dialog"]');
    expect(calorieMapDialog).toBeInTheDocument();

    // 2. Opened from inside Calorie Map -> Change Target is hidden (redundant).
    const breakdownButtons = await within(calorieMapDialog!).findAllByRole(
      'button',
      {
        name: /Breakdown/i,
      }
    );
    await user.click(breakdownButtons[0]);

    const closeBtn = await screen.findByRole('button', { name: 'Close' });
    expect(
      screen.queryByRole('button', { name: /Change Target/i })
    ).not.toBeInTheDocument();

    await user.click(closeBtn);
    expect(screen.getAllByRole('button', { name: 'Edit Ranges' })).toHaveLength(
      1
    );
  });
});
