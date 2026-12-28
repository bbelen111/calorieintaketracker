import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { QuickCardioModal } from './QuickCardioModal.tsx';
import { QuickTrainingModal } from './QuickTrainingModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { cardioTypes } from '../../../../constants/cardio/cardioTypes.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import type { UserEvent } from '@testing-library/user-event';
import type { SessionDraft } from '../../../../types/sessions.ts';
import type { UnitPreferences } from '../../../../types/userData.ts';

const INITIAL_STORE = useEnergyMapStore.getState();
const noop = () => {};

/** Holds the draft like the session controllers do. */
const renderForm = (
  Form: typeof QuickCardioModal | typeof QuickTrainingModal,
  initial: SessionDraft,
  props = {}
) => {
  const latest = { current: initial };
  const Harness = () => {
    const [session, setSession] = useState(initial);
    return (
      <Form
        isOpen
        isClosing={false}
        cardioTypes={cardioTypes}
        customCardioTypes={{}}
        session={session}
        onChange={(next: SessionDraft) => {
          latest.current = next;
          setSession(next);
        }}
        onCancel={noop}
        onSave={noop}
        onDurationClick={noop}
        onStartTimePickerClick={noop}
        {...props}
      />
    );
  };
  render(<Harness />);
  return latest;
};

const RUN = {
  date: '2026-03-10',
  type: 'road_run',
  startTime: '07:00',
  activeDurationSeconds: 1800,
  effortType: 'intensity',
  intensity: 'moderate',
} as SessionDraft;
const LIFT = {
  ...RUN,
  type: 'trainingtype_1',
  activeDurationSeconds: 3600,
} as SessionDraft;

beforeEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE);
  vi.spyOn(console, 'warn').mockImplementation(noop);
});

describe('cardio details', () => {
  const openDetails = (user: UserEvent) =>
    user.click(screen.getByRole('button', { name: 'Optional details' }));

  /** Picks a whole and a decimal on a field's wheels, then saves. */
  const pick = async (
    user: UserEvent,
    field: string,
    whole: string,
    decimal: string
  ) => {
    await user.click(
      screen.getByRole('button', { name: `Open ${field} picker` })
    );
    const [major, minor] = screen.getAllByRole('listbox');
    await user.click(within(major).getByRole('option', { name: whole }));
    await user.click(within(minor).getByRole('option', { name: decimal }));
    // The form behind the picker has a Save of its own
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  };

  it('prices by a picked distance and says so, until it is cleared', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    expect(screen.getByText('Based on intensity')).toBeInTheDocument();

    await openDetails(user);
    await pick(user, 'distance', '7', '.25');
    expect(draft.current.metrics).toEqual({ distanceMeters: 7250 });
    expect(
      screen.getByText('Based on distance, assumed flat')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Affects EPOC only; burn is set by distance/)
    ).toBeInTheDocument();

    await pick(user, 'average incline', '0', '.0');
    expect(draft.current.metrics!.avgInclinePercent).toBe(0);
    expect(screen.getByText('Based on distance and climb')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear distance' }));
    expect(draft.current.metrics).toEqual({ avgInclinePercent: 0 });
    expect(screen.queryByRole('button', { name: 'Clear distance' })).toBeNull();
  });

  it('stores a distance picked in miles as metres', async () => {
    useEnergyMapStore.getState().handleUserDataChange('unitPreferences', {
      distance: 'mi',
    } as UnitPreferences);
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    await openDetails(user);
    await pick(user, 'distance', '3', '.00');
    expect(draft.current.metrics!.distanceMeters).toBeCloseTo(4828.03, 1);
  });

  it('keeps the exact imported distance when the picker is saved unchanged', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, {
      ...RUN,
      metrics: { distanceMeters: 5247.3 },
    });
    await openDetails(user);
    await user.click(
      screen.getByRole('button', { name: 'Open distance picker' })
    );
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    expect(draft.current.metrics!.distanceMeters).toBe(5247.3);
  });

  it('offers power only where it can price the session', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, {
      ...RUN,
      type: 'bike_outdoor',
    });
    await openDetails(user);
    expect(
      screen.queryByRole('button', { name: 'Open average incline picker' })
    ).toBeNull();
    await pick(user, 'average power', '2', '15');
    expect(draft.current.metrics!.avgPowerWatts).toBe(215);
    expect(screen.getByText('Based on power')).toBeInTheDocument();
  });
});

