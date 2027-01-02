import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsModal } from './SettingsModal.tsx';
import { getSettingsParentPage } from '../../../../utils/settings/settingsNavigation.ts';
import { exportAllDataAsJSON } from '../../../../utils/export.ts';
import { buildFullExportPayload } from '../../../../utils/data/fullExport.ts';
import {
  connectHeartRateSync,
  resetHeartRateSyncState,
} from '../../../../services/heartRateSync.ts';
import { resetNotificationState } from '../../../../services/notifications.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { HealthConnectStatus } from '../../../../constants/health/healthSources.ts';
import {
  CapacitorMock,
  HealthMock,
} from '../../../../tests/mocks/capacitor.ts';
import type { Mock } from 'vitest';
import type { ComponentProps } from 'react';
import type { UserEvent } from '@testing-library/user-event';
import type { UserData } from '../../../../types/userData.ts';
import type { Loose } from '../../../../tests/types.ts';

vi.mock('../../../../utils/export.ts', () => ({
  exportAllDataAsJSON: vi.fn(),
}));

const createUserData = (overrides: Loose<UserData> = {}): Loose<UserData> => ({
  age: 32,
  gender: 'male',
  height: 180,
  weight: 82,
  theme: 'dark',
  bodyFatTrackingEnabled: true,
  activityPresets: { training: 'default', rest: 'default' },
  activityMultipliers: { training: 0.2, rest: 0.22 },
  epocEnabled: true,
  epocCarryoverHours: 6,
  smartTefEnabled: false,
  adaptiveThermogenesisEnabled: false,
  ...overrides,
});

const SettingsHarness = ({
  onCancel = vi.fn(),
  onFieldChange = vi.fn(),
  onDailyActivityClick = vi.fn(),
  openers = {},
  info = {},
  stepSync = null,
  calorieTargetCalories = 2500,
  calorieTargetLabel = '12k steps',
  isGoalSetByPhase = false,
  userData = createUserData(),
}: {
  onCancel?: Mock;
  onFieldChange?: Mock;
  onDailyActivityClick?: Mock;
  openers?: Record<string, Mock>;
  info?: Record<string, Mock>;
  stepSync?: object | null;
  calorieTargetCalories?: number;
  calorieTargetLabel?: string;
  isGoalSetByPhase?: boolean;
  userData?: Loose<UserData>;
}) => {
  const [activePage, setActivePage] = useState('home');
  const handleBack = () => {
    const parent = getSettingsParentPage(activePage);
    if (parent) {
      setActivePage(parent);
      return;
    }
    onCancel();
  };

  return (
    <SettingsModal
      isOpen
      isClosing={false}
      activePage={activePage}
      onNavigate={setActivePage}
      onRequestBack={handleBack}
      userData={userData as UserData}
      bmr={1800}
      weightEntries={[]}
      bodyFatEntries={[]}
      calorieTargetCalories={calorieTargetCalories}
      calorieTargetLabel={calorieTargetLabel}
      isGoalSetByPhase={isGoalSetByPhase}
      stepSync={stepSync as ComponentProps<typeof SettingsModal>['stepSync']}
      actions={{
        onFieldChange,
        openers: {
          agePicker: vi.fn(),
          heightPicker: vi.fn(),
          manageWeight: vi.fn(),
          manageBodyFat: vi.fn(),
          dailyActivity: onDailyActivityClick,
          epocWindowPicker: vi.fn(),
          stepGoalPicker: vi.fn(),
          goalPicker: vi.fn(),
          calorieMap: vi.fn(),
          macroPicker: vi.fn(),
          clearCachedFoods: vi.fn(),
          ...openers,
        },
        info: {
          bmr: vi.fn(),
          goal: vi.fn(),
          neat: vi.fn(),
          tef: vi.fn(),
          adaptiveThermogenesis: vi.fn(),
          epoc: vi.fn(),
          ...info,
        },
        lifecycle: { cancel: onCancel },
        navigation: {
          activePage,
          navigate: setActivePage,
          back: handleBack,
        },
      }}
    />
  );
};

