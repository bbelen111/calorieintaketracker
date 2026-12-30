import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import { DayLedgerModal } from './DayLedgerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { addDays } from '../../../../utils/phases/phasePlanning.ts';
import { makePhase } from '../../../../../tests/helpers/phasePlanFixtures.ts';
import type { ComponentProps } from 'react';
import type { DateKey } from '../../../../types/primitives.ts';

/**
 * `DayLedgerModal` is the read-only detail sheet behind the Daily Ledger
 * browser. Contract: it renders a fully populated day record (snapshot cache
 * + canonical nutrition/trackers/phase-log), suppresses nothing into zeros,
 * leaves steps and sessions to the Activity sheet it links to, nav-arrows walk tracked days only, and the hero card opens the
 * breakdown for the recorded date.
 */

const SNAP_DATE = '2026-03-10';

const SNAPSHOT = {
  date: SNAP_DATE,
  goalAtSnapshot: 'cutting',
  tdee: 2540,
  baselineTdee: 2600,
  intake: 2000,
  deficit: 540,
  bmr: 1650,
  stepCalories: 150,
  trainingBurn: 300,
  cardioBurn: 100,
  stepCount: 8000,
  isTrainingDay: true,
  tef: 100,
  tefMode: 'dynamic',
  epoc: 60,
  epocTraining: 40,
  epocCardio: 20,
  epocFromTodaySessions: 60,
  epocCarryInCalories: 25,
  adaptiveThermogenesisCorrection: -120,
  adaptiveThermogenesisMode: 'smart',
};

const DAILY_SNAPSHOTS = {
  [SNAP_DATE]: SNAPSHOT,
  '2026-03-09': { ...SNAPSHOT, date: '2026-03-09', tdee: 2500, deficit: 500 },
  '2026-03-11': { ...SNAPSHOT, date: '2026-03-11', tdee: 2600, deficit: 600 },
};
const RENDER_PROPS = {
  isOpen: true,
  isClosing: false,
  onClose: vi.fn(),
  dateKey: SNAP_DATE,
  snapshot: SNAPSHOT,
  dailySnapshots: DAILY_SNAPSHOTS,
  weightEntries: [
    { date: '2026-03-05', weight: 74.2 },
    { date: SNAP_DATE, weight: 74 },
  ],
  bodyFatEntries: [{ date: SNAP_DATE, bodyFat: 15.2 }],
  stepEntries: [{ date: SNAP_DATE, steps: 8000, source: 'healthConnect' }],
  bodyFatTrackingEnabled: true,
  nutritionData: {
    [SNAP_DATE]: {
      breakfast: [
        {
          id: 'f1',
          name: 'Oats',
          grams: 60,
          calories: 230,
          protein: 8,
          carbs: 40,
          fats: 4,
        },
      ],
      lunch: [
        {
          id: 'f2',
          name: 'Chicken breast',
          grams: 180,
          calories: 297,
          protein: 56,
          carbs: 0,
          fats: 6,
        },
      ],
    },
  },
  userData: { age: 30, weight: 74, height: 178, gender: 'male' },
  cardioSessions: [
    {
      id: 'c1',
      date: SNAP_DATE,
      type: 'running',
      activeDurationSeconds: 1800,
      intensity: 'moderate',
      effortType: 'intensity',
      startTime: '18:00',
      stepOverlapEnabled: true,
    },
  ],
  trainingSessions: [
    {
      id: 't1',
      date: SNAP_DATE,
      type: 'trainingtype_1',
      activeDurationSeconds: 4500,
      intensity: 'vigorous',
      effortType: 'intensity',
      startTime: '07:30',
    },
  ],
  neatOverride: null,
  phases: [],
  onSelectDate: vi.fn(),
  onOpenBreakdown: vi.fn(),
  onOpenActivityDay: vi.fn(),
} as unknown as ComponentProps<typeof DayLedgerModal>;

const renderModal = (props = {}) =>
  render(<DayLedgerModal {...RENDER_PROPS} {...props} />);
