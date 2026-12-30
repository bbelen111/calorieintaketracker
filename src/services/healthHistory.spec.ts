import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readHealthHistory } from './healthHistory.ts';
import { CapacitorMock, HealthMock } from '../tests/mocks/capacitor.ts';

const NOW = new Date(2026, 5, 30, 15, 0);

const useDevice = (platform: 'android' | 'ios') => {
  CapacitorMock.isNativePlatform.mockReturnValue(true);
  CapacitorMock.getPlatform.mockReturnValue(platform);
};

const sample = (value: number, startDate: Date, sourceId = 'com.scale') => ({
  value,
  startDate: startDate.toISOString(),
  endDate: startDate.toISOString(),
  sourceId,
});

describe('readHealthHistory', () => {
  beforeEach(() => {
    useDevice('android');
    HealthMock.requestAuthorization.mockReset().mockResolvedValue({
      readAuthorized: ['weight', 'bodyFat'],
      historyAccessAvailable: true,
      historyAccessAuthorized: true,
    });
    HealthMock.readSamples.mockReset().mockResolvedValue({ samples: [] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks only for the ticked kinds, and for older data only past 30 days', async () => {
    await readHealthHistory({ kinds: ['weight'], days: 30, now: NOW });
    expect(HealthMock.requestAuthorization).toHaveBeenLastCalledWith({
      read: ['weight'],
    });

    await readHealthHistory({ kinds: ['weight'], days: 90, now: NOW });
    expect(HealthMock.requestAuthorization).toHaveBeenLastCalledWith({
      read: ['weight'],
      requestHistoryAccess: true,
    });
  });

  it('reads whole local days, without a sample limit', async () => {
    await readHealthHistory({ kinds: ['weight'], days: 30, now: NOW });

    expect(HealthMock.readSamples).toHaveBeenCalledTimes(1);
    expect(HealthMock.readSamples).toHaveBeenCalledWith(
      expect.objectContaining({
        dataType: 'weight',
        startDate: new Date(2026, 5, 1).toISOString(),
        endDate: NOW.toISOString(),
        limit: 0,
      })
    );
  });

  it('files a reading under the local day it was taken', async () => {
    const lateEvening = new Date(2026, 5, 10, 23, 45);
    HealthMock.readSamples.mockResolvedValue({
      samples: [sample(81.36, lateEvening)],
    });

    const { candidates } = await readHealthHistory({
      kinds: ['weight'],
      days: null,
      now: NOW,
    });

    expect(candidates).toEqual({
      sourceLabel: 'Health Connect',
      weight: [
        {
          date: '2026-06-10',
          value: 81.36,
          timeMs: lateEvening.getTime(),
          source: 'com.scale',
        },
      ],
    });
  });

  it.each([
    ['android', 22.5],
    ['ios', 0.225],
  ] as const)(
    'reads body fat as a percentage on %s',
    async (platform, value) => {
      useDevice(platform);
      HealthMock.readSamples.mockResolvedValue({
        samples: [sample(value, NOW)],
      });

      const { candidates } = await readHealthHistory({
        kinds: ['bodyFat'],
        days: 90,
        now: NOW,
      });

      expect(candidates.bodyFat?.[0]?.value).toBeCloseTo(22.5, 6);
    }
  );

  it('reads what is allowed and names what was refused', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
      historyAccessAvailable: true,
      historyAccessAuthorized: false,
    });

    const result = await readHealthHistory({
      kinds: ['weight', 'bodyFat'],
      days: 365,
      now: NOW,
    });

    expect(result).toMatchObject({
      refused: ['bodyFat'],
      failed: [],
      history: 'refused',
    });
    expect(HealthMock.readSamples).toHaveBeenCalledTimes(1);
  });

  it('tells an old Health Connect from a refusal, and iOS has no cap', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
      historyAccessAvailable: false,
      historyAccessAuthorized: false,
    });
    const options = { kinds: ['weight'], days: 365, now: NOW } as const;
    expect((await readHealthHistory(options)).history).toBe('unsupported');

    useDevice('ios');
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
    });
    expect((await readHealthHistory(options)).history).toBe('full');
  });

  it('keeps the readings of one kind when the other fails', async () => {
    HealthMock.readSamples.mockImplementation(async (options) => {
      if (options?.dataType === 'bodyFat') {
        throw new Error('rate limited');
      }
      return { samples: [sample(80, NOW)] };
    });

    const { candidates, failed } = await readHealthHistory({
      kinds: ['weight', 'bodyFat'],
      days: 30,
      now: NOW,
    });

    expect(failed).toEqual(['bodyFat']);
    expect(candidates.weight).toHaveLength(1);
    expect(candidates.bodyFat).toBeUndefined();
  });
});
