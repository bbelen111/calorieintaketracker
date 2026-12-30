/**
 * Capacitor plugin doubles for the Vitest (jsdom) UI tier.
 *
 * Every mock mirrors only the API surface the app actually calls (verified via
 * grep against `src/**`), so a plugin call that is not covered here will fail
 * loudly instead of silently returning `undefined`.
 *
 * Registration happens in `src/tests/setup.ts`; specs import the exported mock
 * objects to assert calls or override behaviour per test.
 */
import { vi } from 'vitest';
import type { ScanResult } from '@capacitor-community/bluetooth-le';
import type { KeepAwakePlugin } from '@capacitor-community/keep-awake';
import type { WriteFileOptions } from '@capacitor/filesystem';
import type { LocalNotificationsPlugin } from '@capacitor/local-notifications';
import type { PushNotificationsPlugin } from '@capacitor/push-notifications';
import type { SharePlugin } from '@capacitor/share';
import type { HealthPlugin } from '@capgo/capacitor-health';
import type { Loose } from '../types.ts';

/** A plugin method as a double: the real arguments, a loose result. */
type PluginMethod<Method> = Method extends (
  ...args: infer Args
) => Promise<infer Result>
  ? (...args: Args) => Promise<Loose<Result>>
  : never;

/** An event callback a spec pulls off `addListener.mock.calls` and fires. */
export type PluginCallback = (payload?: unknown) => void;

type AddListener = (
  event: string,
  callback: PluginCallback
) => Promise<{ remove: () => Promise<void> }>;

type NotifyCallback = (value: DataView) => void;

/**
 * In-memory `@capacitor/preferences` implementation.
 * Uses the public API surface only, so specs can seed state with
 * `await PreferencesMock.set({ key, value })`.
 */
export const createMemoryPreferences = () => {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async ({ key }: { key: string }) => ({
      value: store.has(key) ? store.get(key)! : null,
    })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      store.set(key, value);
    }),
    remove: vi.fn(async ({ key }: { key: string }) => {
      store.delete(key);
    }),
    clear: vi.fn(async () => {
      store.clear();
    }),
    keys: vi.fn(async () => ({ keys: Array.from(store.keys()) })),
    configure: vi.fn(async () => {}),
  };
};

export const CapacitorMock = {
  isNativePlatform: vi.fn(() => false),
  getPlatform: vi.fn((): string => 'web'),
  isPluginAvailable: vi.fn<(name?: string) => boolean>(() => true),
  convertFileSrc: vi.fn((path: string) => path),
};

export const PreferencesMock = createMemoryPreferences();

export const WorkoutDetailsMock = {
  readWorkout: vi.fn<
    (options: {
      workoutId: string;
      askForRoute?: boolean;
    }) => Promise<Record<string, unknown>>
  >(async () => ({})),
};

export const HealthNutritionMock = {
  readNutrition: vi.fn<
    (options: { startMs: number; endMs: number }) => Promise<{
      records?: unknown;
    }>
  >(async () => ({ records: [] })),
};

export const AppMock = {
  addListener: vi.fn<AddListener>(async () => ({
    remove: vi.fn(async () => {}),
  })),
  exitApp: vi.fn(async () => {}),
  getState: vi.fn(async () => ({ isActive: true })),
};

export const StatusBarMock = {
  setStyle: vi.fn(async () => {}),
  setBackgroundColor: vi.fn(async () => {}),
  setOverlaysWebView: vi.fn(async () => {}),
  show: vi.fn(async () => {}),
  hide: vi.fn(async () => {}),
};

export const KeyboardMock = {
  setStyle: vi.fn(async () => {}),
  // Called from `main.tsx` inside `if (isIOS())`; the resize mode itself lives in
  // capacitor.config.json and these only keep a long-lived session honest.
  setResizeMode: vi.fn(async () => {}),
  setScroll: vi.fn(async () => {}),
  show: vi.fn(async () => {}),
  hide: vi.fn(async () => {}),
  // Mirrors AppMock: the keyboard hook only registers `keyboardDidShow` /
  // `keyboardDidHide` and stores the handle to remove it again, so specs read the
  // registered callback straight off `addListener.mock.calls`.
  addListener: vi.fn<AddListener>(async () => ({
    remove: vi.fn(async () => {}),
  })),
};

