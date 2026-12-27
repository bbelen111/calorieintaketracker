import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MacroPickerModal } from './MacroPickerModal';
import type { ComponentProps } from 'react';
import type { UserData } from '../../../../types/userData.ts';

type ModalProps = ComponentProps<typeof MacroPickerModal>;

const USER_DATA = {
  weight: 74,
  selectedGoal: 'maintenance',
  bodyFatTrackingEnabled: false,
} as Partial<UserData>;

const Harness = ({
  locks = {},
  initialSplit = { protein: 0.3, carbs: 0.45, fats: 0.25 },
  userData = USER_DATA,
  onToggleSmartTefLiveTargetMode = vi.fn(),
  onCancel = vi.fn(),
  onSave = vi.fn(),
}: {
  locks?: Partial<ModalProps['macroLocks']>;
  initialSplit?: ModalProps['value'];
  userData?: Partial<UserData>;
  onToggleSmartTefLiveTargetMode?: ModalProps['onToggleSmartTefLiveTargetMode'];
  onCancel?: ModalProps['onCancel'];
  onSave?: ModalProps['onSave'];
}) => {
  const [split, setSplit] = useState(initialSplit);
  const [macroLocks, setMacroLocks] = useState(
    locks as ModalProps['macroLocks']
  );
  return (
    <MacroPickerModal
      isOpen
      isClosing={false}
      value={split}
      onChange={setSplit}
      macroLocks={macroLocks}
      onLocksChange={setMacroLocks}
      targetCalories={2500}
      userData={userData as UserData}
      targetLabel="Maintenance"
      onToggleSmartTefLiveTargetMode={onToggleSmartTefLiveTargetMode}
      onCancel={onCancel}
      onSave={onSave}
    />
  );
};

// The chip's accessible name carries the live grams ("Fats 69.4g" or "Fats 69.4g, pinned").
const gramsOf = (label: string) => {
  const chip = screen.getByRole('button', {
    name: new RegExp(`^${label} ([\\d.]+)g`),
  });
  return Number(chip.getAttribute('aria-label')!.match(/([\d.]+)g/)![1]);
};

