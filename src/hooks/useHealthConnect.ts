import { useState, useEffect, useCallback, useRef } from 'react';
import { App } from '@capacitor/app';
import { Health } from '@capgo/capacitor-health';
import { isAndroid } from '../utils/platform.ts';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../constants/health/healthSources.ts';
import {
  aggregateQuantityBySourceDetailed,
  buildHealthConnectFallbackReadWindow,
  buildHealthConnectStepReadWindow,
  resolveQuantityForPreferredSource,
} from '../utils/healthConnectWindow.ts';
import {
  normalizeFlightsClimbed,
  normalizeSyncedDistanceMeters,
} from '../constants/activity/stepBurn.ts';
import {
  isHealthPlatform,
  resolveHealthAvailability,
} from '../services/healthBridge.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type { PluginListenerHandle } from '@capacitor/core';
import type {
  AuthorizationOptions,
  AuthorizationStatus,
  HealthDataType,
  ReadSamplesResult,
} from '@capgo/capacitor-health';
import type { HealthStatus } from '../constants/health/healthSources.ts';
import type { ReadWindow } from '../utils/healthConnectWindow.ts';

/** The step reads that may be refused without losing the steps. */
interface OptionalAccess {
  distance: boolean;
  flightsClimbed: boolean;
}

interface StepReading {
  steps: number;
  distanceMeters: number | null;
  flightsClimbed: number | null;
}

const STEP_READ_TYPES: HealthDataType[] = [
  'steps',
  'distance',
  'flightsClimbed',
];

/**
 * The plugin's read/write scope request for the current platform.
 *
 * Android asks for read (steps + optional distance & flights climbed) + write
 * steps: Health Connect reports real denials per permission, and the connect
 * flow has always requested write steps for the debug helper. Missing distance
 * or flights never disconnects step sync.
 *
 * iOS is READ-ONLY. `NSHealthUpdateUsageDescription` is deliberately absent from
 * `Info.plist` (least privilege) and nothing in the app writes health data on
 * iOS, so asking for write access would prompt for a capability the app cannot
 * use. Omitting the key is safe — the plugin's Swift side defaults a missing
 * array to `[]` for both `requestAuthorization` and `checkAuthorization`.
 */
const buildPermissionRequest = (): AuthorizationOptions =>
  isAndroid()
    ? { read: [...STEP_READ_TYPES], write: ['steps'] }
    : { read: [...STEP_READ_TYPES] };

const parseAuthorizationFlags = (
  result: AuthorizationStatus | null | undefined
) => {
  const readAuthorized = Array.isArray(result?.readAuthorized)
    ? result.readAuthorized
    : [];
  return {
    steps: readAuthorized.includes('steps'),
    distance: readAuthorized.includes('distance'),
    flightsClimbed: readAuthorized.includes('flightsClimbed'),
  };
};

/**
 * Hook for reading step, walking distance, and flights-climbed data from the
 * platform health store.
 *
 * Android → Health Connect (`@capgo/capacitor-health`).
 * iOS     → HealthKit, through the same plugin. Read-only on iOS.
 */
