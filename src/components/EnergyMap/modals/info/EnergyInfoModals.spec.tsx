import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NeatInfoModal } from './NeatInfoModal.tsx';
import { StepsInfoModal } from './StepsInfoModal.tsx';
import { TrainingInfoModal } from './TrainingInfoModal.tsx';
import { CardioInfoModal } from './CardioInfoModal.tsx';
import { GoalInfoModal } from './GoalInfoModal.tsx';
import { MacroInfoModal } from './MacroInfoModal.tsx';
import { CalorieMapInfoModal } from './CalorieMapInfoModal.tsx';
import { AdaptiveThermogenesisInfoModal } from './AdaptiveThermogenesisInfoModal.tsx';
import { BmiInfoModal } from './BmiInfoModal.tsx';
import { CaloriesPerHourGuideModal } from './CaloriesPerHourGuideModal.tsx';
import { FfmiInfoModal } from './FfmiInfoModal.tsx';
import { RollingEnergyBalanceInfoModal } from './RollingEnergyBalanceInfoModal.tsx';
import { TefInfoModal } from './TefInfoModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';

const INITIAL_STORE = useEnergyMapStore.getState();

afterEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE);
});

describe('Energy breakdown info modals', () => {
  it('NeatInfoModal displays canonical presets, Smart TEF offset, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <NeatInfoModal isOpen={false} isClosing={false} onClose={onClose} />
    );
    expect(screen.queryByText('What is NEAT?')).toBeNull();

    rerender(<NeatInfoModal isOpen isClosing={false} onClose={onClose} />);
    expect(screen.getByText('What is NEAT?')).toBeInTheDocument();
    expect(
      screen.getByText(/NEAT = BMR × effective NEAT multiplier/i)
    ).toBeInTheDocument();
    expect(screen.getByText('15%')).toBeInTheDocument();
    expect(screen.getByText('22%')).toBeInTheDocument();
    expect(screen.getByText('35%')).toBeInTheDocument();
    expect(screen.getByText('13%')).toBeInTheDocument();
    expect(screen.getByText('20%')).toBeInTheDocument();
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(screen.getByText(/baseline 10%/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Close NEAT info' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('StepsInfoModal converts pace speeds, net burn rates, and step-length bounds to user units', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { unmount } = render(
      <StepsInfoModal isOpen isClosing={false} onClose={onClose} />
    );
    expect(screen.getByText('Step Calories')).toBeInTheDocument();
    expect(screen.getByText('(4.0 km/h)')).toBeInTheDocument();
    expect(screen.getByText('0.48 kcal/kg/km')).toBeInTheDocument();
    expect(screen.getByText('0.53 kcal/kg/km')).toBeInTheDocument();
    expect(screen.getByText('0.62 kcal/kg/km')).toBeInTheDocument();
    expect(screen.getByText(/40 cm–120 cm/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    useEnergyMapStore.setState({
      userData: {
        ...INITIAL_STORE.userData,
        unitPreferences: {
          ...INITIAL_STORE.userData.unitPreferences,
          bodyWeight: 'lb',
          distance: 'mi',
          energy: 'kJ',
        },
      },
    });

    render(<StepsInfoModal isOpen isClosing={false} onClose={vi.fn()} />);
    expect(screen.getByText('(2.5 mph)')).toBeInTheDocument();
    expect(screen.getByText('1.47 kJ/lb/mi')).toBeInTheDocument();
    expect(screen.getByText('1.62 kJ/lb/mi')).toBeInTheDocument();
    expect(screen.getByText('1.89 kJ/lb/mi')).toBeInTheDocument();
    expect(screen.getByText(/15\.7 in–47\.2 in/)).toBeInTheDocument();
  });

  it('TrainingInfoModal shows canonical intensity multipliers and adapts energy units', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <TrainingInfoModal isOpen isClosing={false} onClose={onClose} />
    );
    expect(screen.getByText('Training Sessions')).toBeInTheDocument();
    expect(
      screen.getByText(/Burn = base kcal\/hr × body size × effort × hours/)
    ).toBeInTheDocument();
    expect(screen.getByText(/\(0\.75×\)/)).toBeInTheDocument();
    expect(screen.getByText(/\(1\.00×\)/)).toBeInTheDocument();
    expect(screen.getByText(/\(1\.25×\)/)).toBeInTheDocument();
    expect(screen.getByText(/from 0\.65× to 1\.25×/)).toBeInTheDocument();
    expect(screen.getByText(/Lower 1\.15×/)).toBeInTheDocument();

    useEnergyMapStore.setState({
      userData: {
        ...INITIAL_STORE.userData,
        unitPreferences: {
          ...INITIAL_STORE.userData.unitPreferences,
          energy: 'kJ',
        },
      },
    });
    rerender(<TrainingInfoModal isOpen isClosing={false} onClose={onClose} />);
    expect(
      screen.getByText(/Burn = base kJ\/hr × body size × effort × hours/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('CardioInfoModal covers MET, Keytel/VO2 max, step overlap, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<CardioInfoModal isOpen isClosing={false} onClose={onClose} />);
    expect(screen.getByText('Cardio Sessions')).toBeInTheDocument();
    expect(
      screen.getByText(/Burn = \(MET − 1\) × weight × hours/)
    ).toBeInTheDocument();
    expect(screen.getByText('Keytel')).toBeInTheDocument();
    expect(screen.getByText('VO2 max')).toBeInTheDocument();
    expect(screen.getByText(/Avoid step double count/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close cardio info' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('GoalInfoModal lists canonical goal deltas and weekly rates, converts units, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { unmount } = render(
      <GoalInfoModal isOpen isClosing={false} onClose={onClose} />
    );
    expect(screen.getByText('Goals')).toBeInTheDocument();
    expect(
      screen.getByText(/Goal Target = TDEE \+ goal offset/)
    ).toBeInTheDocument();
    expect(screen.getByText('Aggressive Bulk')).toBeInTheDocument();
    expect(screen.getByText('+500 kcal surplus')).toBeInTheDocument();
    expect(screen.getByText('Gain 0.45–1.0 kg/wk')).toBeInTheDocument();
    expect(screen.getByText('Lean Bulk')).toBeInTheDocument();
    expect(screen.getByText('+300 kcal surplus')).toBeInTheDocument();
    expect(screen.getByText('Gain 0.25–0.45 kg/wk')).toBeInTheDocument();
    expect(screen.getByText('Maintenance')).toBeInTheDocument();
    expect(screen.getByText('At TDEE')).toBeInTheDocument();
    expect(screen.getByText('Hold steady')).toBeInTheDocument();
    expect(screen.getByText('Moderate Cut')).toBeInTheDocument();
    expect(screen.getByText('-300 kcal deficit')).toBeInTheDocument();
    expect(screen.getByText('Lose 0.25–0.45 kg/wk')).toBeInTheDocument();
    expect(screen.getByText('Aggressive Cut')).toBeInTheDocument();
    expect(screen.getByText('-500 kcal deficit')).toBeInTheDocument();
    expect(screen.getByText('Lose 0.45–1.0 kg/wk')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    useEnergyMapStore.setState({
      userData: {
        ...INITIAL_STORE.userData,
        unitPreferences: {
          ...INITIAL_STORE.userData.unitPreferences,
          bodyWeight: 'lb',
          energy: 'kJ',
        },
      },
    });

    render(<GoalInfoModal isOpen isClosing={false} onClose={vi.fn()} />);
    expect(screen.getByText('+2,092 kJ surplus')).toBeInTheDocument();
    expect(screen.getByText('Gain 1.0–2.2 lb/wk')).toBeInTheDocument();
    expect(screen.getByText('Hold steady')).toBeInTheDocument();
  });

  it('MacroInfoModal shows canonical bounds, converts to lb, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { unmount } = render(
      <MacroInfoModal isOpen isClosing={false} onClose={onClose} />
    );
    expect(screen.getByText('Macro Split')).toBeInTheDocument();
    expect(screen.getByText('1.6–2.8 g/kg')).toBeInTheDocument();
    expect(screen.getByText('0.6–1.6 g/kg')).toBeInTheDocument();
    expect(screen.getByText('≥ 50g')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole('button', { name: 'Close macro split info' })
    );
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();

    useEnergyMapStore.setState({
      userData: {
        ...INITIAL_STORE.userData,
        unitPreferences: {
          ...INITIAL_STORE.userData.unitPreferences,
          bodyWeight: 'lb',
        },
      },
    });

    render(<MacroInfoModal isOpen isClosing={false} onClose={vi.fn()} />);
    expect(screen.getByText('0.73–1.27 g/lb')).toBeInTheDocument();
    expect(screen.getByText('0.27–0.73 g/lb')).toBeInTheDocument();
    expect(screen.getByText('≥ 50g')).toBeInTheDocument();
  });

  it('CalorieMapInfoModal explains target options, switching effects, and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <CalorieMapInfoModal isOpen={false} isClosing={false} onClose={onClose} />
    );
    expect(screen.queryByText('Target options')).toBeNull();

    rerender(
      <CalorieMapInfoModal isOpen isClosing={false} onClose={onClose} />
    );
    expect(
      screen.getByRole('heading', { name: 'Calorie Map' })
    ).toBeInTheDocument();
    expect(screen.getByText('Target options')).toBeInTheDocument();
    expect(screen.getByText(/Live Steps:/)).toBeInTheDocument();
    expect(screen.getByText(/auto-bumps/i)).toBeInTheDocument();
    expect(screen.getByText(/Offline fallback \(Est\.\):/)).toBeInTheDocument();
    expect(
      screen.getByText(/Hold any Step Range card to pin it/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Close calorie map info' })
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('Info modal ModalShell dismissal', () => {
  it.each([
    ['AdaptiveThermogenesisInfoModal', AdaptiveThermogenesisInfoModal],
    ['BmiInfoModal', BmiInfoModal],
    ['CaloriesPerHourGuideModal', CaloriesPerHourGuideModal],
    ['FfmiInfoModal', FfmiInfoModal],
    ['RollingEnergyBalanceInfoModal', RollingEnergyBalanceInfoModal],
    ['TefInfoModal', TefInfoModal],
  ])('%s closes on Escape and backdrop click', async (_, Modal) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal isOpen isClosing={false} onClose={onClose} />);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
