import { useState } from 'react';
import {
  Activity,
  Bell,
  Calculator,
  Clock3,
  Database,
  Eye,
  FlaskConical,
  HardDrive,
  MousePointerClick,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import { getDevBackup, subscribeDevBackup } from './devBackup.ts';
import { undoLastDevChange } from './devApply.ts';
import { getDevClockState, subscribeDevClock } from './clock.ts';
import { inspectDevStorage } from './storageTools.ts';
import { DataPanel } from './panels/DataPanel.tsx';
import { ScenariosPanel } from './panels/ScenariosPanel.tsx';
import { StatePanel } from './panels/StatePanel.tsx';
import { TimePanel } from './panels/TimePanel.tsx';
import { StoragePanel } from './panels/StoragePanel.tsx';
import { NetworkPanel } from './panels/NetworkPanel.tsx';
import { LauncherPanel } from './panels/LauncherPanel.tsx';
import { NotificationsPanel } from './panels/NotificationsPanel.tsx';
import { PlaygroundPanel } from './panels/PlaygroundPanel.tsx';
import { DiagnosticsPanel } from './panels/DiagnosticsPanel.tsx';
import {
  DevButton,
  DevFeedback,
  formatDevTimestamp,
  useDevVersion,
} from './ui.tsx';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type { DevActions } from './panels/LauncherPanel.tsx';
import type { DevStorageInfo } from './storageTools.ts';
import type { DevFeedbackMessage } from './ui.tsx';

const DEV_TABS = [
  { id: 'data', label: 'Data', icon: Database },
  { id: 'scenarios', label: 'Scenarios', icon: FlaskConical },
  { id: 'state', label: 'State', icon: Eye },
  { id: 'time', label: 'Time', icon: Clock3 },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'network', label: 'Network', icon: Wifi },
  { id: 'launcher', label: 'Launcher', icon: MousePointerClick },
  { id: 'notifications', label: 'Notify', icon: Bell },
  { id: 'playground', label: 'Playground', icon: Calculator },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
];

export const DeveloperSettingsSection = ({
  devActions = null,
}: {
  devActions?: DevActions | null;
}) => {
  useDevVersion(subscribeDevBackup);
  useDevVersion(subscribeDevClock);
  const backup = getDevBackup();
  const clock = getDevClockState();

  const [activeTab, setActiveTab] = useState('data');
  const [storageInfo, setStorageInfo] = useState<DevStorageInfo | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [topFeedback, setTopFeedback] = useState<DevFeedbackMessage | null>(
    null
  );
  const [undoBusy, setUndoBusy] = useState(false);

  const refreshStorage = async () => {
    setStorageBusy(true);
    try {
      const result = await inspectDevStorage();
      setStorageInfo(result);
    } catch (error) {
      setStorageInfo({
        dexie: {
          available: false,
          documentCount: 0,
          totalBytes: 0,
          documents: [],
        },
        preferences: { keys: [], totalBytes: 0, entries: [] },
        footprint: 0,
        persistence: null,
        error: getErrorMessage(error, String(error)),
      });
    } finally {
      setStorageBusy(false);
    }
  };

  const handleSelectTab = (tabId: string) => {
    setActiveTab(tabId);
    if (tabId === 'storage') {
      refreshStorage();
    }
  };

  const handleUndo = async () => {
    setUndoBusy(true);
    try {
      const result = await undoLastDevChange();
      setTopFeedback(
        result.ok
          ? {
              tone: 'ok',
              text: `Restored the backup saved before "${result.label}".`,
            }
          : { tone: 'error', text: result.error ?? 'Undo failed.' }
      );
    } catch (error) {
      setTopFeedback({
        tone: 'error',
        text: `Undo failed: ${getErrorMessage(error, String(error))}`,
      });
    } finally {
      setUndoBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {clock.isMocked ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-amber/40 bg-accent-amber/10 px-2.5 py-2 text-[11px] text-accent-amber">
            <Clock3 size={14} aria-hidden="true" />
            <span className="font-semibold">Mocked clock active</span>
            <span className="text-foreground">
              {clock.dateKey} {clock.timeLabel} ({clock.mode})
            </span>
            <span className="text-muted">
              Session-only — reload resets to real time.
            </span>
          </div>
        ) : null}
        {backup ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-blue/40 bg-accent-blue/10 px-2.5 py-2">
            <p className="text-xs text-foreground">
              Backup available: before <strong>{backup.label}</strong> (
              {formatDevTimestamp(backup.timestamp)})
            </p>
            <DevButton variant="secondary" busy={undoBusy} onClick={handleUndo}>
              <RotateCcw size={14} aria-hidden="true" />
              Undo last dev change
            </DevButton>
          </div>
        ) : null}
        <DevFeedback feedback={topFeedback} />
      </div>

      <div
        role="group"
        aria-label="Developer tools"
        className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface-highlight/40 p-1.5 sm:grid-cols-5"
      >
        {DEV_TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectTab(id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors focus-ring pressable-inline ${
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted md:hover:bg-surface-highlight md:hover:text-foreground'
              }`}
            >
              <Icon size={14} aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-label={`${activeTab} developer panel`}>
        {activeTab === 'data' && <DataPanel />}
        {activeTab === 'scenarios' && <ScenariosPanel />}
        {activeTab === 'state' && <StatePanel />}
        {activeTab === 'time' && <TimePanel />}
        {activeTab === 'storage' && (
          <StoragePanel
            info={storageInfo}
            busy={storageBusy}
            onRefresh={refreshStorage}
          />
        )}
        {activeTab === 'network' && <NetworkPanel />}
        {activeTab === 'launcher' && <LauncherPanel devActions={devActions} />}
        {activeTab === 'notifications' && <NotificationsPanel />}
        {activeTab === 'playground' && <PlaygroundPanel />}
        {activeTab === 'diagnostics' && <DiagnosticsPanel />}
      </div>

      <p className="text-[11px] leading-relaxed text-muted">
        Dev-only tooling — compiled out of release builds. Dev state (backup,
        mocked clock, network rules, logs) lives outside userData and never
        enters exports. Destructive operations save an in-memory backup first
        and route through the normal import/persistence path.
      </p>
    </div>
  );
};
