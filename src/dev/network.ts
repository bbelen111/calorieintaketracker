import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import { entriesOf, keysOf } from '../utils/data/typedObject.ts';
import { matchOption } from './options.ts';

/**
 * Developer Network Lab: a dev-only `fetch` wrapper around app API calls with
 * a request log, offline toggle, latency injection and per-service fault rules.
 * Non-API requests (Vite modules, assets, etc.) pass through untouched.
 */

export type DevApiService = 'foods' | 'openfoodfacts' | 'openrouter' | 'push';
export type DevNetworkRule = 'normal' | 'error' | 'rate_limit' | 'offline';

export interface DevNetworkLogEntry {
  id: number;
  at: number;
  service: DevApiService;
  method: string;
  url: string;
  /** 0 when no response arrived. */
  status: number;
  ok: boolean;
  durationMs: number;
  simulated: boolean;
  rule?: DevNetworkRule;
  error?: string;
}

interface DevNetworkPatch {
  offline?: boolean;
  latencyMs?: number | string;
  rules?: Partial<Record<DevApiService, string>>;
}

export const DEV_NETWORK_SERVICES: readonly {
  id: DevApiService;
  label: string;
}[] = Object.freeze([
  { id: 'foods', label: 'Food catalog' },
  { id: 'openfoodfacts', label: 'OpenFoodFacts' },
  { id: 'openrouter', label: 'OpenRouter AI' },
  { id: 'push', label: 'Push API' },
]);

export const DEV_NETWORK_RULES: readonly {
  id: DevNetworkRule;
  label: string;
}[] = Object.freeze([
  { id: 'normal', label: 'Normal' },
  { id: 'error', label: 'Server error (500)' },
  { id: 'rate_limit', label: 'Rate limit (429)' },
  { id: 'offline', label: 'Network fail' },
]);

const RULE_IDS = DEV_NETWORK_RULES.map((option) => option.id);

const SERVICE_PATH_HINTS: [DevApiService, string[]][] = [
  ['openfoodfacts', ['/api/openfoodfacts']],
  ['openrouter', ['/api/openrouter']],
  ['push', ['/api/push']],
  ['foods', ['/api/foods', '/api/usda']],
];

const MAX_LOG_ENTRIES = 100;

const readEnvBase = (key: string) => {
  try {
    const value = import.meta.env?.[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
};

const SERVICE_BASE_ENV_KEYS: Record<DevApiService, string[]> = {
  foods: ['VITE_FOODS_API_BASE', 'VITE_USDA_API_BASE'],
  openfoodfacts: ['VITE_OPENFOODFACTS_API_BASE'],
  openrouter: ['VITE_OPENROUTER_API_BASE'],
  push: ['VITE_PUSH_API_BASE'],
};

/** Pure-ish service detector for the app's four API surfaces. */
export const detectDevApiService = (url: unknown): DevApiService | null => {
  const text = String(url ?? '');
  if (!text) return null;
  if (
    text.includes('/node_modules/') ||
    text.includes('/@vite/') ||
    text.includes('/@fs/') ||
    text.startsWith('/src/')
  ) {
    return null;
  }

  for (const [service, bases] of entriesOf(SERVICE_BASE_ENV_KEYS)) {
    for (const envKey of bases) {
      const base = readEnvBase(envKey);
      if (base && text.startsWith(base)) return service;
    }
  }

  for (const [service, hints] of SERVICE_PATH_HINTS) {
    if (hints.some((hint) => text.includes(hint))) return service;
  }
  return null;
};

const config: {
  offline: boolean;
  latencyMs: number;
  rules: Record<DevApiService, DevNetworkRule>;
} = {
  offline: false,
  latencyMs: 0,
  rules: {
    foods: 'normal',
    openfoodfacts: 'normal',
    openrouter: 'normal',
    push: 'normal',
  },
};

let installed = false;
let originalFetch: typeof fetch | null = null;
let logCounter = 0;
const log: DevNetworkLogEntry[] = [];
const listeners = new Set<() => void>();

const notify = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
};

const clampLatency = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(Math.max(Math.round(numeric), 0), 30000);
};

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const measureNow = () =>
  typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();

const pushLogEntry = (entry: Omit<DevNetworkLogEntry, 'id' | 'at'>) => {
  logCounter += 1;
  log.unshift({ id: logCounter, at: Date.now(), ...entry });
  if (log.length > MAX_LOG_ENTRIES) {
    log.length = MAX_LOG_ENTRIES;
  }
  notify();
};

const getUrl = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;
  if (typeof URL !== 'undefined' && input instanceof URL)
    return input.toString();
  return 'url' in input ? input.url : String(input);
};