describe('MacroPickerModal one-lock slider direction', () => {
  it.each([
    { locks: { protein: 150 }, left: 'Carbs', right: 'Fats' },
    { locks: { carbs: 250 }, left: 'Protein', right: 'Fats' },
    { locks: { fats: 70 }, left: 'Protein', right: 'Carbs' },
  ])(
    'dragging right raises $right and lowers $left',
    ({ locks, left, right }) => {
      render(<Harness locks={locks} />);
      const slider = screen.getByRole<HTMLInputElement>('slider', {
        name: `Balance ${left} vs ${right}`,
      });
      const drag = (value: number) =>
        fireEvent.change(slider, { target: { value: String(value) } });
      const min = Number(slider.min);
      const max = Number(slider.max);

      drag(min);
      const atLeftEnd = { left: gramsOf(left), right: gramsOf(right) };
      const leftThumb = Number(slider.value);

      drag((min + max) / 2);
      const atMiddle = { left: gramsOf(left), right: gramsOf(right) };
      const middleThumb = Number(slider.value);

      drag(max);
      const atRightEnd = { left: gramsOf(left), right: gramsOf(right) };
      const rightThumb = Number(slider.value);

      expect(atMiddle.right).toBeGreaterThan(atLeftEnd.right);
      expect(atRightEnd.right).toBeGreaterThan(atMiddle.right);
      expect(atMiddle.left).toBeLessThan(atLeftEnd.left);
      expect(atRightEnd.left).toBeLessThan(atMiddle.left);

      // The thumb stays where it was dragged (within the 1 g step).
      expect(Math.abs(leftThumb - min)).toBeLessThanOrEqual(1);
      expect(Math.abs(middleThumb - (min + max) / 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(rightThumb - max)).toBeLessThanOrEqual(1);
    }
  );
});

describe('MacroPickerModal calorie target row', () => {
  it('labels the live calorie target selector as Active target', () => {
    render(<Harness locks={{}} />);

    const targetButton = screen.getByRole('button', {
      name: 'Change calorie target',
    });
    expect(targetButton).toHaveTextContent(/^Active target/);
    expect(targetButton).toHaveTextContent('2500 kcal(Maintenance)');
  });
});

describe('MacroPickerModal preset dropdown', () => {
  it('applies flexible and anchored presets and updates lock mode', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const trigger = screen.getByRole('button', {
      name: /Macro split preset:/,
    });
    await user.click(trigger);

    const listbox = screen.getByRole('listbox', {
      name: 'Macro split presets',
    });
    expect(listbox).toHaveTextContent('Anchored (pins grams)');
    expect(
      screen.getByRole('option', { name: /High Protein/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /Protein Anchor/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /Carb-Flex/ })
    ).toBeInTheDocument();

    // Flexible preset keeps 0 locks
    await user.click(screen.getByRole('option', { name: /High Protein/ }));
    expect(
      screen.queryByRole('slider', { name: /Balance / })
    ).not.toBeInTheDocument();
    expect(trigger).toHaveTextContent('High Protein');

    // Anchored 1-pin preset switches to the 1-lock horizontal slider
    await user.click(trigger);
    await user.click(screen.getByRole('option', { name: /Protein Anchor/ }));
    expect(
      screen.getByRole('slider', { name: 'Balance Carbs vs Fats' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Protein pinned at/)).toBeInTheDocument();

    // Anchored 2-pin preset shows the read-only triangle map
    await user.click(trigger);
    await user.click(screen.getByRole('option', { name: /Carb-Flex/ }));
    await waitFor(() => {
      expect(
        screen.queryByRole('slider', { name: /Balance / })
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Read-only ·/)).toBeInTheDocument();
    expect(screen.getByText(/absorbs daily changes/)).toBeInTheDocument();
  });
});

describe('MacroPickerModal focused tray & pinning', () => {
  it('opens focused tray on chip tap without locking, supports +/-5, typed grams, Escape cancel, and explicit pin', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<Harness onCancel={onCancel} />);

    // Tapping chip opens tray without pinning and renders a filled slider track
    await user.click(screen.getByRole('button', { name: /^Protein / }));
    const traySlider = screen.getByRole('slider', {
      name: 'Adjust Protein grams',
    });
    expect(traySlider).toBeInTheDocument();
    expect(traySlider.style.getPropertyValue('--value')).toMatch(/%$/);
    expect(traySlider.style.background).toContain('linear-gradient');
    expect(
      screen.queryByRole('slider', { name: /Balance / })
    ).not.toBeInTheDocument();

    const startProtein = gramsOf('Protein');
    const roundedStart = Math.round(startProtein);
    await user.click(
      screen.getByRole('button', { name: 'Increase Protein by 5 grams' })
    );
    expect(gramsOf('Protein')).toBe(roundedStart + 5);

    await user.click(
      screen.getByRole('button', { name: 'Decrease Protein by 5 grams' })
    );
    expect(gramsOf('Protein')).toBe(roundedStart);

    // Tapping gram value opens inline numeric input; Escape cancels without closing modal
    await user.click(
      screen.getByRole('button', { name: 'Edit Protein grams' })
    );
    const gramInput = screen.getByRole('textbox', {
      name: 'Enter Protein grams',
    });
    await user.clear(gramInput);
    await user.type(gramInput, '195{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
    expect(gramsOf('Protein')).toBe(roundedStart);

    // Re-open inline gram input and press Enter to commit
    await user.click(
      screen.getByRole('button', { name: 'Edit Protein grams' })
    );
    const gramInput2 = screen.getByRole('textbox', {
      name: 'Enter Protein grams',
    });
    await user.clear(gramInput2);
    await user.type(gramInput2, '195{Enter}');
    expect(gramsOf('Protein')).toBeCloseTo(195, 0);

    // Explicit Pin button pins Protein and reveals 1-lock slider
    await user.click(screen.getByRole('button', { name: /Pin at 195g/ }));
    expect(
      screen.getByRole('slider', { name: 'Balance Carbs vs Fats' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Protein .* pinned$/ })
    ).toBeInTheDocument();

    // Unpin returns to 0-lock triangle
    await user.click(screen.getByRole('button', { name: /Pinned at 195g/ }));
    await waitFor(() => {
      expect(
        screen.queryByRole('slider', { name: /Balance / })
      ).not.toBeInTheDocument();
    });
  });

  it('keeps 2-lock triangle visible & sharp, allows nudging pinned macros, and explains unpinned 3rd macro', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        locks={{ protein: 165, fats: 70 }}
        initialSplit={{ protein: 0.264, carbs: 0.484, fats: 0.252 }}
      />
    );

    expect(screen.getByText(/Read-only ·/)).toBeInTheDocument();

    // Tapping unpinned 3rd chip (Carbs) explains auto-fill instead of showing slider
    await user.click(screen.getByRole('button', { name: /^Carbs / }));
    const autoFillNotice = screen.getByText(/auto-fills remaining calories/i);
    expect(autoFillNotice).toHaveTextContent(
      /Carbs auto-fills remaining calories while Protein & Fats stay pinned/i
    );
    expect(
      screen.queryByRole('slider', { name: 'Adjust Carbs grams' })
    ).not.toBeInTheDocument();

    // Tapping pinned chip (Protein) keeps both lock icon and chevron, expands cleanly, and allows nudging
    const pinnedProteinChip = screen.getByRole('button', {
      name: /^Protein .* pinned$/,
    });
    expect(pinnedProteinChip.querySelector('.lucide-lock')).not.toBeNull();
    expect(
      pinnedProteinChip.querySelector('.lucide-chevron-down')
    ).not.toBeNull();
    expect(pinnedProteinChip).toHaveAttribute('aria-expanded', 'false');

    await user.click(pinnedProteinChip);
    expect(pinnedProteinChip).toHaveAttribute('aria-expanded', 'true');
    const beforeProtein = gramsOf('Protein');
    await user.click(
      screen.getByRole('button', { name: 'Increase Protein by 5 grams' })
    );
    expect(gramsOf('Protein')).toBe(beforeProtein + 5);
  });
});

