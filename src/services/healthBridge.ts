/**
 * Shared health-store plumbing (Health Connect on Android, HealthKit on iOS)
 * for the step bridge (`hooks/useHealthConnect.ts`) and the heart-rate sync
 * (`services/heartRateSync.ts`), so both map availability identically.
 *
 * Platform gating goes through `utils/platform.ts` (never an inline
 * `Capacitor.getPlatform()`); see `docs/agents/steps-and-targets.md` for the
 * per-platform authorization semantics.
 */
import { Health } from '@capgo/capacitor-health';
import { isAndroid, isIOS } from '../utils/platform.ts';
import { HealthConnectStatus } from '../constants/health/healthSources.ts';
import type { HealthDataType } from '@capgo/capacitor-health';
import type { HealthStatus } from '../constants/health/healthSources.ts';

/** True when this platform owns a health store the plugin can talk to. */
export const isHealthPlatform = (): boolean => isAndroid() || isIOS();

/**
 * Resolves whether a usable health store exists.
 *
 * - Not native (web dev build) -> UNAVAILABLE.
 * - Android without the Health Connect app -> NOT_INSTALLED (installable).
 * - iOS without HealthKit (iPad / restricted) -> UNAVAILABLE (nothing to install).
 * - A throwing check -> UNAVAILABLE.
 *
 * `status` is the one to show when unavailable, `null` when available. `logTag`
 * prefixes the warning of a failed check.
 */
export const resolveHealthAvailability = async (
  logTag = '[Health]'
): Promise<
  { available: true; status: null } | { available: false; status: HealthStatus }
> => {
  if (!isHealthPlatform()) {
    return { available: false, status: HealthConnectStatus.UNAVAILABLE };
  }

  try {
    const result = await Health.isAvailable();
    if (!result?.available) {
      return {
        available: false,
        status: isIOS()
          ? HealthConnectStatus.UNAVAILABLE
          : HealthConnectStatus.NOT_INSTALLED,
      };
    }
    return { available: true, status: null };
  } catch (err) {
    console.warn(`${logTag} Availability check failed:`, err);
    return { available: false, status: HealthConnectStatus.UNAVAILABLE };
  }
};

/**
 * Read types the user has (on iOS: has been asked for) access to.
 */
export const checkHealthReadTypes = async (
  types: HealthDataType[]
): Promise<HealthDataType[]> => {
  try {
    const result = await Health.checkAuthorization({ read: types });
    return Array.isArray(result?.readAuthorized) ? result.readAuthorized : [];
  } catch (err) {
    console.warn('[Health] Authorization check failed:', err);
    return [];
  }
};

/**
 * Asks for read access to `types` (read-only on both platforms; Health
 * Connect only shows the types not granted yet). Resolves to the
 * read types now authorized.
 */
export const requestHealthReadTypes = async (
  types: HealthDataType[]
): Promise<HealthDataType[]> => {
  const result = await Health.requestAuthorization({ read: types });
  return Array.isArray(result?.readAuthorized) ? result.readAuthorized : [];
};

/**
 * How far back the store lets the app read. Health Connect shares only about
 * the last 30 days until the user also allows past data; `unsupported` means
 * the installed Health Connect is too old to offer that. HealthKit has no cap.
 */
export type HistoryAccess = 'full' | 'refused' | 'unsupported';

/** Like `requestHealthReadTypes`, plus access to data older than 30 days. */
export const requestHealthHistory = async (
  types: HealthDataType[]
): Promise<{ authorized: HealthDataType[]; history: HistoryAccess }> => {
  const result = await Health.requestAuthorization({
    read: types,
    requestHistoryAccess: true,
  });
  return {
    authorized: Array.isArray(result?.readAuthorized)
      ? result.readAuthorized
      : [],
    history:
      isIOS() || result?.historyAccessAuthorized
        ? 'full'
        : result?.historyAccessAvailable === false
          ? 'unsupported'
          : 'refused',
  };
};
