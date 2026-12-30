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
  const view = render(
    <ImportHubModal
      isOpen
      isClosing={false}
      onClose={onClose}
      onRequestConfirm={onRequestConfirm}
      {...props}
    />
  );
  return { ...view, onClose, onRequestConfirm, user: userEvent.setup() };
};

const openReview = async (user: ReturnType<typeof userEvent.setup>) => {
  const find = await screen.findByRole('button', { name: 'Find data' });
  await waitFor(() => expect(find).toBeEnabled());
  await user.click(find);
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
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reviews first, keeps your own entry, saves the rest and undoes it', async () => {
    const { user } = renderHub();
    await user.click(
      await screen.findByRole('button', { name: /Health Connect/ })
    );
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

  it('opens a tracker shortcut on that kind only', async () => {
    const { user, onClose } = renderHub({ initialKind: 'weight' });

    expect(screen.getByRole('checkbox', { name: 'Weight' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'Body fat' })
    ).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says why nothing was read when access is refused', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({ readAuthorized: [] });
    const onManageAccess = vi.fn();
    const { user } = renderHub({ initialKind: 'weight', onManageAccess });
    await openReview(user);

    expect(await screen.findByText('Nothing to import')).toBeInTheDocument();
    expect(
      screen.getByText(/Weight wasn't read because access is off/)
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
    expect(await screen.findByText('Looking for data…')).toBeInTheDocument();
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
