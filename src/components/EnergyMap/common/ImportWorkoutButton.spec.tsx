import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportWorkoutButton } from './ImportWorkoutButton.tsx';
import {
  connectHeartRateSync,
  initializeHeartRateSync,
  resetHeartRateSyncState,
} from '../../../services/heartRateSync.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { cardioTypes } from '../../../constants/cardio/cardioTypes.ts';
import {
  CapacitorMock,
  HealthMock,
  WorkoutDetailsMock,
} from '../../../tests/mocks/capacitor.ts';
import type { CardioSession } from '../../../types/sessions.ts';
import type { DateKey } from '../../../types/primitives.ts';

const INITIAL_STORE = useEnergyMapStore.getState();

const START = new Date(2026, 2, 10, 7, 0).getTime();
const END = START + 30 * 60_000;

const workout = (overrides = {}) => ({
  workoutType: 'cycling',
  startDate: new Date(START).toISOString(),
  endDate: new Date(END).toISOString(),
  duration: 1800,
  totalEnergyBurned: 300,
  platformId: 'w1',
  sourceId: 'watch',
  sourceName: 'Galaxy Watch',
  ...overrides,
});

const watchSamples = (bpm: number) =>
  Array.from({ length: 31 }, (_, minute) => ({
    startDate: new Date(START + minute * 60_000).toISOString(),
    value: bpm,
    sourceId: 'watch',
    deviceType: 'watch',
  }));

const renderButton = (props = {}) =>
  render(
    <ImportWorkoutButton
      kind="cardio"
      session={{ type: 'treadmill_walk', effortType: 'intensity' }}
      onChange={vi.fn()}
      dateKey={'2026-03-10' as DateKey}
      cardioTypes={cardioTypes}
      onNote={vi.fn()}
      {...props}
    />
  );

/**
 * Sessions stay manual: the button only PREFILLS a draft from a workout the
 * user picks. Without a connected watch sync, its list offers to connect.
 */