describe('cardio session steps', () => {
  const EMPTY_IMPORT = {
    ...RUN,
    metrics: { recordedSteps: 0, recordedStepsSource: 'phone' },
  };

  it('asks about an import with no steps; the estimate is one tap away', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, EMPTY_IMPORT);
    expect(screen.getByText(/0 steps found in this window/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Use estimate' }));
    expect(draft.current.metrics).toEqual({});
    expect(screen.queryByText(/found in this window/)).toBeNull();
    expect(screen.getByText(/estimated from time and effort/)).toBeVisible();
  });

  it('takes a manual count, and Auto returns to the recorded one', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, EMPTY_IMPORT);
    await user.click(screen.getByRole('button', { name: 'Enter manually' }));
    await user.type(screen.getByLabelText('Steps in this session'), '4200');
    expect(draft.current).toMatchObject({
      stepOverlapMode: 'manual',
      manualSteps: 4200,
    });

    await user.click(screen.getByRole('button', { name: 'Auto' }));
    expect(draft.current).not.toHaveProperty('manualSteps');
    expect(draft.current.metrics!.recordedSteps).toBe(0);
  });

  it('hides the step source while the deduction is switched off', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    const toggle = screen.getByRole('switch', {
      name: 'Toggle avoid step double count',
    });
    await user.click(toggle);
    expect(draft.current.stepOverlapEnabled).toBe(false);
    expect(screen.queryByRole('group', { name: 'Session steps' })).toBeNull();
    await user.click(toggle);
    expect(screen.getByRole('group', { name: 'Session steps' })).toBeVisible();
  });

  it.each([
    ['the deduction is off', { stepOverlapEnabled: false }, {}],
    ['editing a favourite', {}, { mode: 'favourite' }],
  ])('shows no step source when %s', (_, overrides, props) => {
    renderForm(QuickCardioModal, { ...RUN, ...overrides }, props);
    expect(screen.queryByRole('group', { name: 'Session steps' })).toBeNull();
  });
});

describe('training effort', () => {
  it('RPE sets the intensity, and tapping an intensity clears RPE', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickTrainingModal, LIFT);
    await user.click(screen.getByRole('button', { name: 'Open RPE picker' }));
    await user.click(screen.getByText('9.5'));
    // The form behind the picker has a Save of its own
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);

    expect(draft.current).toMatchObject({ rpe: 9.5, intensity: 'vigorous' });
    expect(screen.getByText('Based on RPE 9.5')).toBeInTheDocument();

    // Even the level the RPE already stood for
    await user.click(screen.getByRole('button', { name: 'Vigorous' }));
    expect(draft.current).not.toHaveProperty('rpe');
    expect(screen.getByText('Based on intensity')).toBeInTheDocument();
  });

  it('hides RPE in heart-rate mode', () => {
    renderForm(QuickTrainingModal, {
      ...LIFT,
      rpe: 8,
      effortType: 'heartRate',
      averageHeartRate: 130,
    });
    expect(screen.queryByText('RPE (optional)')).toBeNull();
    expect(screen.getByText('Based on heart rate')).toBeInTheDocument();
  });

  it('sets and clears a body region', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickTrainingModal, LIFT);
    const lower = screen.getByRole('button', { name: 'Lower' });
    await user.click(lower);
    expect(draft.current.bodyRegion).toBe('lower');
    expect(lower).toHaveAttribute('aria-pressed', 'true');
    await user.click(lower);
    expect(draft.current).not.toHaveProperty('bodyRegion');
  });

  it('keeps a title and notes', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickTrainingModal, LIFT);
    await user.click(screen.getByRole('button', { name: 'Optional details' }));
    await user.type(screen.getByLabelText('Title'), 'Leg day');
    await user.type(screen.getByLabelText('Notes'), 'New shoes');
    expect(draft.current).toMatchObject({
      title: 'Leg day',
      notes: 'New shoes',
    });
  });
});

describe('past session dates', () => {
  it.each([
    ['QuickCardioModal', QuickCardioModal],
    ['QuickTrainingModal', QuickTrainingModal],
  ] as const)(
    '%s shows the date in a pill with a calendar icon like Calorie Breakdown',
    (_, Form) => {
      renderForm(Form, { ...RUN, date: '2020-01-15' });

      const chip = screen.getByText(/2020/);
      expect(chip).toHaveClass(
        'rounded-full',
        'text-accent-blue',
        'bg-accent-blue/10'
      );
      expect(chip.querySelector('svg')).not.toBeNull();
    }
  );

  it('hides the date chip for today', () => {
    const today = getTodayDateKey();
    renderForm(QuickCardioModal, { ...RUN, date: today });
    expect(screen.queryByText(new RegExp(today.slice(0, 4)))).toBeNull();
  });
});
