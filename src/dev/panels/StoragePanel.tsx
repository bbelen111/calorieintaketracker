import { useState } from 'react';
import { ClipboardPaste, Download, HardDrive, RefreshCw } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import { buildFullExportPayload } from '../../utils/data/fullExport.ts';
import { loadAllSessionDetails } from '../../utils/data/sessionDetailsDatabase.ts';
import {
  applyDevPastedFixture,
  clearDevCachedFoods,
  rebuildDevSnapshots,
  rebuildSnapshotsForTrackedDates,
  resetDevAllData,
  resetDevHistoryOnly,
  resetDevProfileOnly,
} from '../devApply.ts';
import {
  forceDevSave,
  reloadDevApp,
  wipeAllDevStorage,
} from '../storageTools.ts';
import {
  DevButton,
  DevCard,
  DevConfirmButton,
  DevFeedback,
  DevStat,
  useDevVersion,
  copyTextToClipboard,
  formatDevTimestamp,
} from '../ui.tsx';
import { subscribeDevBackup } from '../devBackup.ts';
import { formatBytes } from '../storageTools.ts';
import { isRecord } from '../../utils/data/typedObject.ts';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import type { ChangeEvent } from 'react';
import type { DevStorageInfo } from '../storageTools.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

interface StoragePanelProps {
  info: DevStorageInfo | null;
  busy?: boolean;
  onRefresh?: () => void;
}

interface PendingImport {
  text: string;
  app?: string;
  exportedAt?: string;
}

interface ActionResult {
  ok?: boolean;
  error?: string | null;
}

const PREFS_PREVIEW_LIMIT = 40;
const DEXIE_PREVIEW_LIMIT = 120;