describe('ImportWorkoutButton', () => {
  beforeEach(() => {
    useEnergyMapStore.setState(INITIAL_STORE);
    resetHeartRateSyncState();
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    HealthMock.isAvailable.mockResolvedValue({ available: true });
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['heartRate', 'restingHeartRate', 'vo2Max', 'workouts'],
      writeAuthorized: [],
    });
    HealthMock.queryAggregated.mockResolvedValue({ samples: [] });
    HealthMock.readSamples.mockResolvedValue({ samples: [] });
    HealthMock.queryWorkouts.mockReset().mockResolvedValue({
      workouts: [workout()],
    });
    WorkoutDetailsMock.readWorkout.mockReset().mockResolvedValue({});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  const openImport = async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    return user;
  };

  it('offers to connect, then lists the workouts', async () => {
    await initializeHeartRateSync();
    const user = await openImport();
    expect(HealthMock.queryWorkouts).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Cycling')).toBeInTheDocument();
  });

  it('says why when the permission is denied, and can try again', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: [],
      writeAuthorized: [],
    });
    await initializeHeartRateSync();
    const user = await openImport();

    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /permission denied/i
    );
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled();
  });

  it('explains itself where there is no health store', async () => {
    await openImport();
    expect(
      screen.getByText("Health Connect isn't available on this device.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('can check again when the day has no workouts', async () => {
    HealthMock.queryWorkouts.mockResolvedValueOnce({ workouts: [] });
    await connectHeartRateSync();
    HealthMock.queryWorkouts
      .mockReset()
      .mockResolvedValueOnce({ workouts: [] })
      .mockResolvedValue({ workouts: [workout()] });
    const user = await openImport();

    expect(
      await screen.findByRole('heading', { name: /no workouts on/i })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Cycling')).toBeInTheDocument();
  });

  it('re-checks in place without swapping the empty state', async () => {
    HealthMock.queryWorkouts.mockResolvedValueOnce({ workouts: [] });
    await connectHeartRateSync();
    let resolveCheck!: (result: { workouts: [] }) => void;
    HealthMock.queryWorkouts
      .mockReset()
      .mockResolvedValueOnce({ workouts: [] })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCheck = resolve;
          })
      );
    const user = await openImport();

    const heading = await screen.findByRole('heading', {
      name: /no workouts on/i,
    });
    // heading -> empty-state root -> SmoothHeight's keyed swap wrapper
    const swapWrapper = heading.parentElement!.parentElement;
    await user.click(screen.getByRole('button', { name: 'Check again' }));

    const checking = screen.getByRole('button', { name: 'Checking…' });
    expect(checking).toBeDisabled();
    expect(checking).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Reading workouts…')).toBeNull();
    expect(screen.getByRole('heading', { name: /no workouts on/i })).toBe(
      heading
    );
    expect(heading.parentElement!.parentElement).toBe(swapWrapper);

    await user.click(checking);
    expect(HealthMock.queryWorkouts).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveCheck({ workouts: [] });
    });
    expect(
      await screen.findByRole('button', { name: 'Check again' })
    ).toBeEnabled();
    expect(screen.getByRole('heading', { name: /no workouts on/i })).toBe(
      heading
    );
  });

  it('points to Settings while heart rate is switched off', async () => {
    await connectHeartRateSync();
    useEnergyMapStore
      .getState()
      .handleUserDataChange('heartRateTrackingEnabled', false);
    HealthMock.queryWorkouts.mockClear();
    await openImport();
    expect(screen.getByText(/turn it on in Settings/i)).toBeInTheDocument();
    expect(HealthMock.queryWorkouts).not.toHaveBeenCalled();
  });

  it('prefills type, time, duration and the watch heart rate from the picked workout', async () => {
    await connectHeartRateSync();
    HealthMock.readSamples
      .mockReset()
      .mockImplementation(async ({ dataType }) => {
        if (dataType === 'heartRate') {
          return { samples: watchSamples(138) };
        }
        if (dataType === 'steps') {
          return {
            samples: [
              {
                startDate: new Date(START).toISOString(),
                endDate: new Date(END).toISOString(),
                value: 120,
                sourceId: 'phone',
              },
            ],
          };
        }
        throw new Error('not permitted');
      });
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onNote = vi.fn();
    renderButton({ onChange, onNote });

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    await user.click(await screen.findByText('Cycling'));
    await user.click(
      await screen.findByRole('button', { name: 'Use workout' })
    );

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0][0]).toMatchObject({
      type: 'bike_outdoor',
      startTime: '07:00',
      activeDurationSeconds: 1800,
      healthWorkoutId: 'w1',
      effortType: 'heartRate',
      averageHeartRate: 138,
      heartRateSource: 'healthConnect',
      metrics: { recordedSteps: 120, recordedStepsSource: 'phone' },
    });
    // The watch's own calorie figure is never copied into the session
    expect(onChange.mock.calls[0][0]).not.toHaveProperty('calories');
    expect(onNote).toHaveBeenLastCalledWith(
      expect.stringMatching(/Imported · avg 138 bpm/)
    );
  });

  it('leaves the pauses the native bridge reports out of the average', async () => {
    await connectHeartRateSync();
    HealthMock.readSamples
      .mockReset()
      .mockImplementation(async ({ dataType }) => ({
        samples:
          dataType === 'heartRate'
            ? watchSamples(150).map((sample, minute) =>
                minute > 10 && minute < 20 ? { ...sample, value: 80 } : sample
              )
            : [],
      }));
    WorkoutDetailsMock.readWorkout.mockResolvedValue({
      pauses: [{ startMs: START + 600_000, endMs: START + 1_200_000 }],
      elevationGainMeters: 42,
    });
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderButton({ onChange });

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    await user.click(await screen.findByText('Cycling'));
    await user.click(
      await screen.findByRole('button', { name: 'Use workout' })
    );

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(WorkoutDetailsMock.readWorkout).toHaveBeenCalledWith({
      workoutId: 'w1',
      askForRoute: true,
    });
    expect(onChange.mock.calls[0][0]).toMatchObject({
      activeDurationSeconds: 1200,
      pausedSeconds: 600,
      averageHeartRate: 150,
      metrics: { elevationGainMeters: 42 },
    });
  });

  it('shows the whole import for review and applies nothing on Back', async () => {
    await connectHeartRateSync();
    HealthMock.queryWorkouts.mockResolvedValue({
      workouts: [workout({ totalDistance: 12_340 })],
    });
    WorkoutDetailsMock.readWorkout.mockResolvedValue({
      title: 'Morning loop',
      pauses: [{ startMs: START + 600_000, endMs: START + 690_000 }],
      elevationGainMeters: 0,
    });
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderButton({ onChange });

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    // The list already names the distance
    expect(await screen.findByText(/12\.34 km/)).toBeInTheDocument();
    await user.click(screen.getByText('Cycling'));

    const row = async (label: string) =>
      (await screen.findByText(label)).nextElementSibling;
    expect(await row('Active time')).toHaveTextContent('28 min 30 s');
    expect(await row('Paused')).toHaveTextContent('1 min 30 s');
    expect(await row('Distance')).toHaveTextContent('12.34 km');
    // A recorded 0 is shown; what was not recorded has no row
    expect(await row('Climb')).toHaveTextContent('0 m');
    expect(await row('Title')).toHaveTextContent('Morning loop');
    expect(screen.queryByText('Average power')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Cycling')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('still imports when the native bridge fails', async () => {
    await connectHeartRateSync();
    WorkoutDetailsMock.readWorkout.mockRejectedValue(new Error('no bridge'));
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderButton({ onChange });

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    await user.click(await screen.findByText('Cycling'));
    await user.click(
      await screen.findByRole('button', { name: 'Use workout' })
    );

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ activeDurationSeconds: 1800 })
      )
    );
  });

  it('imports just the time and duration when no heart rate was recorded', async () => {
    await connectHeartRateSync();
    HealthMock.readSamples.mockReset().mockResolvedValue({ samples: [] });
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onNote = vi.fn();
    renderButton({ onChange, onNote });

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    await user.click(await screen.findByText('Cycling'));
    await user.click(
      await screen.findByRole('button', { name: 'Use workout' })
    );

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0][0].averageHeartRate).toBeUndefined();
    expect(onNote).toHaveBeenLastCalledWith(
      expect.stringMatching(/No heart rate was recorded/)
    );
  });

  it('greys out a workout that was already imported', async () => {
    await connectHeartRateSync();
    useEnergyMapStore.setState({
      userData: {
        ...useEnergyMapStore.getState().userData,
        cardioSessions: [
          { id: 's1', date: '2026-03-10', healthWorkoutId: 'w1' },
        ] as CardioSession[],
      },
    });
    const user = userEvent.setup();
    renderButton();

    await user.click(
      screen.getByRole('button', { name: 'Import workout from watch' })
    );
    const row = (await screen.findByText('Cycling')).closest('button');
    expect(row).toBeDisabled();
    expect(screen.getByText('Imported')).toBeInTheDocument();
  });
});