export const useHealthConnect = () => {
  const [status, setStatus] = useState<HealthStatus>(
    HealthConnectStatus.UNAVAILABLE
  );
  const [steps, setSteps] = useState<number | null>(null);
  const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
  const [flightsClimbed, setFlightsClimbed] = useState<number | null>(null);
  const [authorizedMetrics, setAuthorizedMetrics] = useState({
    distance: false,
    flightsClimbed: false,
  });
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [isLoading, setIsLoading] = useState(isHealthPlatform);
  // True until the first check has answered: `status` is only the starting
  // value until then, and must not be read as "not synced".
  const [isChecking, setIsChecking] = useState(isHealthPlatform);
  const [error, setError] = useState<string | null>(null);

  const isInitializedRef = useRef(false);
  const isDetectingRef = useRef(false);
  const isTurnedOffRef = useRef(false);
  const attemptRef = useRef(0);
  const authorizedMetricsRef = useRef({
    distance: false,
    flightsClimbed: false,
  });

  /**
   * Check if steps access has already been granted.
   *
   * iOS SEMANTIC — this is the one place the two platforms genuinely differ, and
   * it is worth understanding before changing anything here: HealthKit never
   * reveals whether READ access was granted (deliberate Apple privacy design —
   * a denial must not itself be readable data). The plugin works around it with
   * `getRequestStatusForAuthorization`, which reports `.unnecessary` once the app
   * has already presented the request; the plugin maps that to `readAuthorized`.
   *
   * So on iOS this answers "has the user already been asked?", which is exactly
   * what `initialize()` needs — don't re-prompt on every launch, just read.
   *
   * Be honest about the consequence: a user who DENIED access in the sheet still
   * reads back as authorized on iOS, and the subsequent read returns zero samples
   * rather than an error (Android can distinguish the two). That is a HealthKit
   * limitation, not something to paper over here.
   */
  const checkAuthorization = useCallback(async () => {
    try {
      const result = await Health.checkAuthorization(buildPermissionRequest());
      return parseAuthorizationFlags(result);
    } catch (err) {
      console.warn('[HealthConnect] Authorization check failed:', err);
      return { steps: false, distance: false, flightsClimbed: false };
    }
  }, []);

  /**
   * Fetch steps (plus optional walking distance and flights climbed) from the
   * platform health store for today.
   *
   * The primary read uses the today-scoped window (local midnight -> now)
   * instead of the plugin's native default (rolling 24 hours), so steps from
   * previous days are never included in today's live count.
   *
   * Distance and flights are strictly optional enrichments: if denied or
   * unavailable they resolve to `null` and step sync still succeeds.
   */
  const fetchStepMetrics = useCallback(
    async (
      authFlags: OptionalAccess | null = null
    ): Promise<StepReading | null> => {
      const stepReadWindow = buildHealthConnectStepReadWindow();
      const fallbackReadWindow = buildHealthConnectFallbackReadWindow();

      if (!stepReadWindow) {
        throw new Error('Failed to build Health Connect step read window');
      }

      const readMetric = async (
        dataType: HealthDataType,
        window: ReadWindow | null = null
      ) =>
        Health.readSamples({
          dataType,
          ...(window
            ? {
                startDate: window.startDate,
                endDate: window.endDate,
              }
            : {}),
          limit: 1000,
          ascending: false,
        });

      const readOptionalMetrics = async (
        usedWindow: ReadWindow | null,
        preferredSourceKey: string | null
      ) => {
        const flags = authFlags ?? authorizedMetricsRef.current;
        let resolvedDistanceMeters: number | null = null;
        let resolvedFlightsClimbed: number | null = null;

        const tasks: Promise<void>[] = [];
        if (flags?.distance) {
          tasks.push(
            readMetric('distance', usedWindow)
              .then((res) => {
                const raw = resolveQuantityForPreferredSource(
                  res,
                  preferredSourceKey
                );
                resolvedDistanceMeters = normalizeSyncedDistanceMeters(raw);
              })
              .catch((err) => {
                console.info(
                  '[HealthConnect] Optional distance read skipped:',
                  getErrorMessage(err) || err
                );
              })
          );
        }

        if (flags?.flightsClimbed) {
          tasks.push(
            readMetric('flightsClimbed', usedWindow)
              .then((res) => {
                const raw = resolveQuantityForPreferredSource(
                  res,
                  preferredSourceKey
                );
                resolvedFlightsClimbed = normalizeFlightsClimbed(raw);
              })
              .catch((err) => {
                console.info(
                  '[HealthConnect] Optional flights read skipped:',
                  getErrorMessage(err) || err
                );
              })
          );
        }

        if (tasks.length > 0) {
          await Promise.all(tasks);
        }

        return {
          distanceMeters: resolvedDistanceMeters,
          flightsClimbed: resolvedFlightsClimbed,
        };
      };

      const buildMetricsPayload = async (
        stepResult: ReadSamplesResult,
        usedWindow: ReadWindow | null
      ): Promise<StepReading> => {
        const detailed = aggregateQuantityBySourceDetailed(stepResult);
        const optional = await readOptionalMetrics(
          usedWindow,
          detailed.sourceKey
        );
        return {
          steps: Math.round(detailed.total),
          distanceMeters: optional.distanceMeters,
          flightsClimbed: optional.flightsClimbed,
        };
      };

      // Primary path: today-scoped window (local midnight -> now) so steps from
      // previous days are never included in today's live count.
      let primaryError: unknown = null;
      try {
        const result = await readMetric('steps', stepReadWindow);
        // Group by source to prevent double counting from multiple apps (e.g. Samsung Health + Google Fit)
        return await buildMetricsPayload(result, stepReadWindow);
      } catch (err) {
        primaryError = err;
        console.warn('[HealthConnect] Today-scoped step read failed:', {
          error: err,
          startDate: stepReadWindow.startDate,
          endDate: stepReadWindow.endDate,
        });
      }

      // Degraded path: native default range (rolling 24h). Only used when the
      // explicit today window fails; logged so overcount risk stays visible.
      try {
        const result = await readMetric('steps', null);
        return await buildMetricsPayload(result, null);
      } catch (nativeErr) {
        console.warn('[HealthConnect] Native default step read failed:', {
          error: nativeErr,
        });
      }

      // Exact-midnight window-build edge case: retry with a rolling 24h fallback.
      const primaryMessage = getErrorMessage(primaryError);
      const shouldRetryWithFallback =
        primaryMessage.includes('startTime must be before endTime') ||
        primaryMessage.includes(
          'endDate must be greater than or equal to startDate'
        );

      if (shouldRetryWithFallback && fallbackReadWindow) {
        try {
          const fallbackResult = await readMetric('steps', fallbackReadWindow);
          return await buildMetricsPayload(fallbackResult, fallbackReadWindow);
        } catch {
          console.info('[HealthConnect] Fallback step read unavailable:', {
            startDate: fallbackReadWindow?.startDate ?? null,
            endDate: fallbackReadWindow?.endDate ?? null,
          });
        }
      }

      console.info(
        '[HealthConnect] Step read unavailable; using manual or cached steps.',
        {
          startDate: stepReadWindow?.startDate ?? null,
          endDate: null,
        }
      );
      return null;
    },
    []
  );

  /**
   * Find out whether step sync is on, and read today's steps if it is. Runs at
   * launch and again whenever the app returns without a connection, so a check
   * that failed once, or access allowed in the system settings, is picked up.
   * It never prompts.
   */
  const detectConnection = useCallback(async () => {
    if (isDetectingRef.current) {
      return;
    }

    isDetectingRef.current = true;
    const attempt = ++attemptRef.current;
    // A connect or disconnect made meanwhile has the last word.
    const isStale = () => attempt !== attemptRef.current;

    try {
      // Android: a missing provider app is NOT_INSTALLED (installable).
      // iOS: no HealthKit on this device (iPad, or restricted by a
      // device-management profile) is UNAVAILABLE: nothing to install. Shared
      // with the heart-rate sync.
      const { available, status: unavailableStatus } =
        await resolveHealthAvailability('[HealthConnect]');
      if (isStale()) {
        return;
      }
      if (!available) {
        setStatus(unavailableStatus);
        return;
      }

      const authFlags = await checkAuthorization();
      if (isStale()) {
        return;
      }
      const nextOptional = {
        distance: authFlags.distance,
        flightsClimbed: authFlags.flightsClimbed,
      };
      authorizedMetricsRef.current = nextOptional;
      setAuthorizedMetrics(nextOptional);

      if (!authFlags.steps) {
        // Keep a failed connect, so its message stays readable.
        setStatus((current) =>
          current === HealthConnectStatus.ERROR
            ? current
            : HealthConnectStatus.DISCONNECTED
        );
        return;
      }

      setStatus(HealthConnectStatus.CONNECTED);
      setIsChecking(false);
      setIsLoading(true);
      setError(null);
      const metrics = await fetchStepMetrics(authFlags);
      if (metrics !== null && !isStale()) {
        setSteps(metrics.steps);
        setDistanceMeters(metrics.distanceMeters);
        setFlightsClimbed(metrics.flightsClimbed);
        setLastSynced(new Date());
      }
    } catch (err) {
      console.error('[HealthConnect] Initialization failed:', err);
      if (!isStale()) {
        setError(getErrorMessage(err, 'Failed to initialize Health Connect'));
        setStatus(HealthConnectStatus.ERROR);
      }
    } finally {
      isDetectingRef.current = false;
      setIsChecking(false);
      if (!isStale()) {
        setIsLoading(false);
      }
    }
  }, [checkAuthorization, fetchStepMetrics]);

  /**
   * Request authorization and connect to the platform health store
   */
  const connect = useCallback(async () => {
    attemptRef.current += 1;
    isTurnedOffRef.current = false;
    setIsLoading(true);
    setStatus(HealthConnectStatus.CONNECTING);
    setError(null);

    try {
      const result = await Health.requestAuthorization(
        buildPermissionRequest()
      );

      const authFlags = parseAuthorizationFlags(result);
      const nextOptional = {
        distance: authFlags.distance,
        flightsClimbed: authFlags.flightsClimbed,
      };
      authorizedMetricsRef.current = nextOptional;
      setAuthorizedMetrics(nextOptional);

      if (authFlags.steps) {
        setStatus(HealthConnectStatus.CONNECTED);
        // Fetch steps + optional metrics after authorization
        const metrics = await fetchStepMetrics(authFlags);
        if (metrics !== null) {
          setSteps(metrics.steps);
          setDistanceMeters(metrics.distanceMeters);
          setFlightsClimbed(metrics.flightsClimbed);
          setLastSynced(new Date());
        }
      } else {
        setStatus(HealthConnectStatus.DISCONNECTED);
        setError(
          `Permission denied. Please allow access to step data in ${getHealthSourceName()}.`
        );
      }
    } catch (err) {
      console.error('[HealthConnect] Connect failed:', err);
      setError(
        getErrorMessage(err, `Failed to connect to ${getHealthSourceName()}`)
      );
      setStatus(HealthConnectStatus.ERROR);
    } finally {
      setIsLoading(false);
    }
  }, [fetchStepMetrics]);

  /**
   * Refresh step data from Health Connect
   */
  const refresh = useCallback(async () => {
    if (status !== HealthConnectStatus.CONNECTED) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const metrics = await fetchStepMetrics();
      if (metrics !== null) {
        setSteps(metrics.steps);
        setDistanceMeters(metrics.distanceMeters);
        setFlightsClimbed(metrics.flightsClimbed);
        setLastSynced(new Date());
      }
    } catch (err) {
      console.error('[HealthConnect] Refresh failed:', err);
      setError(getErrorMessage(err, 'Failed to refresh step data'));
    } finally {
      setIsLoading(false);
    }
  }, [status, fetchStepMetrics]);

  /**
   * Disconnect (clear local state, user must revoke in Health Connect app)
   */
  const disconnect = useCallback(() => {
    attemptRef.current += 1;
    isTurnedOffRef.current = true;
    setIsLoading(false);
    setSteps(null);
    setDistanceMeters(null);
    setFlightsClimbed(null);
    authorizedMetricsRef.current = { distance: false, flightsClimbed: false };
    setAuthorizedMetrics({ distance: false, flightsClimbed: false });
    setLastSynced(null);
    setStatus(HealthConnectStatus.DISCONNECTED);
    setError(null);
  }, []);

  /**
   * Open the health-permission settings surface (Android only).
   *
   * `openHealthConnectSettings()` is documented as a no-op on iOS, and Capacitor
   * exposes no API for launching another app (`@capacitor/app` v8 has no
   * `openUrl`), so there is nothing meaningful to call on iOS. Return early and
   * log it rather than silently pretending: iOS users manage access inside the
   * Health app (Profile → Privacy → Apps), which the step card's copy points at.
   */
  const openSettings = useCallback(async () => {
    if (!isAndroid()) {
      console.info(
        '[HealthConnect] Permission settings can only be opened on Android; on iOS this is managed in the Health app.'
      );
      return;
    }

    try {
      await Health.openHealthConnectSettings();
    } catch (err) {
      console.warn('[HealthConnect] Failed to open settings:', err);
    }
  }, []);

  /**
   * Write test step data to the health store (debug helper, Android only).
   *
   * iOS is read-only by design: `saveSample` would need the HealthKit share
   * entitlement plus `NSHealthUpdateUsageDescription`, neither of which is
   * declared, so on iOS it would fail at the HealthKit layer with a confusing
   * error. Refuse explicitly instead.
   */
  const writeTestData = useCallback(async () => {
    if (!isAndroid()) {
      console.info('[HealthConnect] Writing test data is Android-only.');
      return false;
    }

    try {
      // Write 1000 test steps
      const now = new Date();
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

      await Health.saveSample({
        dataType: 'steps',
        value: 1000,
        startDate: fiveMinutesAgo.toISOString(),
        endDate: now.toISOString(),
      });

      // Read back and refresh
      const result = await Health.readSamples({
        dataType: 'steps',
        startDate: fiveMinutesAgo.toISOString(),
        endDate: now.toISOString(),
        limit: 10,
      });

      if (result?.samples?.length > 0) {
        await refresh();
        return true;
      }
      return false;
    } catch (err) {
      console.error('[HealthConnect] Failed to write test data:', err);
      setError(
        'Failed to write test data: ' + getErrorMessage(err, 'Unknown error')
      );
      return false;
    }
  }, [refresh]);

  // Initialize on mount
  useEffect(() => {
    if (isInitializedRef.current) {
      return;
    }
    isInitializedRef.current = true;
    detectConnection();
  }, [detectConnection]);

  // Refresh, or look for a connection again, when the app comes to the
  // foreground. Both platforms emit `appStateChange` from `@capacitor/app`, so
  // gate on health-store support rather than on "native" (which would also
  // cover a platform with no store).
  useEffect(() => {
    if (!isHealthPlatform()) {
      return;
    }

    let appStateListener: PluginListenerHandle | null = null;

    const setupListener = async () => {
      appStateListener = await App.addListener(
        'appStateChange',
        ({ isActive }) => {
          if (!isActive) {
            return;
          }
          if (status === HealthConnectStatus.CONNECTED) {
            refresh();
          } else if (
            status !== HealthConnectStatus.CONNECTING &&
            !isTurnedOffRef.current
          ) {
            detectConnection();
          }
        }
      );
    };

    setupListener();

    return () => {
      if (appStateListener) {
        appStateListener.remove();
      }
    };
  }, [status, refresh, detectConnection]);

  return {
    status,
    steps,
    distanceMeters,
    flightsClimbed,
    hasDistanceAccess: authorizedMetrics.distance,
    hasFlightsAccess: authorizedMetrics.flightsClimbed,
    lastSynced,
    isLoading,
    isChecking,
    error,
    connect,
    refresh,
    disconnect,
    openSettings,
    writeTestData,
  };
};
