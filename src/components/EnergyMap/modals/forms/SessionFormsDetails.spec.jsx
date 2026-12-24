import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { QuickCardioModal } from './QuickCardioModal';
import { QuickTrainingModal } from './QuickTrainingModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { cardioTypes } from '../../../../constants/cardio/cardioTypes';

const INITIAL_STORE = useEnergyMapStore.getState();
const noop = () => {};

/** Holds the draft like the session controllers do. */
const renderForm = (Form, initial, props = {}) => {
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
        onChange={(next) => {
          latest.current = next;
          setSession(next);
        }}
        onCancel={noop}
        onSave={noop}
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
};
const LIFT = { ...RUN, type: 'trainingtype_1', activeDurationSeconds: 3600 };

beforeEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE);
  vi.spyOn(console, 'warn').mockImplementation(noop);
});

describe('cardio details', () => {
  const openDetails = (user) =>
    user.click(screen.getByRole('button', { name: 'Optional details' }));

  it('prices by a typed distance and says so', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    expect(screen.getByText('Based on intensity')).toBeInTheDocument();

    await openDetails(user);
    await user.type(screen.getByLabelText('Distance'), '5,25');
    expect(draft.current.metrics).toEqual({ distanceMeters: 5250 });
    expect(
      screen.getByText('Based on distance, assumed flat')
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Average incline'), '0');
    expect(screen.getByText('Based on distance and climb')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Distance'));
    expect(draft.current.metrics).toEqual({ avgInclinePercent: 0 });
  });

  it('stores a distance typed in miles as metres', async () => {
    useEnergyMapStore
      .getState()
      .handleUserDataChange('unitPreferences', { distance: 'mi' });
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    await openDetails(user);
    await user.type(screen.getByLabelText('Distance'), '3');
    expect(draft.current.metrics.distanceMeters).toBeCloseTo(4828.03, 1);
  });

  it('explains a number it cannot accept instead of dropping it silently', async () => {
    const user = userEvent.setup();
    const draft = renderForm(QuickCardioModal, RUN);
    await openDetails(user);
    await user.type(screen.getByLabelText('Average incline'), '90');
    await user.tab();
    expect(draft.current.metrics).toEqual({});
    expect(screen.getByLabelText('Average incline')).toHaveValue('90');
    expect(screen.getByText('Enter a number from 0 to 50.')).toBeVisible();
  });

  it('offers power only where it can price the session', async () => {
    const user = userEvent.setup();
    renderForm(QuickCardioModal, { ...RUN, type: 'bike_outdoor' });
    await openDetails(user);
    expect(screen.getByLabelText('Average power')).toBeInTheDocument();
    expect(screen.queryByLabelText('Average incline')).toBeNull();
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
    expect(draft.current.metrics.recordedSteps).toBe(0);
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
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1));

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
