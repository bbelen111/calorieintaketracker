import { useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import {
  DEV_NETWORK_RULES,
  DEV_NETWORK_SERVICES,
  clearDevNetworkLog,
  getDevNetworkState,
  installDevNetwork,
  setDevNetworkConfig,
  setDevNetworkRule,
  subscribeDevNetwork,
} from '../network.ts';
import {
  DevButton,
  DevCard,
  DevCheckbox,
  DevFeedback,
  DevField,
  DEV_INPUT_CLASS,
  useDevVersion,
  formatDevTimestamp,
} from '../ui.tsx';
import type { DevFeedbackMessage } from '../ui.tsx';

const shortenUrl = (url: unknown) => {
  const text = String(url ?? '');
  try {
    const parsed = new URL(text);
    return `${parsed.pathname}${parsed.search}`.slice(0, 90);
  } catch {
    return text.length > 90 ? `${text.slice(0, 87)}…` : text;
  }
};

const SERVICE_LABELS = Object.fromEntries(
  DEV_NETWORK_SERVICES.map((service) => [service.id, service.label])
);

export const NetworkPanel = () => {
  useDevVersion(subscribeDevNetwork);
  const state = getDevNetworkState();
  const [latencyInput, setLatencyInput] = useState<number | string>(
    state.latencyMs
  );
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const handleApplyLatency = () => {
    setDevNetworkConfig({ latencyMs: latencyInput });
    setFeedback({
      tone: 'ok',
      text: `Latency set to ${getDevNetworkState().latencyMs} ms on intercepted API calls.`,
    });
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="Network lab"
        description="Intercepts only the app's four API surfaces (food catalog, OpenFoodFacts, OpenRouter, push). Vite modules, assets and other requests pass through untouched."
        right={
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              state.installed
                ? 'border-accent-emerald/40 bg-accent-emerald/15 text-accent-emerald'
                : 'border-accent-amber/40 bg-accent-amber/15 text-accent-amber'
            }`}
          >
            {state.installed ? 'Wrapper installed' : 'Wrapper not installed'}
          </span>
        }
      >
        {!state.installed ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-amber/40 bg-accent-amber/10 p-2.5">
            <p className="flex-1 text-xs text-foreground">
              The dev runtime did not install the fetch wrapper in this session.
            </p>
            <DevButton
              variant="secondary"
              onClick={() => {
                const ok = installDevNetwork();
                setFeedback({
                  tone: ok ? 'ok' : 'error',
                  text: ok
                    ? 'Fetch wrapper installed.'
                    : 'Could not install fetch wrapper (fetch unavailable).',
                });
              }}
            >
              Install wrapper
            </DevButton>
          </div>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-surface/60 px-2.5 py-2">
            <span className="flex items-center gap-2 text-xs text-foreground">
              {state.offline ? (
                <WifiOff
                  size={14}
                  aria-hidden="true"
                  className="text-accent-red"
                />
              ) : (
                <Wifi
                  size={14}
                  aria-hidden="true"
                  className="text-accent-emerald"
                />
              )}
              Simulate offline (all app APIs fail)
            </span>
            <DevCheckbox
              checked={state.offline}
              ariaLabel="Simulate offline for app APIs"
              onChange={(offline) => {
                setDevNetworkConfig({ offline });
                setFeedback({
                  tone: offline ? 'warn' : 'ok',
                  text: offline
                    ? 'Offline simulation ON — every intercepted API request rejects.'
                    : 'Offline simulation OFF.',
                });
              }}
              label=""
            />
          </div>
          <div className="flex items-end gap-2 rounded-lg border border-border/60 bg-surface/60 p-2.5">
            <div className="min-w-0 flex-1">
              <DevField label="Latency (ms, 0–30000)">
                <input
                  type="number"
                  min="0"
                  max="30000"
                  step="50"
                  value={latencyInput}
                  onChange={(event) => setLatencyInput(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
            </div>
            <DevButton variant="secondary" onClick={handleApplyLatency}>
              Apply
            </DevButton>
          </div>
        </div>
        <DevFeedback feedback={feedback} />
      </DevCard>

      <DevCard
        title="Per-service fault rules"
        description="Failures return realistic HTTP responses (500 / 429 + Retry-After) or reject like a dead network."
      >
        <div className="space-y-2">
          {DEV_NETWORK_SERVICES.map((service) => (
            <div
              key={service.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-surface/60 px-2.5 py-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  {service.label}
                </p>
                <p className="text-[10px] text-muted">{service.id}</p>
              </div>
              <select
                aria-label={`${service.label} rule`}
                value={state.rules[service.id] ?? 'normal'}
                onChange={(event) => {
                  setDevNetworkRule(service.id, event.target.value);
                }}
                className={`${DEV_INPUT_CLASS} w-auto min-w-[150px]`}
              >
                {DEV_NETWORK_RULES.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </DevCard>

      <DevCard
        title="Request log"
        description={`Last ${state.log.length} intercepted API request${state.log.length === 1 ? '' : 's'} (max 50 shown, 100 kept).`}
        right={
          <DevButton
            variant="secondary"
            disabled={state.log.length === 0}
            onClick={() => clearDevNetworkLog()}
          >
            Clear log
          </DevButton>
        }
      >
        {state.log.length === 0 ? (
          <p className="text-xs text-muted">
            No API requests captured yet. Try AI chat, online food search, a
            barcode lookup or push registration.
          </p>
        ) : (
          <div className="max-h-80 overflow-auto rounded-lg border border-border/60 bg-surface/60">
            <ul className="divide-y divide-border/50">
              {state.log.map((entry) => (
                <li
                  key={entry.id}
                  className="space-y-1 px-2.5 py-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono font-semibold ${
                        entry.ok
                          ? 'bg-accent-emerald/15 text-accent-emerald'
                          : 'bg-accent-red/15 text-accent-red'
                      }`}
                    >
                      {entry.status || 'ERR'}
                    </span>
                    <span className="font-semibold text-foreground">
                      {SERVICE_LABELS[entry.service] ?? entry.service}
                    </span>
                    <span className="text-muted">{entry.method}</span>
                    <span className="tabular-nums text-muted">
                      {entry.durationMs} ms
                    </span>
                    {entry.simulated ? (
                      <span className="rounded border border-accent-amber/40 bg-accent-amber/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent-amber">
                        simulated
                        {entry.rule && entry.rule !== 'normal'
                          ? ` · ${entry.rule}`
                          : ''}
                      </span>
                    ) : null}
                    <span className="ml-auto text-muted">
                      {formatDevTimestamp(entry.at)}
                    </span>
                  </div>
                  <p className="break-all font-mono text-[10px] text-muted">
                    {shortenUrl(entry.url)}
                  </p>
                  {entry.error ? (
                    <p className="text-[10px] text-accent-red">{entry.error}</p>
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