export const StoragePanel = ({
  info,
  busy = false,
  onRefresh,
}: StoragePanelProps) => {
  useDevVersion(subscribeDevBackup);
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);
  const [fixtureText, setFixtureText] = useState('');
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(
    null
  );

  const report = <Result extends ActionResult>(
    result: Result,
    successText: string | ((result: Result) => string)
  ) => {
    if (result.ok === false) {
      setFeedback({
        tone: 'error',
        text: result.error ?? 'Operation failed.',
      });
      return;
    }
    setFeedback({
      tone: 'ok',
      text:
        typeof successText === 'function' ? successText(result) : successText,
    });
  };

  const getExportText = async () => {
    const payload = buildFullExportPayload(
      useEnergyMapStore.getState().userData,
      new Date(),
      (await loadAllSessionDetails()) ?? []
    );
    return JSON.stringify(payload, null, 2);
  };

  const handleCopyExport = async () => {
    const ok = await copyTextToClipboard(await getExportText());
    setFeedback({
      tone: ok ? 'ok' : 'error',
      text: ok
        ? 'Current full export JSON copied (cachedFoods excluded by format).'
        : 'Could not copy export JSON.',
    });
  };

  const handleDownloadExport = async () => {
    try {
      const blob = new Blob([await getExportText()], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'energy-map-dev-export.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setFeedback({
        tone: 'ok',
        text: 'Export downloaded: energy-map-dev-export.json',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: `Download failed: ${getErrorMessage(error, String(error))}`,
      });
    }
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setFixtureText(text);
      setPendingImport(null);
      setFeedback({
        tone: 'info',
        text: `Loaded ${file.name} (${formatBytes(file.size)}). Press "Validate & replace".`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: `Could not read file: ${getErrorMessage(error, String(error))}`,
      });
    }
  };

  const handleValidateImport = () => {
    if (!fixtureText.trim()) {
      setFeedback({
        tone: 'error',
        text: 'Paste an export JSON or load a file first.',
      });
      return;
    }
    try {
      const parsedDoc = JSON.parse(fixtureText);
      if (!isRecord(parsedDoc)) {
        setFeedback({ tone: 'error', text: 'That is not a JSON object.' });
        return;
      }
      setPendingImport({
        text: fixtureText,
        app: String(parsedDoc.app ?? ''),
        exportedAt: String(parsedDoc.exportedAt ?? ''),
      });
      setFeedback({
        tone: 'info',
        text: `Looks like ${parsedDoc.app ?? 'unknown app'} (format v${parsedDoc.formatVersion ?? '?'}), exported ${parsedDoc.exportedAt ?? 'unknown'}. Confirm below to replace data through the canonical parser.`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: `Invalid JSON: ${getErrorMessage(error, String(error))}`,
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) {
      return { ok: false, error: 'Nothing to import.' };
    }
    const result = await applyDevPastedFixture(pendingImport.text);
    setPendingImport(null);
    if (result.ok) {
      setFixtureText('');
      setFeedback({
        tone: 'ok',
        text: 'Fixture imported. Current data replaced (backup saved for Undo).',
      });
    } else {
      setFeedback({
        tone: 'error',
        text: result.error ?? 'Import failed — current data left untouched.',
      });
    }
    return result;
  };

  const dexieDocs = info?.dexie?.documents ?? [];
  const prefEntries = info?.preferences?.entries ?? [];

  return (
    <div className="space-y-4">
      <DevCard
        title="Persistence inspector"
        description="What is actually stored in Dexie (history shards) and Capacitor Preferences right now."
        right={
          <DevButton variant="secondary" busy={busy} onClick={onRefresh}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </DevButton>
        }
      >
        {!info ? (
          <p className="text-xs text-muted">
            {busy ? 'Inspecting storage…' : 'Press Refresh to inspect storage.'}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <DevStat
                label="Dexie docs"
                value={
                  info.dexie.available
                    ? info.dexie.documentCount
                    : 'unavailable'
                }
              />
              <DevStat
                label="Dexie size"
                value={formatBytes(info.dexie.totalBytes)}
              />
              <DevStat
                label="Preferences keys"
                value={info.preferences.keys.length}
              />
              <DevStat
                label="Preferences size"
                value={formatBytes(info.preferences.totalBytes)}
              />
              <DevStat
                label="In-memory userData"
                value={formatBytes(info.footprint)}
              />
              <DevStat
                label="Tracked history fields"
                value={info.persistence?.trackedFields ?? '—'}
              />
              <DevStat
                label="Tracked shards"
                value={info.persistence?.totalTrackedShards ?? '—'}
              />
              <DevStat label="Error" value={info.error ?? 'none'} />
            </div>
            {info.persistence?.shardsByField ? (
              <details className="rounded-lg border border-border/60 bg-surface/60 p-2.5">
                <summary className="cursor-pointer text-xs font-semibold text-foreground">
                  Persistence footprint by field
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto text-[11px] leading-relaxed text-muted">
                  {JSON.stringify(info.persistence.shardsByField, null, 2)}
                </pre>
              </details>
            ) : null}
            <div className="grid gap-2 md:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Dexie documents (newest by size, top {DEXIE_PREVIEW_LIMIT})
                </p>
                <div className="max-h-56 overflow-auto rounded-lg border border-border/60 bg-surface/60">
                  {dexieDocs.length === 0 ? (
                    <p className="p-2 text-xs text-muted">
                      No history documents stored yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border/50 text-[11px]">
                      {dexieDocs.slice(0, DEXIE_PREVIEW_LIMIT).map((doc) => (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                        >
                          <span className="min-w-0 truncate font-mono text-foreground">
                            {doc.id}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted">
                            {formatBytes(doc.sizeBytes)}
                            {doc.updatedAt
                              ? ` · ${formatDevTimestamp(doc.updatedAt)}`
                              : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {dexieDocs.length > DEXIE_PREVIEW_LIMIT ? (
                  <p className="mt-1 text-[10px] text-muted">
                    {dexieDocs.length - DEXIE_PREVIEW_LIMIT} more documents not
                    shown.
                  </p>
                ) : null}
              </div>
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Preferences keys (top {PREFS_PREVIEW_LIMIT})
                </p>
                <div className="max-h-56 overflow-auto rounded-lg border border-border/60 bg-surface/60">
                  {prefEntries.length === 0 ? (
                    <p className="p-2 text-xs text-muted">
                      No preference keys.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border/50 text-[11px]">
                      {prefEntries
                        .slice(0, PREFS_PREVIEW_LIMIT)
                        .map((entry) => (
                          <li
                            key={entry.key}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                          >
                            <span className="min-w-0 truncate font-mono text-foreground">
                              {entry.key}
                            </span>
                            <span className="shrink-0 tabular-nums text-muted">
                              {formatBytes(entry.sizeBytes)}
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
                {prefEntries.length > PREFS_PREVIEW_LIMIT ? (
                  <p className="mt-1 text-[10px] text-muted">
                    {prefEntries.length - PREFS_PREVIEW_LIMIT} more keys not
                    shown.
                  </p>
                ) : null}
              </div>
            </div>
          </>
        )}
        <DevFeedback feedback={feedback} />
      </DevCard>

      <DevCard
        title="Persistence actions"
        description="Flush, rebuild snapshots and targeted resets. Every destructive action saves an in-memory backup first (Undo in the header)."
      >
        <div className="flex flex-wrap gap-2">
          <DevButton
            variant="secondary"
            onClick={async () => {
              const result = await forceDevSave();
              report(
                result,
                `Saved to persistence in ${result.durationMs} ms.`
              );
            }}
          >
            Force save now
          </DevButton>
          <DevButton
            variant="secondary"
            onClick={() => {
              const result = rebuildDevSnapshots();
              report(
                result,
                (value) => `Rebuilt/checked ${value.count} existing snapshots.`
              );
            }}
          >
            Rebuild existing snapshots
          </DevButton>
          <DevButton
            variant="secondary"
            onClick={() => {
              const result = rebuildSnapshotsForTrackedDates();
              report(
                result,
                (value) =>
                  `Rebuilt/refreshed snapshots for ${value.count} tracked dates.`
              );
            }}
          >
            Rebuild snapshots for tracked dates
          </DevButton>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <DevConfirmButton
            label="Clear cached foods"
            confirmLabel="Clear cache"
            tone="warning"
            prompt="Clear cached online/barcode foods? Recipes and logged meals are untouched."
            onConfirm={clearDevCachedFoods}
            onResult={(result) => report(result, 'Cached foods cleared.')}
          />
          <DevConfirmButton
            label="Reset profile & settings"
            confirmLabel="Reset profile"
            tone="warning"
            prompt="Reset all profile fields, settings, favourites and goals to defaults? History arrays stay."
            onConfirm={resetDevProfileOnly}
            onResult={(result) =>
              report(result, 'Profile & settings reset to defaults.')
            }
          />
          <DevConfirmButton
            label="Reset history & phases"
            confirmLabel="Reset history"
            tone="danger"
            prompt="Delete all history (weigh-ins, food, steps, sessions, HR, snapshots, phases, cached foods)? Profile/settings stay."
            onConfirm={resetDevHistoryOnly}
            onResult={(result) => report(result, 'History & phases cleared.')}
          />
          <DevConfirmButton
            label="Reset ALL data"
            confirmLabel="Reset everything"
            tone="danger"
            prompt="Replace ALL data with the built-in defaults? This is the same replace path as a defaults import."
            onConfirm={resetDevAllData}
            onResult={(result) => report(result, 'All data reset to defaults.')}
          />
        </div>
      </DevCard>

      <DevCard
        title="Fixtures (export / import JSON)"
        description="Copy or download the current full export; paste or load a JSON fixture and replace data through the canonical parser."
      >
        <div className="flex flex-wrap gap-2">
          <DevButton variant="secondary" onClick={handleCopyExport}>
            <HardDrive size={14} aria-hidden="true" />
            Copy export JSON
          </DevButton>
          <DevButton variant="secondary" onClick={handleDownloadExport}>
            <Download size={14} aria-hidden="true" />
            Download JSON
          </DevButton>
        </div>
        <div className="space-y-2 rounded-lg border border-border/60 bg-surface/60 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              Import fixture JSON
            </p>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/70 px-2.5 py-1.5 text-xs font-semibold text-foreground pressable-inline focus-ring">
              <ClipboardPaste size={13} aria-hidden="true" />
              Load file
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleFile}
              />
            </label>
          </div>
          <textarea
            value={fixtureText}
            onChange={(event) => {
              setFixtureText(event.target.value);
              setPendingImport(null);
            }}
            rows={4}
            placeholder='{"app":"Energy Map","formatVersion":1,"data":{...}}'
            className={`${'w-full rounded-lg border border-border bg-surface px-2.5 py-2 font-mono text-[11px] text-foreground focus-ring'}`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <DevButton variant="secondary" onClick={handleValidateImport}>
              Validate &amp; prepare
            </DevButton>
            {pendingImport ? (
              <DevConfirmButton
                label="Replace with fixture"
                confirmLabel="Replace data"
                tone="danger"
                prompt="Replace ALL current data with this fixture? A backup is saved first."
                onConfirm={handleConfirmImport}
                onResult={() => undefined}
              />
            ) : null}
          </div>
        </div>
      </DevCard>

      <DevCard
        title="Danger zone"
        description="Removes every Capacitor Preferences key and deletes the energyMapHistory IndexedDB database, then reloads the app."
      >
        <DevConfirmButton
          label="Wipe ALL storage & reload"
          confirmLabel="Wipe everything & reload"
          tone="danger"
          prompt="Delete ALL preferences, history database and caches, then reload? This cannot be undone (the in-memory dev backup is also cleared by the reload)."
          onConfirm={async () => {
            const result = await wipeAllDevStorage();
            reloadDevApp();
            return { ok: true, ...result };
          }}
          onResult={(result) =>
            result?.ok
              ? setFeedback({
                  tone: 'ok',
                  text: `Wiped ${result.removedKeys?.length ?? 0} preference keys and deleted the history DB. Reloading…`,
                })
              : undefined
          }
        />
        <DevFeedback feedback={feedback} />
      </DevCard>
    </div>
  );
};