const getMethod = (input: RequestInfo | URL, init: RequestInit | undefined) => {
  if (init?.method) return String(init.method).toUpperCase();
  if (typeof input === 'object' && 'method' in input) {
    return input.method.toUpperCase();
  }
  return 'GET';
};

const makeJsonResponse = (
  status: number,
  payload: unknown,
  headers: Record<string, string> = {}
): Response => {
  const body = JSON.stringify(payload);
  if (typeof globalThis.Response === 'function') {
    return new globalThis.Response(body, {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => payload,
    text: async () => body,
  } as unknown as Response;
};

async function devFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const realFetch = originalFetch ?? globalThis.fetch;
  const url = getUrl(input);
  const service = detectDevApiService(url);
  if (!service) {
    return realFetch.call(globalThis, input, init);
  }

  const method = getMethod(input, init);
  const started = measureNow();
  const elapsed = () =>
    Math.max(0, Math.round((measureNow() - started) * 100) / 100);
  const rule = config.offline ? 'offline' : config.rules[service] || 'normal';
  const simulated = rule !== 'normal';

  try {
    if (config.latencyMs > 0) {
      await sleep(config.latencyMs);
    }

    if (rule === 'offline') {
      pushLogEntry({
        service,
        method,
        url,
        status: 0,
        ok: false,
        durationMs: elapsed(),
        simulated: true,
        rule,
        error: 'Simulated network failure',
      });
      throw new TypeError('Failed to fetch');
    }

    if (rule === 'error' || rule === 'rate_limit') {
      const status = rule === 'error' ? 500 : 429;
      const payload =
        rule === 'error'
          ? { error: `Simulated ${service} server error` }
          : { error: `Simulated ${service} rate limit` };
      const response = makeJsonResponse(
        status,
        payload,
        rule === 'rate_limit' ? { 'Retry-After': '30' } : {}
      );
      pushLogEntry({
        service,
        method,
        url,
        status,
        ok: false,
        durationMs: elapsed(),
        simulated: true,
        rule,
      });
      return response;
    }

    const response = await realFetch.call(globalThis, input, init);
    pushLogEntry({
      service,
      method,
      url,
      status: response?.status ?? 0,
      ok: Boolean(response?.ok),
      durationMs: elapsed(),
      simulated: false,
    });
    return response;
  } catch (error) {
    if (rule !== 'offline') {
      pushLogEntry({
        service,
        method,
        url,
        status: 0,
        ok: false,
        durationMs: elapsed(),
        simulated,
        rule,
        error: getErrorMessage(error, 'Network error'),
      });
    }
    throw error;
  }
}

export const installDevNetwork = () => {
  if (installed) return false;
  if (typeof globalThis.fetch !== 'function') return false;
  originalFetch = globalThis.fetch;
  globalThis.fetch = devFetch;
  installed = true;
  notify();
  return true;
};

export const uninstallDevNetwork = () => {
  if (!installed) return;
  if (originalFetch) {
    globalThis.fetch = originalFetch;
  }
  originalFetch = null;
  installed = false;
  notify();
};

export const getDevNetworkState = () => ({
  installed,
  offline: config.offline,
  latencyMs: config.latencyMs,
  rules: { ...config.rules },
  log: log.slice(0, 50),
});

export const subscribeDevNetwork = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const setDevNetworkConfig = (patch: DevNetworkPatch = {}) => {
  if (typeof patch.offline === 'boolean') {
    config.offline = patch.offline;
  }
  if (patch.latencyMs !== undefined) {
    config.latencyMs = clampLatency(patch.latencyMs);
  }
  const { rules } = patch;
  if (rules && typeof rules === 'object') {
    DEV_NETWORK_SERVICES.forEach(({ id }) => {
      const rule = matchOption(RULE_IDS, rules[id]);
      if (rule) {
        config.rules[id] = rule;
      }
    });
  }
  notify();
};

export const setDevNetworkRule = (service: string, rule: string) => {
  const knownService = matchOption(keysOf(config.rules), service);
  const knownRule = matchOption(RULE_IDS, rule);
  if (!knownService || !knownRule) return;
  config.rules[knownService] = knownRule;
  notify();
};

export const resetDevNetworkConfig = () => {
  config.offline = false;
  config.latencyMs = 0;
  keysOf(config.rules).forEach((service) => {
    config.rules[service] = 'normal';
  });
  notify();
};

export const clearDevNetworkLog = () => {
  log.length = 0;
  notify();
};

// Exposed for tests: re-run the env-based detector when env is stubbed.
export const __resetDevNetworkForTests = () => {
  uninstallDevNetwork();
  resetDevNetworkConfig();
  clearDevNetworkLog();
  logCounter = 0;
};