// Only the methods the installed plugin really has: a made-up one here hid that
// the app was calling two that do not exist.
export const NavigationBarMock = {
  hide: vi.fn(async () => {}),
  show: vi.fn(async () => {}),
  setNavigationBarColor: vi.fn(async () => {}),
  getNavigationBarColor: vi.fn(async () => ({
    color: '#000000',
    darkButtons: true,
  })),
  getPluginVersion: vi.fn(async () => ({ version: '8' })),
};

export const SplashScreenMock = {
  hide: vi.fn(async () => {}),
  show: vi.fn(async () => {}),
};

export const BarcodeScannerMock = {
  CapacitorBarcodeScanner: {
    scanBarcode: vi.fn<
      (options?: object) => Promise<{ ScanResult?: string; format?: number }>
    >(async () => ({ ScanResult: '' })),
  },
  CapacitorBarcodeScannerAndroidScanningLibrary: {
    ZXing: 'zxing',
    MLKIT: 'mlkit',
  },
  CapacitorBarcodeScannerCameraDirection: { BACK: 1, FRONT: 0 },
  CapacitorBarcodeScannerScanOrientation: { PORTRAIT: 1, ADAPTIVE: 0 },
  CapacitorBarcodeScannerTypeHint: { ALL: 0, QR_CODE: 1, EAN_13: 2 },
};

export const HealthMock = {
  isAvailable: vi.fn<PluginMethod<HealthPlugin['isAvailable']>>(async () => ({
    available: true,
  })),
  checkAuthorization: vi.fn<PluginMethod<HealthPlugin['checkAuthorization']>>(
    async () => ({
      readAuthorized: [],
      writeAuthorized: [],
    })
  ),
  requestAuthorization: vi.fn<
    PluginMethod<HealthPlugin['requestAuthorization']>
  >(async () => ({
    readAuthorized: ['steps'],
    writeAuthorized: [],
  })),
  readSamples: vi.fn<PluginMethod<HealthPlugin['readSamples']>>(async () => ({
    samples: [],
  })),
  saveSample: vi.fn<PluginMethod<HealthPlugin['saveSample']>>(async () => {}),
  openHealthConnectSettings: vi.fn(async () => {}),
  // Heart-rate sync (daily / hourly aggregates) and the workout import.
  queryAggregated: vi.fn<PluginMethod<HealthPlugin['queryAggregated']>>(
    async () => ({ samples: [] })
  ),
  queryWorkouts: vi.fn<PluginMethod<HealthPlugin['queryWorkouts']>>(
    async () => ({ workouts: [] })
  ),
};

/**
 * `@capacitor-community/bluetooth-le` double — only the BleClient calls
 * services/heartRateSensor.ts makes. `startNotifications` keeps the callback
 * on `BluetoothLeMock.__notify` so a spec can push heart-rate frames.
 */
export const BluetoothLeMock = {
  BleClient: {
    initialize: vi.fn(async () => {}),
    requestLEScan: vi.fn<
      (
        options: object,
        callback: (result: Loose<ScanResult>) => void
      ) => Promise<void>
    >(async () => {}),
    requestDevice: vi.fn(async () => ({
      deviceId: 'web-device',
      name: 'Strap',
    })),
    stopLEScan: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    read: vi.fn(async () => new DataView(Uint8Array.from([80]).buffer)),
    startNotifications: vi.fn(
      async (
        _deviceId: string,
        _service: string,
        _char: string,
        callback: NotifyCallback
      ) => {
        BluetoothLeMock.__notify = callback;
      }
    ),
  },
  __notify: null as NotifyCallback | null,
};

/** `@capacitor-community/keep-awake` double. */
export const KeepAwakeMock = {
  keepAwake: vi.fn<PluginMethod<KeepAwakePlugin['keepAwake']>>(async () => {}),
  allowSleep: vi.fn(async () => {}),
};

