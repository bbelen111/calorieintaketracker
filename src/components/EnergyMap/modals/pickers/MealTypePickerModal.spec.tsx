import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS,
  MealTypePickerModal,
} from './MealTypePickerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { MEAL_TYPE_ORDER } from '../../../../constants/meal/mealTypes.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import type { DateKey } from '../../../../types/primitives.ts';

const INITIAL_STATE = useEnergyMapStore.getState();

describe('MealTypePickerModal', () => {
  beforeEach(() => {
    useEnergyMapStore.setState({
      ...INITIAL_STATE,
      userData: {
        ...INITIAL_STATE.userData,
        foodSearchDefaultEntry: 'search_local',
      },
    });
  });

  afterEach(() => {
    useEnergyMapStore.setState(INITIAL_STATE);
  });

  it('renders Select Meal header, all meal rows, and compact item count pills only for logged meals', () => {
    render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        mealTypeItemCounts={{ breakfast: 1, afternoon_snack: 3 }}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Select Meal' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Food search default settings: Search · Local',
      })
    ).toHaveTextContent('Local');

    const breakfastButton = screen.getByRole('button', {
      name: /Breakfast/i,
    });
    expect(within(breakfastButton).getByText('1 item')).toBeInTheDocument();

    const afternoonSnackButton = screen.getByRole('button', {
      name: /Afternoon Snack/i,
    });
    expect(
      within(afternoonSnackButton).getByText('3 items')
    ).toBeInTheDocument();

    const lunchButton = screen.getByRole('button', { name: 'Lunch' });
    expect(within(lunchButton).queryByText(/item/i)).toBeNull();

    // All canonical meal types plus the settings pill and Cancel button.
    expect(MEAL_TYPE_ORDER).toHaveLength(7);
  });

  it('invokes onSelect and closes when a meal is tapped', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Dinner' }));

    expect(onSelect).toHaveBeenCalledWith('dinner');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches the default Food Search start from the header pill menu', async () => {
    const user = userEvent.setup();
    const setFoodSearchDefaultEntry = vi.fn((next: string) => {
      useEnergyMapStore.setState((state) => ({
        userData: {
          ...state.userData,
          foodSearchDefaultEntry: next,
        },
      }));
    });
    useEnergyMapStore.setState({ setFoodSearchDefaultEntry });

    render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const settingsPill = screen.getByRole('button', {
      name: 'Food search default settings: Search · Local',
    });
    await user.click(settingsPill);

    const menu = screen.getByRole('menu', {
      name: 'Default Food Search start',
    });
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(
      FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.length
    );
    expect(
      within(menu).getByRole('menuitemradio', { name: /Search · Local/i })
    ).toHaveAttribute('aria-checked', 'true');

    await user.click(
      within(menu).getByRole('menuitemradio', { name: /AI Chat/i })
    );

    expect(setFoodSearchDefaultEntry).toHaveBeenCalledWith('chat');
    expect(
      screen.getByRole('button', {
        name: 'Food search default settings: AI Chat',
      })
    ).toHaveTextContent('AI Chat');
  });

  it('shows a past date as the calendar chip and hides it for today', () => {
    const { unmount } = render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        dateKey={'2020-01-15' as DateKey}
      />
    );

    const chip = screen.getByText(/2020/);
    expect(chip).toHaveClass(
      'rounded-full',
      'text-accent-blue',
      'bg-accent-blue/10'
    );
    expect(chip.querySelector('svg')).not.toBeNull();
    unmount();

    const today = getTodayDateKey();
    render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        dateKey={today}
      />
    );
    expect(screen.queryByText(new RegExp(today.slice(0, 4)))).toBeNull();
  });

  it('closes without selecting when Cancel is clicked', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <MealTypePickerModal
        isOpen
        isClosing={false}
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
