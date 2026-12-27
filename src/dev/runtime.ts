/**
 * Dev runtime booted once by App.tsx when DEV_TOOLS_ENABLED is true. Installs
 * the network lab's fetch wrapper, counts store updates, and captures runtime
 * errors into the diagnostics ring buffer. Returns a cleanup function.
 */
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { installDevNetwork, uninstallDevNetwork } from './network.ts';
import {
  logDevEvent,
  recordDevError,
  recordDevStoreUpdate,
} from './diagnostics.ts';

let activeCleanup: (() => void) | null = null;

const describeArg = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

export const startDevRuntime = () => {
  if (activeCleanup) return activeCleanup;

  const cleanups: (() => void)[] = [];
  installDevNetwork();
  cleanups.push(uninstallDevNetwork);

  const unsubscribeStore = useEnergyMapStore.subscribe(
    (state) => state.userData,
    () => {
      recordDevStoreUpdate();
    }
  );
  cleanups.push(unsubscribeStore);

  if (typeof window !== 'undefined') {
    const handleError = (event: ErrorEvent) => {
      recordDevError('error', event?.message || 'Unhandled window error', {
        filename: event?.filename ?? null,
        lineno: event?.lineno ?? null,
        colno: event?.colno ?? null,
      });
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event?.reason;
      recordDevError(
        'rejection',
        reason instanceof Error ? reason.message : describeArg(reason),
        { stack: reason instanceof Error ? reason.stack?.slice(0, 600) : null }
      );
    };
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    cleanups.push(() => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    });
  }

  const originalConsoleError = console.error;
  console.error = (...args) => {
    try {
      logDevEvent(
        'console.error',
        args.map(describeArg).join(' ').slice(0, 800)
      );
    } catch {
      // never break the original console call
    }
    return originalConsoleError.apply(console, args);
  };
  cleanups.push(() => {
    console.error = originalConsoleError;
  });

  logDevEvent('runtime', 'Dev runtime started');

  activeCleanup = () => {
    if (!activeCleanup) return;
    activeCleanup = null;
    cleanups.reverse().forEach((cleanup) => {
      try {
        cleanup();
      } catch {
        // ignore teardown failures
      }
    });
  };
  return activeCleanup;
};
