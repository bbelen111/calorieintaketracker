/**
 * Weight and body-fat reads from the platform health store
 * (`@capgo/capacitor-health`), for the import hub. Read-only on both platforms.
 */
import { Health } from '@capgo/capacitor-health';
import { formatDateKeyLocal } from '../utils/data/dateKeys.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import { isIOS } from '../utils/platform.ts';
import type { ReadingCandidate } from '../types/imports.ts';
import type { TimeWindow } from '../types/sessions.ts';

export type BodyMetricKind = 'weight' | 'bodyFat';

/**
 * HealthKit's percent unit is a 0-1 fraction, and the plugin passes it on
 * labelled "percent"; Health Connect sends 0-100.
 */
const getValueScale = (kind: BodyMetricKind): number =>
  kind === 'bodyFat' && isIOS() ? 100 : 1;

/** Every reading in the window (kg or percent), or `null` when it can't be read. */
export const readBodyMetric = async (
  kind: BodyMetricKind,
  { startMs, endMs }: TimeWindow
): Promise<ReadingCandidate[] | null> => {
  try {
    const result = await Health.readSamples({
      dataType: kind,
      startDate: new Date(startMs).toISOString(),
      endDate: new Date(endMs).toISOString(),
      limit: 0,
      ascending: true,
    });
    const scale = getValueScale(kind);
    return (result?.samples ?? []).map((sample) => {
      const measuredAt = new Date(sample.startDate);
      return {
        date: formatDateKeyLocal(measuredAt) ?? '',
        value: Number(sample.value) * scale,
        timeMs: measuredAt.getTime(),
        source: sample.sourceId ?? sample.sourceName ?? null,
      };
    });
  } catch (error) {
    console.warn(
      `[Import] ${kind} read failed:`,
      getErrorMessage(error, String(error))
    );
    return null;
  }
};