/**
 * `@capacitor/filesystem` double. Only `writeFile` is exposed because that is
 * the single Filesystem call the native export path makes — a future call to an
 * uncovered method should fail loudly instead of silently returning `undefined`.
 */
export const FilesystemMock = {
  writeFile: vi.fn(async ({ path }: WriteFileOptions) => ({
    uri: `file:///mock-cache/${path}`,
  })),
};

/** Enum members the app actually reads (data, not API surface). */
export const DirectoryMock = { Cache: 'CACHE', Documents: 'DOCUMENTS' };
export const EncodingMock = { UTF8: 'utf8' };

/**
 * `@capacitor/share` double. The iOS implementation rejects with
 * `"Share canceled"` when the sheet is dismissed, so specs can reproduce that.
 */
export const ShareMock = {
  share: vi.fn<PluginMethod<SharePlugin['share']>>(async () => ({
    activityType: 'com.mock.share',
  })),
};

/** Enum-shaped exports consumed from the plugin modules. */
export const StyleMock = { Dark: 'DARK', Light: 'LIGHT', Default: 'DEFAULT' };
export const KeyboardStyleMock = {
  Dark: 'DARK',
  Light: 'LIGHT',
  Default: 'DEFAULT',
};

/** `@capacitor/local-notifications` double (Layer 1). */
export const LocalNotificationsMock = {
  checkPermissions: vi.fn(async () => ({
    display: 'granted' as string,
  })),
  requestPermissions: vi.fn(async () => ({
    display: 'granted' as string,
  })),
  checkExactNotificationSetting: vi.fn(async () => ({
    exact_alarm: 'granted' as string,
  })),
  changeExactNotificationSetting: vi.fn(async () => ({
    exact_alarm: 'granted' as string,
  })),
  createChannel: vi.fn(async () => {}),
  getPending: vi.fn<PluginMethod<LocalNotificationsPlugin['getPending']>>(
    async () => ({ notifications: [] })
  ),
  getDeliveredNotifications: vi.fn<
    PluginMethod<LocalNotificationsPlugin['getDeliveredNotifications']>
  >(async () => ({ notifications: [] })),
  schedule: vi.fn<PluginMethod<LocalNotificationsPlugin['schedule']>>(
    async () => ({ notifications: [] })
  ),
  cancel: vi.fn<PluginMethod<LocalNotificationsPlugin['cancel']>>(
    async () => {}
  ),
  removeDeliveredNotifications: vi.fn(async () => {}),
  addListener: vi.fn<AddListener>(async () => ({
    remove: vi.fn(async () => {}),
  })),
};

/** Local native `NotificationReliability` plugin double (Android & iOS). */
export const NotificationReliabilityMock = {
  isIgnoringBatteryOptimizations: vi.fn(async () => ({ ignoring: true })),
  openBatteryOptimizationSettings: vi.fn(
    async (): Promise<{ opened?: boolean }> => ({ opened: true })
  ),
  checkHealthBackgroundPermission: vi.fn(async () => ({
    status: 'granted' as string,
  })),
  requestHealthBackgroundPermission: vi.fn(async () => ({
    status: 'granted' as string,
  })),
  syncBackgroundWorkoutContext: vi.fn(async () => ({
    scheduled: true,
    backgroundPermission: 'granted' as string,
  })),
};

/** `@capacitor/push-notifications` double (Layer 2). */
export const PushNotificationsMock = {
  checkPermissions: vi.fn(async () => ({
    receive: 'granted' as string,
  })),
  requestPermissions: vi.fn(async () => ({
    receive: 'granted' as string,
  })),
  register: vi.fn(async () => {}),
  unregister: vi.fn(async () => {}),
  getDeliveredNotifications: vi.fn<
    PluginMethod<PushNotificationsPlugin['getDeliveredNotifications']>
  >(async () => ({ notifications: [] })),
  addListener: vi.fn<AddListener>(async () => ({
    remove: vi.fn(async () => {}),
  })),
};