describe('SettingsModal segmented navigation', () => {
  it('opens on a simple list of Settings buttons', () => {
    render(<SettingsHarness />);

    const categoryNavigation = screen.getByRole('navigation', {
      name: 'Settings categories',
    });
    expect(categoryNavigation).toBeInTheDocument();
    expect(categoryNavigation).not.toHaveTextContent(
      /Personal details|01|02|03|04/
    );
    expect(screen.getAllByRole('heading', { name: 'Settings' })).toHaveLength(
      1
    );
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it.each([
    ['Open Profile & Health', 'Profile & Health', /^Age$/],
    ['Open Units', 'Units', 'Body weight'],
    ['Open Appearance', 'Appearance', 'Color theme'],
    ['Open Home & Tips', 'Home & Tips', 'Live preview'],
    ['Open Navigation', 'Navigation', 'Page order'],
    ['Open Activity & Steps', 'Activity & Steps', /Daily NEAT/],
    [
      'Open Metabolic Adjustments',
      'Metabolic Adjustments',
      /EPOC \(Post-Exercise Burn\)/,
    ],
    ['Open Food & Macros', 'Food & Macros', 'Food search opens in'],
    ['Open Notifications', 'Notifications', 'Enable notifications'],
    ['Open Integrations', 'Integrations', 'Devices'],
  ])(
    '%s shows the %s page and Back returns to the list',
    async (buttonName, pageTitle, contentMatcher) => {
      const user = userEvent.setup();
      render(<SettingsHarness />);

      await user.click(screen.getByRole('button', { name: buttonName }));

      expect(
        screen.getByRole('heading', { name: pageTitle })
      ).toBeInTheDocument();
      expect(screen.getByText(contentMatcher)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect(
        screen.getByRole('navigation', { name: 'Settings categories' })
      ).toBeInTheDocument();
    }
  );

  it('applies profile and appearance changes immediately through the existing callback', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);

    await user.click(
      screen.getByRole('button', { name: 'Open Profile & Health' })
    );
    await user.click(screen.getByRole('button', { name: 'Female' }));
    expect(onFieldChange).toHaveBeenCalledWith('gender', 'female');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));
    await user.click(screen.getByRole('button', { name: 'Forest' }));

    expect(onFieldChange).toHaveBeenLastCalledWith('theme', 'forest');
  });

  it('offers Text size and Density on the Appearance page and reports each choice', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);

    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));

    expect(screen.getByText('Text size')).toBeInTheDocument();
    expect(screen.getByText('Density')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Large' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('fontScale', 'large');

    await user.click(screen.getByRole('button', { name: 'Largest' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('fontScale', 'xlarge');

    await user.click(screen.getByRole('button', { name: 'Compact' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('uiDensity', 'compact');

    await user.click(screen.getByRole('button', { name: 'Comfortable' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('uiDensity', 'comfortable');
  });

  it('shows the stored text size and density as pressed, and Default when unset or invalid', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <SettingsHarness
        userData={createUserData({ fontScale: 'small', uiDensity: 'compact' })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));

    expect(screen.getByRole('button', { name: 'Small' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    unmount();

    // Unset (an older profile) and corrupt values both read as Default.
    render(
      <SettingsHarness userData={createUserData({ fontScale: 'galactic' })} />
    );
    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));

    const defaults = screen.getAllByRole('button', { name: 'Default' });
    expect(defaults).toHaveLength(2); // one per row
    defaults.forEach((button) =>
      expect(button).toHaveAttribute('aria-pressed', 'true')
    );
  });

  it('offers an Animations preference and reports each choice', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);

    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));
    expect(screen.getByText('Animations')).toBeInTheDocument();
    // "Auto" also exists in the Color theme row, so scope to the group.
    const animations = within(
      screen.getByRole('group', { name: 'Animations' })
    );

    await user.click(animations.getByRole('button', { name: 'Full' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('motionPreference', 'full');

    await user.click(animations.getByRole('button', { name: 'Reduced' }));
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'motionPreference',
      'reduced'
    );

    await user.click(animations.getByRole('button', { name: 'Off' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('motionPreference', 'off');

    await user.click(animations.getByRole('button', { name: 'Auto' }));
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'motionPreference',
      'system'
    );
  });

  it('keeps Home layout and Tips out of Appearance', async () => {
    const user = userEvent.setup();
    render(<SettingsHarness />);

    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));

    expect(screen.getByText('Color theme')).toBeInTheDocument();
    expect(screen.getByText('Animations')).toBeInTheDocument();
    expect(screen.queryByText('Live preview')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Show all tips again' })
    ).toBeNull();
  });

  it('shows live preview and currently showing rows on Home & Tips and opens the metric picker for any slot', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);

    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));

    expect(screen.getByText('Live preview')).toBeInTheDocument();
    expect(
      screen.getByText('Tap anything with a dashed outline to change it.')
    ).toBeInTheDocument();

    // Out of the box: Calories, Weight, Body fat.
    expect(
      screen.getByRole('button', { name: 'Edit top tile: Calories' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Edit left tile: Weight' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Edit right tile: Body fat' })
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: 'Top tile: Calories' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Left tile: Weight' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Right tile: Body fat' })
    ).toBeInTheDocument();

    // Tap the dashed top tile in the live preview to open Choose a metric.
    await user.click(
      screen.getByRole('button', { name: 'Edit top tile: Calories' })
    );
    expect(
      screen.getByRole('heading', { name: 'Choose a metric' })
    ).toBeInTheDocument();

    const slotGroup = screen.getByRole('group', { name: 'Home slot' });
    const slotTabs = within(slotGroup);
    const slidingPill = slotGroup.querySelector('[aria-hidden="true"]');
    expect(slidingPill).toHaveStyle({ transform: 'translateX(0%)' });
    expect(slotTabs.getByRole('button', { name: 'Top tile' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      within(screen.getByRole('group', { name: 'Food' })).getByRole('button', {
        name: /^Calories(?! left)/,
      })
    ).toHaveAttribute('aria-pressed', 'true');

    // Selecting stays on the picker so the user can configure all 3 slots in one go.
    await user.click(
      within(screen.getByRole('group', { name: 'Activity' })).getByRole(
        'button',
        { name: /^Steps/ }
      )
    );
    expect(onFieldChange).toHaveBeenLastCalledWith('heroActionMetric', 'steps');
    expect(
      screen.getByRole('heading', { name: 'Choose a metric' })
    ).toBeInTheDocument();

    // Switch to Left tile and Right tile in-place via the animated 3-way toggle.
    await user.click(slotTabs.getByRole('button', { name: 'Left tile' }));
    expect(slidingPill).toHaveStyle({ transform: 'translateX(100%)' });
    expect(
      within(screen.getByRole('group', { name: 'Body' })).getByRole('button', {
        name: /^Weight/,
      })
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(
      within(screen.getByRole('group', { name: 'Food' })).getByRole('button', {
        name: /^Protein/,
      })
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'heroTileLeftMetric',
      'protein'
    );

    await user.click(slotTabs.getByRole('button', { name: 'Right tile' }));
    expect(slidingPill).toHaveStyle({ transform: 'translateX(200%)' });
    expect(
      within(screen.getByRole('group', { name: 'Body' })).getByRole('button', {
        name: /^Body fat/,
      })
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(
      within(screen.getByRole('group', { name: 'Activity' })).getByRole(
        'button',
        { name: /^Streak/ }
      )
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'heroTileRightMetric',
      'streak'
    );
  });

  it('tags a metric another Home slot shows and lets you pick it anyway (a swap or move)', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);

    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    await user.click(
      screen.getByRole('button', { name: 'Right tile: Body fat' })
    );

    // Weight is in Left tile -> tagged with compact swap badge and still clickable.
    const weight = within(
      screen.getByRole('group', { name: 'Body' })
    ).getByRole('button', { name: /^Weight/ });
    expect(weight).toHaveTextContent('In left tile');
    expect(weight).not.toHaveTextContent('swaps');
    expect(weight).toBeEnabled();
    await user.click(weight);
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'heroTileRightMetric',
      'weight'
    );

    const calories = within(
      screen.getByRole('group', { name: 'Food' })
    ).getByRole('button', { name: /^Calories(?! left)/ });
    expect(calories).toHaveTextContent('In top tile');
  });

  it('offers Weight and disables Body fat on all three tiles while tracking is off', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({ bodyFatTrackingEnabled: false })}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    // Right tile (Body Fat by default) shows what Home really shows while tracking is off.
    expect(
      screen.getByRole('button', { name: 'Right tile: Today’s balance' })
    ).toBeInTheDocument();

    // Open Top tile picker, then switch through Left and Right tile.
    await user.click(
      screen.getByRole('button', { name: 'Top tile: Calories' })
    );
    const slotTabs = within(screen.getByRole('group', { name: 'Home slot' }));
    for (const tabName of ['Top tile', 'Left tile', 'Right tile']) {
      if (tabName !== 'Top tile') {
        await user.click(slotTabs.getByRole('button', { name: tabName }));
      }
      const bodyForTile = within(screen.getByRole('group', { name: 'Body' }));
      expect(
        bodyForTile.getByRole('button', { name: /^Weight/ })
      ).toBeEnabled();
      expect(
        bodyForTile.getByRole('button', { name: /^Resting HR/ })
      ).toBeEnabled();
      const bodyFat = bodyForTile.getByRole('button', { name: /^Body fat/ });
      expect(bodyFat).toBeDisabled();
      expect(bodyFat).toHaveTextContent('Tracking off');
    }
    expect(
      within(screen.getByRole('group', { name: 'Trends' })).getByRole(
        'button',
        { name: /^Today’s balance/ }
      )
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('steps back from Choose a metric to Home & Tips, then to the hub, then closes', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<SettingsHarness onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    await user.click(screen.getByRole('button', { name: 'Left tile: Weight' }));
    expect(
      screen.getByRole('heading', { name: 'Choose a metric' })
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(
      screen.getByRole('heading', { name: 'Home & Tips' })
    ).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      screen.getByRole('navigation', { name: 'Settings categories' })
    ).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows the stored Animations preference as pressed, and Auto when unset or invalid', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <SettingsHarness userData={createUserData({ motionPreference: 'off' })} />
    );
    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));

    expect(
      within(screen.getByRole('group', { name: 'Animations' })).getByRole(
        'button',
        { name: 'Off' }
      )
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(screen.getByRole('group', { name: 'Animations' })).getByRole(
        'button',
        { name: 'Auto' }
      )
    ).toHaveAttribute('aria-pressed', 'false');
    unmount();

    render(
      <SettingsHarness
        userData={createUserData({ motionPreference: 'ludicrous' })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));
    expect(
      within(screen.getByRole('group', { name: 'Animations' })).getByRole(
        'button',
        { name: 'Auto' }
      )
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps Activity & Steps and calorie adjustment controls on their own pages', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const onDailyActivityClick = vi.fn();
    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        onDailyActivityClick={onDailyActivityClick}
        userData={createUserData({ smartTefEnabled: true })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Activity & Steps' })
    );
    expect(screen.getAllByText('(BMR + NEAT)', { exact: false }).length).toBe(
      2
    );
    await user.click(screen.getByRole('button', { name: /Training Day/ }));
    expect(onDailyActivityClick).toHaveBeenLastCalledWith('training');
    await user.click(screen.getByRole('button', { name: /Rest Day/ }));
    expect(onDailyActivityClick).toHaveBeenLastCalledWith('rest');
    expect(onDailyActivityClick).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(
      screen.getByRole('button', { name: 'Open Metabolic Adjustments' })
    );

    expect(screen.getByText('EPOC (Post-Exercise Burn)')).toBeInTheDocument();
    expect(screen.getByText('Smart TEF', { exact: true })).toBeInTheDocument();
    expect(
      screen.getByText('Adaptive Thermogenesis', { exact: true })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Custom TDEE Modifier', { exact: true })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Toggle EPOC' }));
    expect(onFieldChange).toHaveBeenCalledWith('epocEnabled', false);
  });

  it('toggles Custom TDEE Modifier, reveals formatted chip, and opens picker & info modals', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const customTdeeModifierPicker = vi.fn();
    const customTdeeModifierInfo = vi.fn();

    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        openers={{ customTdeeModifierPicker }}
        info={{ customTdeeModifier: customTdeeModifierInfo }}
        userData={createUserData({
          customTdeeModifierEnabled: true,
          customTdeeModifierPercent: 10,
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Metabolic Adjustments' })
    );

    const toggle = screen.getByRole('switch', {
      name: 'Toggle Custom TDEE Modifier',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    const pickerBtn = screen.getByRole('button', {
      name: 'Open custom TDEE modifier picker',
    });
    expect(pickerBtn).toHaveTextContent('+10%');
    await user.click(pickerBtn);
    expect(customTdeeModifierPicker).toHaveBeenCalledTimes(1);

    await user.click(toggle);
    expect(onFieldChange).toHaveBeenCalledWith(
      'customTdeeModifierEnabled',
      false
    );

    await user.click(
      screen.getByRole('button', { name: 'Custom TDEE Modifier' })
    );
    expect(customTdeeModifierInfo).toHaveBeenCalledTimes(1);
  });

  it('opens the step goal and step range editors from Activity & Steps', async () => {
    const user = userEvent.setup();
    const stepGoalPicker = vi.fn();
    const stepRanges = vi.fn();
    render(
      <SettingsHarness
        openers={{ stepGoalPicker, stepRanges }}
        userData={createUserData({
          stepGoal: 12000,
          stepRanges: ['<10k', '10k', '>20k'],
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Activity & Steps' })
    );

    const goalButton = screen.getByRole('button', {
      name: 'Open step goal picker',
    });
    expect(goalButton).toHaveTextContent(/12,000 steps/);
    await user.click(goalButton);
    expect(stepGoalPicker).toHaveBeenCalledTimes(1);

    expect(
      screen.queryByRole('button', { name: 'Open step ranges' })
    ).not.toBeInTheDocument();
  });

  it('lets all seen tips be shown again from one row on Home & Tips and disables when all are pending', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const { unmount } = render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        userData={createUserData({
          hasSeenSwipeHint: true,
          hasSeenMacroHint: false,
          hasSeenPinHint: true,
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const resetButton = screen.getByRole('button', {
      name: 'Show all tips again',
    });
    expect(resetButton).toBeEnabled();
    expect(resetButton).toHaveTextContent('Show all again');

    await user.click(resetButton);
    expect(onFieldChange).toHaveBeenCalledWith('hasSeenSwipeHint', false);
    expect(onFieldChange).toHaveBeenCalledWith('hasSeenPinHint', false);
    expect(onFieldChange).not.toHaveBeenCalledWith('hasSeenMacroHint', false);
    unmount();

    // None seen yet: all tips are already pending, so there is nothing to reset.
    render(
      <SettingsHarness
        userData={createUserData({
          hasSeenSwipeHint: false,
          hasSeenMacroHint: false,
          hasSeenPinHint: false,
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const disabledButton = screen.getByRole('button', {
      name: 'Show all tips again',
    });
    expect(disabledButton).toBeDisabled();
    expect(disabledButton).toHaveTextContent('All pending');
  });

  it('lets all seen card hints be shown again from a separate row on Home & Tips and disables when none are seen', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const { unmount } = render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        userData={createUserData({
          cardHintsSeen: { activityCardio: true, homeGoal: true },
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const resetButton = screen.getByRole('button', {
      name: 'Show all card hints again',
    });
    expect(resetButton).toBeEnabled();
    expect(resetButton).toHaveTextContent('Card hints');
    expect(resetButton).toHaveTextContent('Show all again');

    await user.click(resetButton);
    expect(onFieldChange).toHaveBeenCalledTimes(1);
    expect(onFieldChange).toHaveBeenCalledWith('cardHintsSeen', {});
    unmount();

    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        userData={createUserData({ cardHintsSeen: {} })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const disabledButton = screen.getByRole('button', {
      name: 'Show all card hints again',
    });
    expect(disabledButton).toBeDisabled();
    expect(disabledButton).toHaveTextContent('All pending');
  });

  it('toggles the Home goal card phase prompt from Home & Tips', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const { unmount } = render(
      <SettingsHarness onFieldChange={onFieldChange} />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const toggle = screen.getByRole('switch', { name: 'Start a phase prompt' });
    // On by default, including for profiles saved before the setting existed.
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(onFieldChange).toHaveBeenCalledWith('homePhasePromptEnabled', false);
    unmount();

    render(
      <SettingsHarness
        userData={createUserData({ homePhasePromptEnabled: false })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    expect(
      screen.getByRole('switch', { name: 'Start a phase prompt' })
    ).toHaveAttribute('aria-checked', 'false');
  });

  it('toggles the Calorie Map target switch confirmation from Home & Tips', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const { unmount } = render(
      <SettingsHarness onFieldChange={onFieldChange} />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    const toggle = screen.getByRole('switch', {
      name: 'Confirm calorie target switch',
    });
    // On by default, including for profiles saved before the setting existed.
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(onFieldChange).toHaveBeenCalledWith(
      'confirmCalorieTargetSwitch',
      false
    );
    unmount();

    render(
      <SettingsHarness
        userData={createUserData({ confirmCalorieTargetSwitch: false })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));
    expect(
      screen.getByRole('switch', { name: 'Confirm calorie target switch' })
    ).toHaveAttribute('aria-checked', 'false');
  });

  describe('body fat accuracy warning', () => {
    const openProfile = async (overrides: Loose<UserData>) => {
      const user = userEvent.setup();
      const onFieldChange = vi.fn();
      render(
        <SettingsHarness
          onFieldChange={onFieldChange}
          userData={createUserData(overrides)}
        />
      );
      await user.click(
        screen.getByRole('button', { name: 'Open Profile & Health' })
      );
      await user.click(
        screen.getByRole('switch', { name: 'Toggle body fat tracking' })
      );
      return { user, onFieldChange };
    };
    const title = 'Body fat readings are rough';

    it('warns before turning tracking on', async () => {
      const { user, onFieldChange } = await openProfile({
        bodyFatTrackingEnabled: false,
      });
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(onFieldChange).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(onFieldChange.mock.calls).toEqual([
        ['bodyFatTrackingEnabled', true],
      ]);
      await waitFor(() =>
        expect(screen.queryByText(title)).not.toBeInTheDocument()
      );
    });

    it('silences itself only when turned on with the box ticked', async () => {
      const { user, onFieldChange } = await openProfile({
        bodyFatTrackingEnabled: false,
      });
      await user.click(screen.getByRole('checkbox'));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onFieldChange).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(screen.queryByText(title)).not.toBeInTheDocument()
      );

      await user.click(
        screen.getByRole('switch', { name: 'Toggle body fat tracking' })
      );
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      await user.click(screen.getByRole('checkbox'));
      await user.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(onFieldChange.mock.calls).toEqual([
        ['confirmBodyFatTracking', false],
        ['bodyFatTrackingEnabled', true],
      ]);
    });

    it.each([
      [false, { bodyFatTrackingEnabled: true }],
      [true, { bodyFatTrackingEnabled: false, confirmBodyFatTracking: false }],
    ])(
      'sets tracking to %s at once when no warning is due',
      async (next, overrides) => {
        const { onFieldChange } = await openProfile(overrides);
        expect(screen.queryByText(title)).not.toBeInTheDocument();
        expect(onFieldChange).toHaveBeenCalledWith(
          'bodyFatTrackingEnabled',
          next
        );
      }
    );

    it('can be brought back from Home & Tips', async () => {
      const user = userEvent.setup();
      const onFieldChange = vi.fn();
      render(
        <SettingsHarness
          onFieldChange={onFieldChange}
          userData={createUserData({ confirmBodyFatTracking: false })}
        />
      );
      await user.click(
        screen.getByRole('button', { name: 'Open Home & Tips' })
      );
      const toggle = screen.getByRole('switch', {
        name: 'Body fat accuracy warning',
      });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      await user.click(toggle);
      expect(onFieldChange).toHaveBeenCalledWith(
        'confirmBodyFatTracking',
        true
      );
    });
  });

  it('reorders Home screen cards via keyboard and resets to default order from Home & Tips', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const { unmount } = render(
      <SettingsHarness onFieldChange={onFieldChange} />
    );

    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));

    const list = screen.getByRole('list', { name: 'Home screen order' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Goal Progress'),
      expect.stringContaining('Quick Start'),
      expect.stringContaining('Calorie Map'),
    ]);

    const resetButton = screen.getByRole('button', {
      name: 'Reset home screen order',
    });
    expect(resetButton).toBeDisabled();

    const calorieMapHandle = screen.getByRole('button', {
      name: 'Move Calorie Map, slot 3 of 3. Drag, or use the up and down arrow keys.',
    });
    calorieMapHandle.focus();
    await user.keyboard('{ArrowUp}');

    expect(onFieldChange).toHaveBeenCalledWith('homeSectionOrder', [
      'progress',
      'calorieMap',
      'quickStart',
    ]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Calorie Map moved to slot 2 of 3.'
    );
    unmount();

    const onResetFieldChange = vi.fn();
    render(
      <SettingsHarness
        onFieldChange={onResetFieldChange}
        userData={createUserData({
          homeSectionOrder: ['calorieMap', 'quickStart', 'progress'],
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Open Home & Tips' }));

    const customList = screen.getByRole('list', { name: 'Home screen order' });
    expect(
      within(customList)
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    ).toEqual([
      expect.stringContaining('Calorie Map'),
      expect.stringContaining('Quick Start'),
      expect.stringContaining('Goal Progress'),
    ]);

    const enabledReset = screen.getByRole('button', {
      name: 'Reset home screen order',
    });
    expect(enabledReset).toBeEnabled();
    await user.click(enabledReset);

    expect(onResetFieldChange).toHaveBeenCalledWith('homeSectionOrder', [
      'progress',
      'quickStart',
      'calorieMap',
    ]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Default Home order restored.'
    );
  });

  it('exposes food search, macro and cached-food controls on Food & Macros', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const macroPicker = vi.fn();
    const clearCachedFoods = vi.fn();
    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        openers={{ macroPicker, clearCachedFoods }}
        userData={createUserData({
          foodSearchDefaultEntry: 'favourites',
          macroRecommendationSplit: { protein: 0.3, carbs: 0.4, fats: 0.3 },
          macroLocks: { protein: 150, carbs: null, fats: null },
          cachedFoods: [{ id: 'a' }, { id: 'b' }],
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    const entryGroup = within(
      screen.getByRole('group', { name: 'Food search default view' })
    );
    expect(
      entryGroup.getByRole('button', { name: 'Favorites' })
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(
      entryGroup.getByRole('button', { name: 'Search · Online' })
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'foodSearchDefaultEntry',
      'search_online'
    );

    const macroButton = screen.getByRole('button', {
      name: 'Open macro split picker',
    });
    expect(macroButton).toHaveTextContent('P 30% · C 40% · F 30%');
    expect(macroButton).toHaveTextContent('1 macro locked to grams');
    await user.click(macroButton);
    expect(macroPicker).toHaveBeenCalledTimes(1);

    expect(screen.getByText(/2 foods saved/)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Clear cached foods' })
    );
    expect(clearCachedFoods).toHaveBeenCalledTimes(1);
  });

  it('lets the user pick the Daily Ledger on-target range on Food & Macros', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        userData={createUserData({ onTargetToleranceKcal: 150 })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    const range = within(
      screen.getByRole('group', { name: 'On-target range' })
    );
    expect(range.getByRole('button', { name: '±150' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(range.getByRole('button', { name: '±100' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(
      screen.getByText(/Relaxed: a day counts as on target/)
    ).toBeInTheDocument();

    await user.click(range.getByRole('button', { name: '±50' }));
    expect(onFieldChange).toHaveBeenLastCalledWith('onTargetToleranceKcal', 50);
  });

  it('falls back to the default on-target range for a corrupt value', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({
          onTargetToleranceKcal: 'wide' as unknown as number,
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    expect(
      within(screen.getByRole('group', { name: 'On-target range' })).getByRole(
        'button',
        { name: '±100' }
      )
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables Clear cached foods when nothing is cached and falls back to Local search', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({ foodSearchDefaultEntry: 'nonsense' })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    expect(
      screen.getByRole('button', { name: 'Clear cached foods' })
    ).toBeDisabled();
    expect(
      within(
        screen.getByRole('group', { name: 'Food search default view' })
      ).getByRole('button', { name: 'Search · Local' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens Goal and Calorie Map from Food & Macros and names the phase that sets the goal', async () => {
    const user = userEvent.setup();
    const goalPicker = vi.fn();
    const calorieMap = vi.fn();
    const { unmount } = render(
      <SettingsHarness
        openers={{ goalPicker, calorieMap }}
        calorieTargetCalories={2850}
        calorieTargetLabel="10,000 steps · daily target"
        userData={createUserData({ selectedGoal: 'bulking' })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    const goalButton = screen.getByRole('button', { name: 'Open goal picker' });
    expect(goalButton).toBeEnabled();
    expect(goalButton).toHaveClass('bg-accent-green', 'border-accent-green');
    expect(goalButton).toHaveTextContent('Lean Bulk');
    expect(goalButton).toHaveTextContent('+300 kcal surplus');
    expect(goalButton).toHaveTextContent('Tap to change');
    await user.click(goalButton);
    expect(goalPicker).toHaveBeenCalledTimes(1);

    const targetButton = screen.getByRole('button', {
      name: 'Open Calorie Map',
    });
    expect(targetButton).toHaveTextContent('Active target');
    expect(targetButton).toHaveTextContent('2,750 – 2,950 kcal');
    expect(targetButton).toHaveTextContent('(10,000 steps · daily target)');
    await user.click(targetButton);
    expect(calorieMap).toHaveBeenCalledTimes(1);
    unmount();

    // During a phase the same tap leads to editing or ending it.
    render(
      <SettingsHarness
        openers={{ goalPicker }}
        isGoalSetByPhase
        userData={createUserData({ selectedGoal: 'cutting' })}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    const phaseGoalButton = screen.getByRole('button', {
      name: 'Open goal picker',
    });
    expect(phaseGoalButton).toHaveTextContent('Set by phase');
    await user.click(phaseGoalButton);
    expect(goalPicker).toHaveBeenCalledTimes(2);
  });

  it('returns to the hub on Escape from a subpage and closes from the hub', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<SettingsHarness onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Open Appearance' }));
    await user.keyboard('{Escape}');

    expect(
      screen.getByRole('navigation', { name: 'Settings categories' })
    ).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

const createStepSync = (overrides = {}) => ({
  status: HealthConnectStatus.DISCONNECTED,
  isLoading: false,
  error: null,
  lastSynced: null,
  connect: vi.fn(),
  refresh: vi.fn(),
  openSettings: vi.fn(),
  ...overrides,
});

const openIntegrations = (user: UserEvent) =>
  user.click(screen.getByRole('button', { name: 'Open Integrations' }));

const HR_SWITCH = 'Sync heart rate from Health Connect';

describe('SettingsModal Integrations page', () => {
  beforeEach(() => {
    resetHeartRateSyncState();
    useEnergyMapStore.setState(useEnergyMapStore.getInitialState());
    (exportAllDataAsJSON as Mock).mockReset();
    HealthMock.isAvailable.mockReset().mockResolvedValue({ available: true });
    HealthMock.checkAuthorization.mockReset().mockResolvedValue({
      readAuthorized: ['heartRate', 'restingHeartRate', 'vo2Max', 'workouts'],
      writeAuthorized: [],
    });
    HealthMock.requestAuthorization.mockReset().mockResolvedValue({
      readAuthorized: ['heartRate', 'restingHeartRate', 'vo2Max', 'workouts'],
      writeAuthorized: [],
    });
    HealthMock.queryAggregated.mockReset().mockResolvedValue({ samples: [] });
    HealthMock.readSamples.mockReset().mockResolvedValue({ samples: [] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    CapacitorMock.getPlatform.mockReturnValue('web');
    vi.restoreAllMocks();
  });

  it('takes watch sync and the sensor out of Profile & Health', async () => {
    const user = userEvent.setup();
    render(<SettingsHarness />);

    await user.click(
      screen.getByRole('button', { name: 'Open Profile & Health' })
    );

    expect(screen.getByText('Resting heart rate')).toBeInTheDocument();
    expect(screen.getByText('Max heart rate')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: HR_SWITCH })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Pair a Bluetooth heart-rate sensor',
      })
    ).toBeNull();
  });

  it('switches heart rate tracking from Profile & Health', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    render(<SettingsHarness onFieldChange={onFieldChange} />);
    await user.click(
      screen.getByRole('button', { name: 'Open Profile & Health' })
    );

    const toggle = screen.getByRole('switch', {
      name: 'Toggle heart rate tracking',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(onFieldChange).toHaveBeenCalledWith(
      'heartRateTrackingEnabled',
      false
    );
  });

  it('hides the heart rate settings while tracking is off', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({ heartRateTrackingEnabled: false })}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Open Profile & Health' })
    );

    expect(screen.getByText(/Tracking disabled\. Saved/)).toBeInTheDocument();
    expect(screen.queryByText('Resting heart rate')).toBeNull();
    expect(screen.queryByText('Max heart rate')).toBeNull();
    expect(screen.queryByText('VO2 max')).toBeNull();
  });

  it('leaves only steps and files on Integrations while tracking is off', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({ heartRateTrackingEnabled: false })}
        stepSync={createStepSync()}
      />
    );
    await openIntegrations(user);

    expect(screen.getByText('Steps')).toBeInTheDocument();
    expect(screen.queryByText('Heart rate & workouts')).toBeNull();
    expect(screen.queryByRole('switch', { name: HR_SWITCH })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Pair a Bluetooth heart-rate sensor',
      })
    ).toBeNull();
    expect(
      screen.getByText(/fill in your steps, distance and floors;/)
    ).toBeInTheDocument();
  });

  it('configures walking pace and step length in Activity & Steps', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const stepLengthPicker = vi.fn();
    render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        openers={{ stepLengthPicker }}
        userData={createUserData({
          stepPace: 'normal',
          customStepLengthCm: 76,
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Activity & Steps' })
    );

    const paceGroup = screen.getByRole('group', { name: 'Walking pace' });
    await user.click(within(paceGroup).getByRole('button', { name: /Brisk/ }));
    expect(onFieldChange).toHaveBeenCalledWith('stepPace', 'brisk');

    const stepLengthButton = screen.getByRole('button', {
      name: 'Set step length',
    });
    expect(stepLengthButton).toHaveTextContent(/76 cm · custom/);
    await user.click(stepLengthButton);
    expect(stepLengthPicker).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Use automatic estimate' })
    );
    expect(onFieldChange).toHaveBeenCalledWith('customStepLengthCm', null);
  });

  it('says so when no health store exists instead of rendering an empty group', async () => {
    const user = userEvent.setup();
    render(<SettingsHarness />);
    await openIntegrations(user);

    expect(
      screen.getByText("Health Connect isn't available on this device.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sync now/ })).toBeNull();
  });

  it('points to Google Play when Health Connect is not installed', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        stepSync={createStepSync({
          status: HealthConnectStatus.NOT_INSTALLED,
        })}
      />
    );
    await openIntegrations(user);

    expect(screen.getByText(/isn't installed/)).toBeInTheDocument();
  });

  it('offers Connect for steps while disconnected', async () => {
    const user = userEvent.setup();
    const stepSync = createStepSync();
    render(<SettingsHarness stepSync={stepSync} />);
    await openIntegrations(user);

    expect(screen.getByText('Not connected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sync now/ })).toBeDisabled();

    await user.click(
      screen.getByRole('button', { name: 'Connect steps to Health Connect' })
    );
    expect(stepSync.connect).toHaveBeenCalledTimes(1);
  });

  it('shows a connected step source with its last sync, a manual sync and Android permissions', async () => {
    const user = userEvent.setup();
    const stepSync = createStepSync({
      status: HealthConnectStatus.CONNECTED,
      lastSynced: new Date(),
    });
    render(<SettingsHarness stepSync={stepSync} />);
    await openIntegrations(user);

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('Synced just now')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sync now/ }));
    expect(stepSync.refresh).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Manage permissions' })
    );
    expect(stepSync.openSettings).toHaveBeenCalledTimes(1);
  });

  it('shows a step sync error in place of the status line and offers Retry', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        stepSync={createStepSync({
          status: HealthConnectStatus.ERROR,
          error: 'Failed to connect',
        })}
      />
    );
    await openIntegrations(user);

    expect(screen.getByText('Failed to connect')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Connect steps/ })
    ).toHaveTextContent('Retry');
  });

  it('uses Apple Health copy on iOS and has no permissions button', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('ios');
    const user = userEvent.setup();
    render(
      <SettingsHarness
        stepSync={createStepSync({ status: HealthConnectStatus.CONNECTED })}
      />
    );
    await openIntegrations(user);

    expect(screen.getByText('Apple Health')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Manage permissions' })
    ).toBeNull();
    expect(screen.getByText(/Profile → Privacy → Apps/)).toBeInTheDocument();
  });

  it('toggles heart-rate sync through the shared sync service', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    await act(async () => {
      await connectHeartRateSync();
    });
    expect(useEnergyMapStore.getState().userData.heartRateSyncEnabled).toBe(
      true
    );

    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({ heartRateSyncEnabled: true })}
      />
    );
    await openIntegrations(user);

    const toggle = screen.getByRole('switch', { name: HR_SWITCH });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(toggle);

    expect(useEnergyMapStore.getState().userData.heartRateSyncEnabled).toBe(
      false
    );
    expect(screen.getByRole('switch', { name: HR_SWITCH })).toHaveAttribute(
      'aria-checked',
      'false'
    );
  });

  it('opens the sensor pairing flow from Devices', async () => {
    const user = userEvent.setup();
    const heartRateSensor = vi.fn();
    render(<SettingsHarness openers={{ heartRateSensor }} />);
    await openIntegrations(user);

    await user.click(
      screen.getByRole('button', { name: 'Pair a Bluetooth heart-rate sensor' })
    );
    expect(heartRateSensor).toHaveBeenCalledTimes(1);
  });

  it('exports all data and reports the saved file', async () => {
    (exportAllDataAsJSON as Mock).mockResolvedValue({
      success: true,
      method: 'download',
      fileName: 'energy-map-export_2026-03-10.json',
    });
    const user = userEvent.setup();
    const userData = createUserData();
    render(<SettingsHarness userData={userData} />);
    await openIntegrations(user);

    await user.click(screen.getByRole('button', { name: 'Export all data' }));

    expect(exportAllDataAsJSON).toHaveBeenCalledWith(userData);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved energy-map-export_2026-03-10.json'
    );
  });

  it('on Android, Export saves to Documents and a separate Share opens the share sheet', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    (exportAllDataAsJSON as Mock).mockResolvedValue({
      success: true,
      method: 'saved',
      fileName: 'energy-map-export_2026-03-10_1432.json',
      location: 'Documents',
    });
    const user = userEvent.setup();
    const userData = createUserData();
    render(<SettingsHarness userData={userData} />);
    await openIntegrations(user);

    await user.click(screen.getByRole('button', { name: 'Export all data' }));
    expect(exportAllDataAsJSON).toHaveBeenLastCalledWith(userData);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved to Documents/energy-map-export_2026-03-10_1432.json'
    );

    (exportAllDataAsJSON as Mock).mockResolvedValue({
      success: true,
      method: 'share',
      fileName: 'x.json',
    });
    await user.click(screen.getByRole('button', { name: 'Share export' }));
    expect(exportAllDataAsJSON).toHaveBeenLastCalledWith(userData, {
      share: true,
    });
  });

  it('has no separate Share button on iOS, where Export already opens the share sheet', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('ios');
    (exportAllDataAsJSON as Mock).mockResolvedValue({
      success: true,
      method: 'share',
      fileName: 'x.json',
      canceled: false,
    });
    const user = userEvent.setup();
    render(<SettingsHarness />);
    await openIntegrations(user);

    expect(screen.queryByRole('button', { name: 'Share export' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Export all data' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Save to Files/
    );
  });

  it('says so when the export could not include workout details', async () => {
    (exportAllDataAsJSON as Mock).mockResolvedValue({
      success: true,
      method: 'download',
      fileName: 'x.json',
      detailsMissing: true,
    });
    const user = userEvent.setup();
    render(<SettingsHarness />);
    await openIntegrations(user);

    await user.click(screen.getByRole('button', { name: 'Export all data' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved x.json (Imported workout details could not be read'
    );
  });

  describe('import', () => {
    const exportFile = (data: object = { age: 41 }) =>
      new File(
        [JSON.stringify(buildFullExportPayload(data, new Date('2026-03-10')))],
        'energy-map-export.json',
        { type: 'application/json' }
      );

    it('opens the file picker from the Import button', async () => {
      const clickSpy = vi
        .spyOn(HTMLInputElement.prototype, 'click')
        .mockImplementation(() => {});
      const user = userEvent.setup();
      render(<SettingsHarness />);
      await openIntegrations(user);

      await user.click(
        screen.getByRole('button', { name: 'Restore a backup' })
      );

      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    it('validates the file, hands it to the confirmation step and reports the result', async () => {
      const user = userEvent.setup();
      const importData = vi.fn();
      render(<SettingsHarness openers={{ importData }} />);
      await openIntegrations(user);

      await user.upload(
        screen.getByTestId('import-file-input'),
        exportFile({
          age: 41,
          weightEntries: [{ date: '2026-03-01', weight: 80 }],
        })
      );

      await vi.waitFor(() => expect(importData).toHaveBeenCalledTimes(1));
      const [parsed, onResult] = importData.mock.calls[0];
      expect(parsed.ok).toBe(true);
      expect(parsed.data.age).toBe(41);
      expect(parsed.summary.weighIns).toBe(1);

      // Nothing is claimed until the user confirms and the import finishes.
      expect(screen.queryByRole('status')).toBeNull();

      act(() => onResult(true));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Import complete. Your data has been replaced.'
      );

      act(() => onResult(false));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Import failed. Your current data was left as it is.'
      );
    });

    it('rejects a file that is not an Energy Map export without opening the confirmation', async () => {
      const user = userEvent.setup();
      const importData = vi.fn();
      render(<SettingsHarness openers={{ importData }} />);
      await openIntegrations(user);

      await user.upload(
        screen.getByTestId('import-file-input'),
        new File(['{"hello":"world"}'], 'notes.json', {
          type: 'application/json',
        })
      );

      expect(await screen.findByRole('status')).toHaveTextContent(
        "This isn't an Energy Map export file."
      );
      expect(importData).not.toHaveBeenCalled();
    });

    it('rejects a file that is not JSON at all', async () => {
      const user = userEvent.setup();
      const importData = vi.fn();
      render(<SettingsHarness openers={{ importData }} />);
      await openIntegrations(user);

      await user.upload(
        screen.getByTestId('import-file-input'),
        new File(['definitely not json'], 'x.json', {
          type: 'application/json',
        })
      );

      expect(await screen.findByRole('status')).toHaveTextContent(
        "This file isn't valid JSON."
      );
      expect(importData).not.toHaveBeenCalled();
    });
  });

  it('surfaces an export failure and stays quiet when the share sheet is dismissed', async () => {
    (exportAllDataAsJSON as Mock).mockResolvedValueOnce({
      success: false,
      method: 'none',
      error: 'disk full',
    });
    const user = userEvent.setup();
    render(<SettingsHarness />);
    await openIntegrations(user);

    await user.click(screen.getByRole('button', { name: 'Export all data' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Export failed: disk full'
    );

    (exportAllDataAsJSON as Mock).mockResolvedValueOnce({
      success: true,
      method: 'share',
      fileName: 'x.json',
      canceled: true,
    });
    await user.click(screen.getByRole('button', { name: 'Export all data' }));
    await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });
});

describe('SettingsModal Notifications page', () => {
  beforeEach(async () => {
    await resetNotificationState();
  });

  afterEach(async () => {
    await resetNotificationState();
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    CapacitorMock.getPlatform.mockReturnValue('web');
  });

  it('enables notifications, reveals rules, opens the time picker, toggles remote push, and sends a test', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const notificationTimePicker = vi.fn();

    const { rerender } = render(
      <SettingsHarness
        onFieldChange={onFieldChange}
        openers={{ notificationTimePicker }}
        userData={createUserData({
          notifications: { enabled: false },
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Notifications' })
    );
    expect(screen.getByText('Enable notifications')).toBeInTheDocument();
    expect(screen.queryByText('Quiet hours')).toBeNull();

    await user.click(
      screen.getByRole('switch', { name: 'Enable notifications' })
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'notifications',
      expect.objectContaining({ enabled: true })
    );

    const enabledPayload = onFieldChange.mock.calls.at(-1)![1];
    rerender(
      <SettingsHarness
        onFieldChange={onFieldChange}
        openers={{ notificationTimePicker }}
        userData={createUserData({
          bodyFatTrackingEnabled: true,
          notifications: enabledPayload,
        })}
      />
    );

    expect(screen.getByText('Quiet hours')).toBeInTheDocument();
    expect(screen.getByText('Morning weigh-in')).toBeInTheDocument();
    expect(screen.getByText('Weekly body fat check-in')).toBeInTheDocument();
    expect(screen.getByText('Meal logging nudges')).toBeInTheDocument();
    expect(screen.getByText('Evening review')).toBeInTheDocument();
    expect(screen.getByText('Phase reminders')).toBeInTheDocument();
    expect(
      screen.getByText('App & food-catalog announcements')
    ).toBeInTheDocument();

    expect(screen.queryByText(/backup reminder/i)).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Set morning weigh-in reminder time' })
    );
    expect(notificationTimePicker).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Morning Weigh-in Time',
        value: '07:30',
        onSave: expect.any(Function),
      })
    );

    await user.click(
      screen.getByRole('switch', {
        name: 'Toggle remote app and catalog announcements',
      })
    );
    expect(onFieldChange).toHaveBeenLastCalledWith(
      'notifications',
      expect.objectContaining({
        remotePush: { announcementsEnabled: true },
      })
    );

    await user.click(
      screen.getByRole('button', { name: 'Send test notification' })
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/Preview sent/);
  });

  it('shows minimal BMR button in Profile & Health and opens BmrInfoModal on press', async () => {
    const user = userEvent.setup();
    const onOpenBmrInfo = vi.fn();
    render(<SettingsHarness info={{ bmr: onOpenBmrInfo }} />);

    await user.click(
      screen.getByRole('button', { name: 'Open Profile & Health' })
    );

    const bmrButton = screen.getByRole('button', { name: 'Open BMR info' });
    expect(bmrButton).toHaveTextContent('1,800 kcal/day');
    await user.click(bmrButton);
    expect(onOpenBmrInfo).toHaveBeenCalledTimes(1);
  });

  it('opens NeatInfoModal from the Daily NEAT header info button in Activity & Steps', async () => {
    const user = userEvent.setup();
    const onOpenNeatInfo = vi.fn();
    render(<SettingsHarness info={{ neat: onOpenNeatInfo }} />);

    await user.click(
      screen.getByRole('button', { name: 'Open Activity & Steps' })
    );

    await user.click(screen.getByRole('button', { name: 'About Daily NEAT' }));
    expect(onOpenNeatInfo).toHaveBeenCalledTimes(1);
  });

  it('opens GoalInfoModal from the Goal header info button in Food & Macros', async () => {
    const user = userEvent.setup();
    const onOpenGoalInfo = vi.fn();
    render(<SettingsHarness info={{ goal: onOpenGoalInfo }} />);

    await user.click(
      screen.getByRole('button', { name: 'Open Food & Macros' })
    );

    await user.click(screen.getByRole('button', { name: 'About goals' }));
    expect(onOpenGoalInfo).toHaveBeenCalledTimes(1);
  });

  it('does not render removed target-step injection toggle or duplicate Step ranges row in Activity & Steps', async () => {
    const user = userEvent.setup();
    render(
      <SettingsHarness
        userData={createUserData({
          stepRanges: ['10k', '12k'],
          calorieTargetSelection: { type: 'step_range', stepRange: '12k' },
        })}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open Activity & Steps' })
    );

    expect(
      screen.queryByRole('switch', {
        name: "Use target steps for today's TDEE",
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Open step ranges' })
    ).not.toBeInTheDocument();
  });
});
