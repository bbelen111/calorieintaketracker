import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportHubModal } from './ImportHubModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { clearImportBatches } from '../../../../utils/data/importBatchesDatabase.ts';
import { formatDateKeyLocal } from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import {
  CapacitorMock,
  HealthMock,
  HealthNutritionMock,
  WorkoutDetailsMock,
} from '../../../../tests/mocks/capacitor.ts';
import type { ImportHubModalProps } from './ImportHubModal.tsx';
import type { ConfirmActionRequest } from '../../../../types/ui.ts';

const INITIAL_STORE = useEnergyMapStore.getState();

/** Noon, `days` ago. */
const daysAgo = (days: number): Date => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return date;
};
const keyOf = (days: number) => formatDateKeyLocal(daysAgo(days))!;

const weighIn = (days: number, value: number) => ({
  value,
  startDate: daysAgo(days).toISOString(),
  endDate: daysAgo(days).toISOString(),
  sourceId: 'com.scale',
});

const getWeights = () =>
  Object.fromEntries(
    useEnergyMapStore
      .getState()
      .userData.weightEntries.map(({ date, weight }) => [date, weight])
  );

const renderHub = (props: Partial<ImportHubModalProps> = {}) => {
  const onClose = vi.fn();
  const onRequestConfirm = vi.fn<(request: ConfirmActionRequest) => void>();
  const onRestoreBackup = vi.fn<ImportHubModalProps['onRestoreBackup']>();
  const view = render(
    <ImportHubModal
      isOpen
      isClosing={false}
      onClose={onClose}
      onRequestConfirm={onRequestConfirm}
      onRestoreBackup={onRestoreBackup}
      {...props}
    />
  );
  return {
    ...view,
    onClose,
    onRequestConfirm,
    onRestoreBackup,
    user: userEvent.setup(),
  };
};

const pickFile = (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  text: string
) => user.upload(screen.getByTestId('import-hub-file'), new File([text], name));

const openOptions = async (user: ReturnType<typeof userEvent.setup>) => {
  const source = await screen.findByRole('button', { name: /Health Connect/ });
  await waitFor(() => expect(source).toBeEnabled());
  await user.click(source);
};

const openReview = async (user: ReturnType<typeof userEvent.setup>) => {
  await openOptions(user);
  await user.click(screen.getByRole('button', { name: 'Find data' }));
};

