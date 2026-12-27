import { useState } from 'react';
import { Activity, Copy, Trash2 } from 'lucide-react';
import {
  getDevDiagnosticsState,
  logDevEvent,
  resetDevDiagnostics,
  subscribeDevDiagnostics,
} from '../diagnostics.ts';
import { getPlatform, isNative } from '../../utils/platform.ts';
import { APP_VERSION_LABEL } from '../../services/pushRegistration.ts';
import {
  DevButton,
  DevCard,
  DevFeedback,
  DevStat,
  copyTextToClipboard,
  formatDevTimestamp,
  useDevVersion,
} from '../ui.tsx';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

const readEnv = (key: string, fallback = '') => {
  try {
    const value = import.meta.env?.[key];
    return typeof value === 'string' && value.trim() ? value : fallback;
  } catch {
    return fallback;
  }
};

const getNavigationTiming = () => {
  try {
    if (
      typeof performance === 'undefined' ||
      typeof performance.getEntriesByType !== 'function'
    ) {
      return null;
    }
    const entries = performance.getEntriesByType('navigation');
    const entry = Array.isArray(entries)
      ? (entries[0] as PerformanceNavigationTiming)
      : null;
    if (!entry) return null;
    return {
      domContentLoadedMs: Math.round(entry.domContentLoadedEventEnd ?? 0),
      loadMs: Math.round(entry.loadEventEnd ?? 0),
      responseMs: Math.round(entry.responseEnd ?? 0),
    };
  } catch {
    return null;
  }
};

const KIND_STYLES: Record<string, string> = {
  error: 'bg-accent-red/15 text-accent-red',
  rejection: 'bg-accent-red/15 text-accent-red',
  'console.error': 'bg-accent-amber/15 text-accent-amber',
  runtime: 'bg-accent-blue/15 text-accent-blue',
  save: 'bg-accent-amber/15 text-accent-amber',
  manual: 'bg-surface-highlight text-foreground',
};

export const DiagnosticsPanel = () => {
  useDevVersion(subscribeDevDiagnostics);
  const diag = getDevDiagnosticsState();
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const env = {
    platform: getPlatform(),
    native: isNative(),
    appVersion: APP_VERSION_LABEL,
    mode: readEnv('MODE', 'unknown'),
    dev: String(Boolean(import.meta.env?.DEV)),
    devToolsFlag: readEnv('VITE_DEV_TOOLS', 'false'),
    ragEnabled: readEnv('VITE_AI_CHAT_RAG_ENABLED', 'true') !== 'false',
    foodsBase: readEnv('VITE_FOODS_API_BASE', 'default /api/foods'),
    openFoodFactsBase: readEnv(
      'VITE_OPENFOODFACTS_API_BASE',
      'default /api/openfoodfacts'
    ),
    openRouterBase: readEnv(
      'VITE_OPENROUTER_API_BASE',
      'default /api/openrouter'
    ),
    pushBase: readEnv('VITE_PUSH_API_BASE', 'default /api/push'),
  };
  const navTiming = getNavigationTiming();
  const report = {
    generatedAt: new Date().toISOString(),
    env,
    navTiming,
    counts: diag.counts,
    events: diag.events,
  };

  const handleCopy = async () => {
    try {
      const ok = await copyTextToClipboard(JSON.stringify(report, null, 2));
      setFeedback({
        tone: ok ? 'ok' : 'error',
        text: ok ? 'Diagnostics report copied.' : 'Could not copy report.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: `Could not build report JSON: ${getErrorMessage(error, String(error))}`,
      });
    }
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="Environment"
        description="Build/runtime details useful in bug reports."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <DevStat
            label="Platform"
            value={`${env.platform}${env.native ? ' (native)' : ' (web)'}`}
          />
          <DevStat label="App version" value={env.appVersion} />
          <DevStat label="Mode" value={env.mode} />
          <DevStat label="Dev server (DEV)" value={env.dev} />
          <DevStat label="VITE_DEV_TOOLS opt-in" value={env.devToolsFlag} />
          <DevStat label="AI RAG enabled" value={String(env.ragEnabled)} />
          <DevStat
            label="Nav DOMContentLoaded"
            value={navTiming ? `${navTiming.domContentLoadedMs} ms` : 'n/a'}
          />
          <DevStat
            label="Nav load"
            value={navTiming ? `${navTiming.loadMs} ms` : 'n/a'}
          />
        </div>
        <details className="rounded-lg border border-border/60 bg-surface/60 p-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            API bases & environment JSON
          </summary>
          <pre className="mt-2 max-h-56 overflow-auto text-[11px] leading-relaxed text-muted">
            {JSON.stringify(env, null, 2)}
          </pre>
        </details>
      </DevCard>

      <DevCard
        title="Counters"
        description="Captured since the dev runtime started this session."
        right={
          <div className="flex flex-wrap gap-2">
            <DevButton
              variant="secondary"
              onClick={() => {
                logDevEvent(
                  'manual',
                  'Manual test event from Diagnostics panel'
                );
                setFeedback({
                  tone: 'ok',
                  text: 'Logged a manual test event.',
                });
              }}
            >
              <Activity size={14} aria-hidden="true" />
              Log test event
            </DevButton>
            <DevButton variant="secondary" onClick={handleCopy}>
              <Copy size={14} aria-hidden="true" />
              Copy report
            </DevButton>
            <DevButton
              variant="danger"
              onClick={() => {
                resetDevDiagnostics();
                setFeedback({ tone: 'ok', text: 'Diagnostics log cleared.' });
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              Clear log
            </DevButton>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <DevStat
            label="Errors"
            value={diag.counts.errors}
            tone={diag.counts.errors ? 'red' : 'default'}
          />
          <DevStat
            label="Unhandled rejections"
            value={diag.counts.rejections}
            tone={diag.counts.rejections ? 'red' : 'default'}
          />
          <DevStat
            label="Store userData updates"
            value={diag.counts.storeUpdates}
            tone="blue"
          />
          <DevStat label="Save failures" value={diag.counts.saveFailures} />
        </div>
        <DevFeedback feedback={feedback} />
      </DevCard>

      <DevCard
        title={`Event log (${diag.events.length})`}
        description="Newest first, max 200 kept (100 shown). Captures window errors, unhandled rejections, console.error and dev actions; session-only."
      >
        {diag.events.length === 0 ? (
          <p className="text-xs text-muted">
            No events recorded yet. Trigger something in the app or log a test
            event.
          </p>
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border border-border/60 bg-surface/60">
            <ul className="divide-y divide-border/50">
              {diag.events.map((event) => (
                <li
                  key={event.id}
                  className="space-y-1 px-2.5 py-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        KIND_STYLES[event.kind] ??
                        'bg-surface-highlight text-muted'
                      }`}
                    >
                      {event.kind}
                    </span>
                    <span className="ml-auto tabular-nums text-muted">
                      {formatDevTimestamp(event.at)}
                    </span>
                  </div>
                  <p className="break-words text-foreground">{event.message}</p>
                  {event.meta ? (
                    <pre className="break-all whitespace-pre-wrap text-[10px] text-muted">
                      {JSON.stringify(event.meta)}
                    </pre>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
      </DevCard>
    </div>
  );
};