describe('MacroPickerModal info sheet', () => {
  it('opens MacroInfoModal from the header info button and closes cleanly', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Macro split info' }));
    expect(screen.getByText('Safety bounds')).toBeInTheDocument();
    expect(screen.getByText('Pinning grams')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
  });
});

describe('MacroPickerModal Smart TEF card', () => {
  it('stays hidden when smartTefEnabled is false', () => {
    render(<Harness />);
    expect(screen.queryByText('Target TEF Burn')).not.toBeInTheDocument();
  });

  it('shows Target TEF Burn when smartTefEnabled is true, expands breakdown, and toggles live TDEE mode', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const { rerender } = render(
      <Harness
        userData={{
          ...USER_DATA,
          smartTefEnabled: true,
          smartTefQuickEstimatesTargetMode: true,
          smartTefLiveCardTargetMode: false,
        }}
        onToggleSmartTefLiveTargetMode={onToggle}
      />
    );

    const tefButton = screen.getByRole('button', {
      name: /Target TEF Burn/,
    });
    expect(tefButton).toBeInTheDocument();
    expect(tefButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(tefButton);
    expect(tefButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Total (rounded)')).toBeInTheDocument();

    const liveSwitch = screen.getByRole('switch', {
      name: 'Use macro targets for live TDEE',
    });
    expect(liveSwitch).toHaveAttribute('aria-checked', 'false');

    await user.click(liveSwitch);
    expect(onToggle).toHaveBeenCalledWith(true);

    rerender(
      <Harness
        userData={{
          ...USER_DATA,
          smartTefEnabled: true,
          smartTefQuickEstimatesTargetMode: true,
          smartTefLiveCardTargetMode: true,
        }}
        onToggleSmartTefLiveTargetMode={onToggle}
      />
    );
    expect(
      screen.getByRole('switch', { name: 'Use macro targets for live TDEE' })
    ).toHaveAttribute('aria-checked', 'true');

    await user.click(
      screen.getByRole('switch', { name: 'Use macro targets for live TDEE' })
    );
    expect(onToggle).toHaveBeenCalledWith(false);
  });
});