describe('ImportHubModal', () => {
  beforeEach(async () => {
    useEnergyMapStore.setState(INITIAL_STORE, true);
    useEnergyMapStore.setState({
      userData: {
        ...INITIAL_STORE.userData,
        bodyFatTrackingEnabled: true,
        weightEntries: [{ date: keyOf(5), weight: 82 }],
      },
    });
    await clearImportBatches();
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    CapacitorMock.getPlatform.mockReturnValue('android');
    HealthMock.isAvailable.mockReset().mockResolvedValue({ available: true });
    HealthMock.requestAuthorization.mockReset().mockResolvedValue({
      readAuthorized: ['weight', 'bodyFat'],
      historyAccessAvailable: true,
      historyAccessAuthorized: true,
    });
    HealthMock.readSamples.mockReset().mockImplementation(async (options) => ({
      samples:
        options?.dataType === 'weight'
          ? [weighIn(5, 81), weighIn(4, 80.8), weighIn(3, 80.6)]
          : [],
    }));
    HealthMock.queryWorkouts.mockReset().mockResolvedValue({ workouts: [] });
    HealthMock.queryAggregated.mockReset().mockResolvedValue({ samples: [] });
    WorkoutDetailsMock.readWorkout.mockReset().mockResolvedValue({});
    HealthNutritionMock.readNutrition
      .mockReset()
      .mockResolvedValue({ records: [] });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reviews first, keeps your own entry, saves the rest and undoes it', async () => {
    const { user } = renderHub();
    await openReview(user);

    expect(await screen.findByText('2 new · 1 clash')).toBeInTheDocument();
    expect(getWeights()).toEqual({ [keyOf(5)]: 82 });
    const clash = screen.getByRole('group', {
      name: `Value for ${formatDateLabel(keyOf(5))}`,
    });
    expect(
      within(clash).getByRole('button', { name: 'Keep 82 kg' })
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Import 2 items' }));
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    expect(getWeights()).toEqual({
      [keyOf(5)]: 82,
      [keyOf(4)]: 80.8,
      [keyOf(3)]: 80.6,
    });

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Import undone')).toBeInTheDocument();
    expect(getWeights()).toEqual({ [keyOf(5)]: 82 });
  });

  it('imports over your entry only once you switch it, and skips unticked days', async () => {
    const { user } = renderHub({ initialKind: 'weight' });
    await openReview(user);

    await user.click(await screen.findByRole('button', { name: 'Use 81 kg' }));
    await user.click(
      screen.getByRole('checkbox', {
        name: new RegExp(formatDateLabel(keyOf(3))),
      })
    );
    await user.click(screen.getByRole('button', { name: 'Import 2 items' }));

    await screen.findByText('Import complete');
    expect(getWeights()).toEqual({ [keyOf(5)]: 81, [keyOf(4)]: 80.8 });
  });

  it('takes one app per day for food that two apps logged', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['dietaryEnergyConsumed'],
    });
    const meal = (days: number, sourceName: string, calories: number) => ({
      sourceName,
      startMs: daysAgo(days).getTime(),
      name: `${sourceName} rice`,
      meal: 'lunch',
      calories,
    });
    HealthNutritionMock.readNutrition.mockResolvedValue({
      records: [
        meal(2, 'Alpha', 500),
        meal(3, 'Alpha', 510),
        meal(3, 'Beta', 620),
        meal(4, 'Alpha', 530),
        meal(4, 'Beta', 640),
      ],
    });
    const { user } = renderHub({ initialKind: 'food' });
    await openReview(user);

    expect(await screen.findByText('3 new')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Beta.*2 days/ }));
    await user.click(
      within(
        screen.getByRole('group', {
          name: `App for ${formatDateLabel(keyOf(4))}`,
        })
      ).getByRole('button', { name: 'Alpha' })
    );
    await user.click(screen.getByRole('button', { name: 'Import 3 items' }));
    await screen.findByText('Import complete');

    const { nutritionData } = useEnergyMapStore.getState().userData;
    const listNames = (days: number) =>
      nutritionData[keyOf(days)]?.lunch?.map(({ name }) => name);
    expect([2, 3, 4].map(listNames)).toEqual([
      ['Alpha rice'],
      ['Beta rice'],
      ['Alpha rice'],
    ]);
  });

  it('opens a tracker shortcut on that kind only', async () => {
    const { user, onClose } = renderHub({ initialKind: 'weight' });
    await openOptions(user);

    expect(screen.getByRole('checkbox', { name: 'Weight' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'Body fat' })
    ).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('takes a file from a tracker shortcut, without a health store too', async () => {
    HealthMock.isAvailable.mockResolvedValue({ available: false });
    const { user } = renderHub({ initialKind: 'weight' });
    await pickFile(
      user,
      'body.csv',
      `Date,Weight (kg),Body fat %,Steps\n${keyOf(8)},81,20,9000\n`
    );

    expect(
      await screen.findByRole('checkbox', { name: 'Weight' })
    ).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Steps' })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Review import' }));
    await user.click(
      await screen.findByRole('button', { name: 'Import 1 item' })
    );
    await screen.findByText('Import complete');
    expect(getWeights()[keyOf(8)]).toBe(81);
  });

  it('says why nothing was read when access is refused', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({ readAuthorized: [] });
    const onManageAccess = vi.fn();
    const { user } = renderHub({ initialKind: 'weight', onManageAccess });
    await openReview(user);

    expect(await screen.findByText('Nothing to import')).toBeInTheDocument();
    expect(
      screen.getByText(/access is off in Health Connect: weight/)
    ).toBeInTheDocument();
    expect(HealthMock.readSamples).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('button', { name: 'Manage permissions' })
    );
    expect(onManageAccess).toHaveBeenCalledTimes(1);
  });

  it('says when only the last 30 days could be read', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
      historyAccessAvailable: true,
      historyAccessAuthorized: false,
    });
    const { user } = renderHub({ initialKind: 'weight' });
    await openReview(user);

    expect(
      await screen.findByText(/shares only about the last 30 days until/)
    ).toBeInTheDocument();
  });

  it('shows an empty result and lets you change the options', async () => {
    HealthMock.readSamples.mockResolvedValue({ samples: [] });
    const { user } = renderHub({ initialKind: 'weight' });
    await openReview(user);

    expect(await screen.findByText('Nothing to import')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Change what to import' })
    );
    expect(
      screen.getByRole('button', { name: 'Find data' })
    ).toBeInTheDocument();
  });

  it('ignores a read that finishes after it was cancelled', async () => {
    let finishRead = () => {};
    HealthMock.readSamples.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRead = () => resolve({ samples: [weighIn(4, 80)] });
        })
    );
    const { user } = renderHub({ initialKind: 'weight' });
    await openReview(user);
    expect(await screen.findByText('Reading weight…')).toBeInTheDocument();
    await waitFor(() => expect(HealthMock.readSamples).toHaveBeenCalled());

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => finishRead());

    expect(
      screen.getByRole('button', { name: 'Find data' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Review import')).toBeNull();
  });

  it('changes nothing and says so when the save fails', async () => {
    useEnergyMapStore.setState({ applyImportBatch: async () => null });
    const { user } = renderHub({ initialKind: 'weight' });
    await openReview(user);
    await user.click(
      await screen.findByRole('button', { name: 'Import 2 items' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "The import couldn't be saved. Nothing was changed."
    );
    expect(getWeights()).toEqual({ [keyOf(5)]: 82 });
  });

  it('lists past imports and undoes one after confirming', async () => {
    const first = renderHub({ initialKind: 'weight' });
    await openReview(first.user);
    await first.user.click(
      await screen.findByRole('button', { name: 'Import 2 items' })
    );
    await screen.findByText('Import complete');
    first.unmount();

    const { user, onRequestConfirm } = renderHub();
    await user.click(
      await screen.findByRole('button', { name: 'Undo import of 2 weigh-ins' })
    );
    expect(getWeights()).toHaveProperty(keyOf(4));

    await act(async () => onRequestConfirm.mock.calls[0]![0].onConfirm());
    await waitFor(() => expect(getWeights()).toEqual({ [keyOf(5)]: 82 }));
    await waitFor(() =>
      expect(screen.queryByText('Recent imports')).toBeNull()
    );
  });

  it('imports workouts once an unmatched activity has a type', async () => {
    const workout = (id: string, workoutType: string, days: number) => ({
      platformId: id,
      workoutType,
      duration: 1800,
      startDate: daysAgo(days).toISOString(),
      endDate: new Date(daysAgo(days).getTime() + 1_800_000).toISOString(),
    });
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['workouts', 'heartRate'],
    });
    HealthMock.queryWorkouts.mockImplementation(async (options) => ({
      workouts: [
        workout('run', 'running', 4),
        workout('golf-1', 'golf', 3),
        workout('golf-2', 'golf', 2),
      ].filter(
        ({ startDate }) =>
          startDate >= options!.startDate! && startDate < options!.endDate!
      ),
    }));
    const { user } = renderHub({ initialKind: 'workouts' });
    await openReview(user);

    expect(await screen.findByText('3 new')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Import 1 item' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Workouts without a type are left out.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Golf.*Choose type/ }));
    await user.click(
      await screen.findByText(
        useEnergyMapStore.getState().cardioTypes.rowing_outdoor!.label
      )
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(
      await screen.findByRole('button', { name: 'Import 3 items' })
    );

    await screen.findByText('Import complete');
    const sessions = useEnergyMapStore.getState().userData.cardioSessions;
    expect(
      sessions
        .map(({ healthWorkoutId, type, effortType, intensity }) => [
          healthWorkoutId,
          type,
          effortType,
          intensity,
        ])
        .sort()
    ).toEqual([
      ['golf-1', 'rowing_outdoor', 'intensity', 'moderate'],
      ['golf-2', 'rowing_outdoor', 'intensity', 'moderate'],
      ['run', 'road_run', 'intensity', 'moderate'],
    ]);
  });

  it('leaves out workouts and heart rate while tracking is off', async () => {
    useEnergyMapStore.setState((state) => ({
      userData: { ...state.userData, heartRateTrackingEnabled: false },
    }));
    const { user } = renderHub({ initialKind: 'weight' });
    await openOptions(user);
    expect(
      screen.getAllByRole('checkbox').map((element) => element.textContent)
    ).toEqual(['Weight', 'Body fat', 'Food', 'Steps']);
  });

  describe('files', () => {
    it('asks for what a file leaves unclear, then imports it', async () => {
      const { user } = renderHub();
      await pickFile(
        user,
        'scale.csv',
        `Date,Weight\n${keyOf(8)},180\n${keyOf(5)},178\n`
      );

      const reviewButton = await screen.findByRole('button', {
        name: 'Review import',
      });
      expect(reviewButton).toBeDisabled();
      expect(
        screen.getByText('Still to choose: the weight unit.')
      ).toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: 'lb' }));
      await user.click(reviewButton);

      expect(await screen.findByText('1 new · 1 clash')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Import 1 item' }));
      expect(
        await screen.findByText('Added 1 weigh-in from scale.csv.')
      ).toBeInTheDocument();
      expect(getWeights()).toEqual({ [keyOf(8)]: 81.65, [keyOf(5)]: 82 });
    });

    it('imports resting heart rate, and offers it only while it is tracked', async () => {
      const csv = `Date,Resting heart rate\n${keyOf(8)},52\n${keyOf(7)},53\n`;
      const { user, unmount } = renderHub();
      await pickFile(user, 'pulse.csv', csv);
      expect(
        await screen.findByRole('checkbox', { name: 'Heart rate' })
      ).toBeChecked();
      await user.click(screen.getByRole('button', { name: 'Review import' }));
      await user.click(
        await screen.findByRole('button', { name: 'Import 2 items' })
      );
      await screen.findByText('Import complete');
      expect(
        useEnergyMapStore
          .getState()
          .userData.heartRateEntries.map(({ date, restingHr }) => [
            date,
            restingHr,
          ])
          .toSorted()
      ).toEqual([
        [keyOf(8), 52],
        [keyOf(7), 53],
      ]);
      unmount();

      useEnergyMapStore.setState((state) => ({
        userData: { ...state.userData, heartRateTrackingEnabled: false },
      }));
      const off = renderHub();
      await pickFile(off.user, 'pulse.csv', csv);
      await screen.findByRole('checkbox', { name: 'Steps' });
      expect(
        screen.queryByRole('checkbox', { name: 'Heart rate' })
      ).not.toBeInTheDocument();
    });

    it('lets the user correct a column', async () => {
      const { user } = renderHub();
      await pickFile(
        user,
        'log.csv',
        `Date,Weight trend (kg),Scale (kg)\n${keyOf(8)},81,80\n`
      );
      await user.click(
        await screen.findByRole('button', { name: /^Weight ?Weight trend/ })
      );
      await user.click(
        await screen.findByRole('option', { name: /Scale \(kg\)/ })
      );
      await user.click(screen.getByRole('button', { name: 'Review import' }));
      await user.click(
        await screen.findByRole('button', { name: 'Import 1 item' })
      );
      await screen.findByText('Import complete');
      expect(getWeights()[keyOf(8)]).toBe(80);
    });

    it('needs no matching for a file it knows', async () => {
      const { user } = renderHub();
      await pickFile(
        user,
        'servings.csv',
        `Day,Time,Group,Food Name,Amount,Energy (kcal),Protein (g)\n${keyOf(3)},,Lunch,Rice,200.00 g,260,5\n`
      );
      await user.click(
        await screen.findByRole('button', { name: 'Import 1 item' })
      );
      expect(
        await screen.findByText('Added 1 day of food from Cronometer.')
      ).toBeInTheDocument();
      const [rice] =
        useEnergyMapStore.getState().userData.nutritionData[keyOf(3)]!.lunch!;
      expect(rice).toMatchObject({ name: 'Rice', grams: 200, calories: 260 });
    });

    it('imports a recorded workout with its heart rate and route', async () => {
      const at = (minutes: number) =>
        new Date(daysAgo(3).getTime() + minutes * 60_000).toISOString();
      const point = (minutes: number) =>
        `<trkpt lat="14.${500 + minutes}" lon="121"><time>${at(minutes)}</time><extensions><hr>140</hr></extensions></trkpt>`;
      const { user } = renderHub();
      await pickFile(
        user,
        'run.gpx',
        `<gpx><trk><type>running</type><trkseg>${Array.from({ length: 11 }, (_, minutes) => point(minutes)).join('')}</trkseg></trk></gpx>`
      );
      await user.click(
        await screen.findByRole('button', { name: 'Import 1 item' })
      );
      expect(
        await screen.findByText('Added 1 workout from run.gpx.')
      ).toBeInTheDocument();
      expect(
        useEnergyMapStore.getState().userData.cardioSessions
      ).toMatchObject([
        {
          type: 'road_run',
          activeDurationSeconds: 600,
          averageHeartRate: 140,
          heartRateSource: 'file',
          hasDetails: true,
        },
      ]);
    });

    it('hands a backup to the replace flow and says how it went', async () => {
      const { user, onRestoreBackup } = renderHub();
      await pickFile(
        user,
        'backup.json',
        JSON.stringify({
          app: 'Energy Map',
          formatVersion: 1,
          data: { weightEntries: [] },
        })
      );
      await waitFor(() => expect(onRestoreBackup).toHaveBeenCalledTimes(1));
      act(() => onRestoreBackup.mock.calls[0]![1](true));
      expect(
        screen.getByText('Backup restored. Your data has been replaced.')
      ).toBeInTheDocument();
    });

    it('says why a file cannot be read', async () => {
      const { user } = renderHub();
      await pickFile(user, 'photo.jpg', '\0\0');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /nothing the app can read/
      );
    });
  });

  it('offers no health source where there is none', async () => {
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    CapacitorMock.getPlatform.mockReturnValue('web');
    renderHub();

    expect(
      await screen.findByText("It isn't available on this device.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Health Connect/ })
    ).toBeDisabled();
  });
});