describe('DayLedgerModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('populates the full day record', () => {
    renderModal();

    expect(screen.getByText('2,540')).toBeInTheDocument();
    expect(screen.getByText('-540')).toBeInTheDocument();
    // What the burn is made of, a negative part included
    const hero = screen.getByText('2,540').closest('button')!;
    expect(hero).toHaveTextContent(/BMR 1,650/);
    expect(hero).toHaveTextContent(/Adaptive Thermo -120/);
    expect(hero).toHaveTextContent('EPOC: 25 carried in · 60 that day');
    // Per-meal breakdown names the meals + item counts
    expect(screen.getByText(/Breakfast/)).toBeInTheDocument();
    expect(screen.getByText(/Lunch/)).toBeInTheDocument();
    // Measurement rows
    expect(screen.getByText('74 kg')).toBeInTheDocument();
    expect(screen.getByText('15.2 %')).toBeInTheDocument();
    // Nutrition macros render in one row with the app's macro icons
    expect(screen.getByText('Protein')).toBeInTheDocument();
    expect(screen.getByText('Carbs')).toBeInTheDocument();
    expect(screen.getByText('-0.2 kg vs prev (5d)')).toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });

    expect(screen.queryByText('Day summary')).not.toBeInTheDocument();
  });

  it('shows the honest gap-day state with no snapshot', () => {
    renderModal({ snapshot: null, dateKey: '2026-03-01' });

    expect(screen.getByText('No summary for this day')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('navigates tracked days via the arrows', async () => {
    const user = userEvent.setup();
    const onSelectDate = vi.fn();
    renderModal({ onSelectDate });

    await user.click(screen.getByRole('button', { name: 'Next tracked day' }));
    expect(onSelectDate).toHaveBeenCalledWith('2026-03-11');

    await user.click(
      screen.getByRole('button', { name: 'Previous tracked day' })
    );
    expect(onSelectDate).toHaveBeenCalledWith('2026-03-09');
  });

  it('opens the breakdown for the recorded date', async () => {
    const user = userEvent.setup();
    const onOpenBreakdown = vi.fn();
    renderModal({ onOpenBreakdown });

    await user.click(screen.getByText(/Full breakdown/i));
    expect(onOpenBreakdown).toHaveBeenCalledWith(SNAP_DATE);
  });

  it('leaves the body-fat row out without a reading or with tracking off', () => {
    const { unmount } = renderModal({ bodyFatTrackingEnabled: false });
    expect(screen.queryByText('Body fat')).not.toBeInTheDocument();
    unmount();

    renderModal({ bodyFatEntries: [] });
    expect(screen.queryByText('Body fat')).not.toBeInTheDocument();
    expect(screen.getByText('Weight')).toBeInTheDocument();
  });

  it('sums up steps and sessions in one row that opens the Activity sheet', async () => {
    const user = userEvent.setup();
    const onOpenActivityDay = vi.fn();
    renderModal({ onOpenActivityDay });

    const link = screen.getByRole('button', { name: /^Activity/ });
    // Their burn is already in the TDEE card above.
    expect(link).toHaveTextContent(
      /^Activity8,000 steps · 2 sessions, 1h 45m$/
    );
    await user.click(link);
    expect(onOpenActivityDay).toHaveBeenCalledWith(SNAP_DATE);
  });

  it('gives today no balance or verdict until it is over', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${SNAP_DATE}T12:00:00`));
    try {
      renderModal();
      const hero = screen.getByText('2,540').closest('button')!;
      expect(screen.getByText('In progress')).toBeInTheDocument();
      expect(hero).toHaveTextContent('Balance');
      expect(hero).toHaveTextContent('—');
      expect(hero).toHaveTextContent('Target 300 kcal deficit');
      expect(hero).not.toHaveTextContent(/-540|vs target/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders fiber as a nutrient beside sugars/sodium, never as a macro', () => {
    renderModal({
      nutritionData: {
        [SNAP_DATE]: {
          lunch: [
            {
              id: 'f3',
              name: 'Lentils',
              grams: 100,
              calories: 116,
              protein: 9,
              carbs: 20,
              fats: 0.4,
              fiber: 8,
              sodium: 2,
              saturatedFats: 0.1,
              sugars: 1.8,
            },
          ],
        },
      },
    });

    expect(screen.getByText('Fiber')).toBeInTheDocument();
    expect(screen.getByText('8 g')).toBeInTheDocument();
    expect(screen.getByText('Sodium')).toBeInTheDocument();
    expect(screen.getByText('2 mg')).toBeInTheDocument();
  });

  it('surfaces the NEAT override chip only when one exists', () => {
    renderModal({
      neatOverride: {
        multiplier: 0.3,
        presetKey: 'active',
        label: 'Highly Active',
      },
    });
    expect(screen.getByText(/Highly Active/)).toBeInTheDocument();
  });

  it('omits the NEAT override chip when none exists', () => {
    renderModal({ neatOverride: null });
    expect(screen.queryByText(/Highly Active/)).not.toBeInTheDocument();
  });

  it('names the phase of the day and its day number', () => {
    const { rerender } = renderModal();
    expect(screen.queryByText('Phase')).not.toBeInTheDocument();

    const start = addDays(SNAP_DATE as DateKey, -9);
    const phase = makePhase({ startDate: start }, { from: start });
    rerender(<DayLedgerModal {...RENDER_PROPS} phases={[phase]} />);
    expect(screen.getByText('Cut · Nov 2026')).toBeInTheDocument();
    expect(screen.getByText('Day 10')).toBeInTheDocument();
  });

  it('keeps a note with the day, also when the sheet closes mid-edit', async () => {
    const user = userEvent.setup();
    const date = SNAP_DATE as DateKey;
    const noteOf = () =>
      useEnergyMapStore.getState().userData.dayNotes[date]?.text;
    const { unmount } = renderModal();

    const field = screen.getByLabelText('Note for this day');
    await user.type(field, 'Long hike');
    await user.tab();
    expect(noteOf()).toBe('Long hike');

    await user.type(field, ', slept badly');
    unmount();
    expect(noteOf()).toBe('Long hike, slept badly');

    renderModal();
    const reopened = screen.getByLabelText('Note for this day');
    expect(reopened).toHaveValue('Long hike, slept badly');
    await user.clear(reopened);
    await user.tab();
    expect(noteOf()).toBeUndefined();
  });

  it('hides the change chip when the reading is unchanged', () => {
    renderModal({
      weightEntries: [
        { date: '2026-03-05', weight: 74 },
        { date: SNAP_DATE, weight: 74 },
      ],
      bodyFatEntries: [
        { date: '2026-03-05', bodyFat: 15.2 },
        { date: SNAP_DATE, bodyFat: 15.2 },
      ],
    });

    expect(screen.queryByText(/vs prev/)).not.toBeInTheDocument();
  });

  it('drops the EPOC block so the hero card shrinks when there is no EPOC', () => {
    renderModal({
      snapshot: {
        ...SNAPSHOT,
        epoc: 0,
        epocTraining: 0,
        epocCardio: 0,
        epocFromTodaySessions: 0,
        epocCarryInCalories: 0,
      },
    });

    expect(screen.queryByText(/EPOC/)).not.toBeInTheDocument();
    // The breakdown prompt stays available even without EPOC.
    expect(screen.getByText('Full breakdown')).toBeInTheDocument();
  });

  it('steps to the next tracked day on a leftward swipe', () => {
    const onSelectDate = vi.fn();
    renderModal({ onSelectDate });

    const surface = screen.getByText('2,540');
    fireEvent.touchStart(surface, {
      touches: [{ clientX: 240, clientY: 120 }],
    });
    fireEvent.touchMove(surface, {
      touches: [{ clientX: 120, clientY: 128 }],
    });
    fireEvent.touchEnd(surface);

    expect(onSelectDate).toHaveBeenCalledWith('2026-03-11');
  });

  it('steps to the previous tracked day on a rightward swipe', () => {
    const onSelectDate = vi.fn();
    renderModal({ onSelectDate });

    const surface = screen.getByText('2,540');
    fireEvent.touchStart(surface, {
      touches: [{ clientX: 100, clientY: 120 }],
    });
    fireEvent.touchMove(surface, {
      touches: [{ clientX: 220, clientY: 126 }],
    });
    fireEvent.touchEnd(surface);

    expect(onSelectDate).toHaveBeenCalledWith('2026-03-09');
  });

  it('ignores a mostly-vertical drag so scrolling never switches days', () => {
    const onSelectDate = vi.fn();
    renderModal({ onSelectDate });

    const surface = screen.getByText('2,540');
    fireEvent.touchStart(surface, {
      touches: [{ clientX: 200, clientY: 100 }],
    });
    fireEvent.touchMove(surface, {
      touches: [{ clientX: 140, clientY: 260 }],
    });
    fireEvent.touchEnd(surface);

    expect(onSelectDate).not.toHaveBeenCalled();
  });
});

describe('DayLedgerModal goal target line', () => {
  // SNAPSHOT: cutting (nominal target 300 deficit), deficit 540 -> -240 vs target.
  it("shows the day's target and verdict inside the TDEE card", () => {
    renderModal();

    expect(screen.getByText('Target 300 kcal deficit')).toBeInTheDocument();
    expect(screen.getByText(/-240 vs target/)).toBeInTheDocument();
    // It replaced the chip: no chip-style "Target ..." pill in the chip row.
    expect(screen.queryByText(/Target \+300/)).not.toBeInTheDocument();
  });

  it('renders surplus days with a positive balance and signed deviation', () => {
    const surplusDay = {
      ...SNAPSHOT,
      goalAtSnapshot: 'bulking',
      goalTarget: -300,
      tdee: 2500,
      intake: 2950,
      deficit: -450,
    };
    renderModal({
      snapshot: surplusDay,
      dailySnapshots: { ...DAILY_SNAPSHOTS, [SNAP_DATE]: surplusDay },
    });

    expect(screen.getByText('+450')).toBeInTheDocument();
    expect(screen.getByText('Surplus')).toBeInTheDocument();
    expect(screen.getByText('Target 300 kcal surplus')).toBeInTheDocument();
    expect(screen.getByText(/\+150 vs target/)).toBeInTheDocument();
  });

  it('judges the day by the on-target range from Settings', () => {
    renderModal({
      userData: { ...RENDER_PROPS.userData, onTargetToleranceKcal: 250 },
    });

    expect(screen.getByText(/on target/)).toBeInTheDocument();
    expect(screen.queryByText(/vs target/)).not.toBeInTheDocument();
  });

  it('shows the target but no verdict for a day with nothing eaten', () => {
    const unlogged = {
      ...SNAPSHOT,
      goalAtSnapshot: 'maintenance',
      goalTarget: 0,
      intake: 0,
      tdee: 2062,
      deficit: 2062,
    };
    renderModal({
      snapshot: unlogged,
      dailySnapshots: { ...DAILY_SNAPSHOTS, [SNAP_DATE]: unlogged },
    });

    expect(screen.getByText('Target at TDEE')).toBeInTheDocument();
    expect(screen.queryByText(/vs target/)).not.toBeInTheDocument();
    expect(screen.queryByText(/on target/)).not.toBeInTheDocument();
  });

  it('shows finalized TDEE and muted No food logged instead of a fake deficit when intake is 0', () => {
    const unlogged = {
      ...SNAPSHOT,
      goalAtSnapshot: 'cutting',
      goalTarget: 300,
      intake: 0,
      tdee: 2540,
      deficit: 2540,
    };
    renderModal({
      snapshot: unlogged,
      dailySnapshots: { ...DAILY_SNAPSHOTS, [SNAP_DATE]: unlogged },
      nutritionData: {},
    });

    expect(screen.getByText('2,540')).toBeInTheDocument();
    expect(screen.getByText('Eaten 0 kcal')).toBeInTheDocument();
    expect(screen.getByText('No food logged')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Deficit')).not.toBeInTheDocument();
    expect(screen.queryByText('-2,540')).not.toBeInTheDocument();
  });

  it('marks injected Calorie Target steps as estimated', () => {
    const estimated = {
      ...SNAPSHOT,
      stepCount: 12000,
      stepSource: 'calorie_target',
      stepSourceLabel: '12k steps',
    };
    renderModal({
      snapshot: estimated,
      dailySnapshots: { ...DAILY_SNAPSHOTS, [SNAP_DATE]: estimated },
    });

    expect(screen.getByText(/^12,000 est\. steps/)).toBeInTheDocument();
  });

  it('shows the Custom TDEE Modifier chip and its share of the burn when snapshot records a modifier', () => {
    const modified = {
      ...SNAPSHOT,
      baselineTdee: 2850,
      tdee: 2790,
      customTdeeModifierPercent: 10,
      customTdeeModifierCalories: 250,
    };
    renderModal({
      snapshot: modified,
      dailySnapshots: { ...DAILY_SNAPSHOTS, [SNAP_DATE]: modified },
    });

    expect(screen.getByText('TDEE · +10%')).toBeInTheDocument();
    expect(screen.getByText(/^Modifier \(\+10%\)/)).toHaveTextContent('250');
  });
});
