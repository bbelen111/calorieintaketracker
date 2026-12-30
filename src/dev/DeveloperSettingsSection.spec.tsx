import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { table, failures } = vi.hoisted(() => ({
  table: new Map(),
  failures: { saveDocuments: false },
}));

vi.mock('../utils/data/historyDatabase.ts', () => ({
  SESSION_DETAILS_TABLE: 'sessionDetails',
  IMPORT_BATCHES_TABLE: 'importBatches',
  getDatabase: () => null,
  loadAllHistoryDocuments: vi.fn(async () => ({
    available: true,
    hasAnyHistory: table.size > 0,
    documents: Array.from(table, ([id, payload]) => ({ id, payload })),
  })),
  loadHistoryDocumentsByIds: vi.fn(async () => ({
    available: true,
    hasAnyHistory: false,
    documents: [],
  })),
  saveHistoryToDexie: vi.fn(async (data) => {
    Object.entries(data).forEach(([id, payload]) => table.set(id, payload));
    return true;
  }),
  saveHistoryDocumentsToDexie: vi.fn(async (documents: HistoryDocument[]) => {
    if (failures.saveDocuments) return false;
    documents.forEach(({ id, payload }) => table.set(id, payload));
    return true;
  }),
  deleteHistoryDocumentsFromDexie: vi.fn(async (ids: string[]) => {
    ids.forEach((id) => table.delete(id));
    return true;
  }),
  deleteHistoryDatabase: vi.fn(async () => {
    table.clear();
    return true;
  }),
}));

import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import {
  getDefaultEnergyMapData,
  resetPersistenceTracking,
} from '../utils/data/storage.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { PreferencesMock } from '../tests/mocks/capacitor.ts';
import { SettingsModal } from '../components/EnergyMap/modals/fullscreen/SettingsModal.tsx';
import { getSettingsParentPage } from '../utils/settings/settingsNavigation.ts';
import { DeveloperSettingsSection } from './DeveloperSettingsSection.tsx';
import { LauncherPanel } from './panels/LauncherPanel.tsx';
import { TimePanel } from './panels/TimePanel.tsx';
import { NetworkPanel } from './panels/NetworkPanel.tsx';
import { StatePanel } from './panels/StatePanel.tsx';
import { PlaygroundPanel } from './panels/PlaygroundPanel.tsx';
import { DiagnosticsPanel } from './panels/DiagnosticsPanel.tsx';
import { clearDevBackup, getDevBackup } from './devBackup.ts';
import {
  applyDevScenario,
  rebuildSnapshotsForTrackedDates,
} from './devApply.ts';
import { getDevClockState, resetDevClock } from './clock.ts';
import { __resetDevNetworkForTests, getDevNetworkState } from './network.ts';
import { resetDevDiagnostics } from './diagnostics.ts';
import type { HistoryDocument } from '../utils/data/historyDatabase.ts';
import type { DailySnapshot } from '../types/snapshots.ts';

const INITIAL_STORE = useEnergyMapStore.getInitialState();
const get = () => useEnergyMapStore.getState();
const TODAY = getTodayDateKey();

const resetStore = () => {
  table.clear();
  failures.saveDocuments = false;
  resetPersistenceTracking();
  useEnergyMapStore.setState(INITIAL_STORE, true);
  clearDevBackup();
  resetDevClock();
  __resetDevNetworkForTests();
  resetDevDiagnostics();
};

beforeEach(async () => {
  resetStore();
  await PreferencesMock.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  resetStore();
  vi.restoreAllMocks();
});

const SettingsHarness = ({ devToolsEnabled }: { devToolsEnabled: boolean }) => {
  const [activePage, setActivePage] = useState('home');
  const onCancel = vi.fn();
  const handleBack = () => {
    const parent = getSettingsParentPage(activePage);
    if (parent) {
      setActivePage(parent);
      return;
    }
    onCancel();
  };
  return (
    <SettingsModal
      isOpen
      isClosing={false}
      activePage={activePage}
      onNavigate={setActivePage}
      onRequestBack={handleBack}
      devToolsEnabled={devToolsEnabled}
      userData={get().userData}
      bmr={get().bmr}
      weightEntries={get().weightEntries}
      bodyFatEntries={get().bodyFatEntries}
      actions={{
        onFieldChange: vi.fn(),
        openers: {},
        info: {},
        lifecycle: { cancel: onCancel },
        navigation: {
          activePage,
          navigate: setActivePage,
          back: handleBack,
        },
      }}
    />
  );
};

describe('Settings -> Developer access', () => {
  it('hides the Developer category when dev tools are disabled', () => {
    render(<SettingsHarness devToolsEnabled={false} />);
    expect(screen.queryByRole('button', { name: 'Open Developer' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Open Integrations' })
    ).toBeInTheDocument();
  });

  it('opens the lazy Developer page and navigates back to the hub', async () => {
    const user = userEvent.setup();
    render(<SettingsHarness devToolsEnabled />);

    await user.click(screen.getByRole('button', { name: 'Open Developer' }));

    expect(
      await screen.findByRole('heading', { name: 'Developer' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('group', { name: 'Developer tools' })
    ).toBeInTheDocument();
    expect(await screen.findByText(/Quick add · today/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      screen.getByRole('navigation', { name: 'Settings categories' })
    ).toBeInTheDocument();
  });
});

describe('Developer data tools', () => {
  it('quick-adds steps to today through the canonical store action', async () => {
    const user = userEvent.setup();
    render(<DeveloperSettingsSection />);

    const input = screen.getByLabelText('Add steps');
    await user.clear(input);
    await user.type(input, '1500');
    await user.click(screen.getByRole('button', { name: 'Add steps' }));

    const entry = get().userData.stepEntries.find(
      (item) => item.date === TODAY
    );
    expect(entry).toMatchObject({ date: TODAY, steps: 1500, source: 'manual' });
    expect(
      screen.getByText(/Steps for .*1,500 \(manual\)/)
    ).toBeInTheDocument();
  });

  it('bulk-adds generated history, rebuilds snapshots and can undo', async () => {
    const user = userEvent.setup();
    render(<DeveloperSettingsSection />);

    await user.click(
      screen.getByRole('button', { name: 'Add to current data' })
    );
    await user.click(
      screen.getByRole('button', { name: 'Add generated data' })
    );

    await screen.findByText(/Added 1\d\d entries across 28 days/);
    const { userData } = get();
    expect(Object.keys(userData.nutritionData).length).toBe(28);
    expect(userData.stepEntries.length).toBe(28);
    expect(userData.cardioSessions.length).toBe(8);
    expect(userData.trainingSessions.length).toBe(8);
    expect(userData.weightEntries.length).toBe(15);
    expect(userData.bodyFatEntries.length).toBe(8);
    expect(Object.keys(userData.dailySnapshots).length).toBeGreaterThan(0);
    expect(getDevBackup()?.label).toMatch(/Bulk add/);

    await user.click(
      screen.getByRole('button', { name: 'Undo last dev change' })
    );
    await screen.findByText(/Restored the backup/);
    expect(get().userData.stepEntries).toHaveLength(0);
    expect(get().userData.nutritionData).toEqual({});
    expect(getDevBackup()).toBeNull();
  });

  it('applies a named scenario and creates its active phase', async () => {
    const user = userEvent.setup();
    render(<DeveloperSettingsSection />);

    await user.click(screen.getByRole('button', { name: 'Scenarios' }));
    const card = screen
      .getByText('Lean bulk · 8 weeks + active phase')
      .closest('section');
    await user.click(
      within(card!).getByRole('button', { name: 'Apply scenario' })
    );
    await user.click(
      within(card!).getByRole('button', { name: 'Replace data with scenario' })
    );

    await screen.findByText(/Applied "Lean bulk/);
    const { userData, phasePlans, selectedGoal } = get();
    expect(selectedGoal).toBe('bulking');
    expect(phasePlans).toHaveLength(1);
    expect(phasePlans[0].name).toBe('Lean Bulk Phase');
    expect(Object.keys(userData.nutritionData).length).toBe(56);
    expect(Object.keys(userData.dailySnapshots).length).toBeGreaterThan(0);
    expect(getDevBackup()?.label).toMatch(/Scenario · Lean bulk/);
  });
});

describe('Developer panels', () => {
  it('launcher invokes screen navigation and modal openers', async () => {
    const user = userEvent.setup();
    const devActions = {
      goToScreen: vi.fn(),
      setSelectedDate: vi.fn(),
      modalOpeners: { weightTracker: vi.fn() },
    };
    render(<LauncherPanel devActions={devActions} />);

    await user.click(screen.getByRole('button', { name: /Home/ }));
    expect(devActions.goToScreen).toHaveBeenCalledWith('home');

    await user.click(screen.getByRole('button', { name: 'Weight Tracker' }));
    expect(devActions.modalOpeners.weightTracker).toHaveBeenCalledTimes(1);

    const dateInput = screen.getByLabelText('Tracker selected date');
    await user.clear(dateInput);
    await user.type(dateInput, '2026-03-15');
    await user.click(
      screen.getByRole('button', { name: 'Open Tracker on date' })
    );
    expect(devActions.setSelectedDate).toHaveBeenCalledWith('2026-03-15');
  });

  it('time machine shifts the dev clock and resets to real time', async () => {
    const user = userEvent.setup();
    render(<TimePanel />);

    expect(screen.getByText('Real time')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+1 day' }));
    expect(getDevClockState().mode).toBe('offset');
    expect(getDevClockState().offsetMs).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(screen.getByText('Mocked clock')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Reset to real time' })
    );
    expect(getDevClockState().installed).toBe(false);
  });

  it('network lab toggles offline and sets per-service rules', async () => {
    const user = userEvent.setup();
    render(<NetworkPanel />);

    await user.click(
      screen.getByRole('checkbox', { name: 'Simulate offline for app APIs' })
    );
    expect(getDevNetworkState().offline).toBe(true);

    const select = screen.getByLabelText('OpenRouter AI rule');
    await user.selectOptions(select, 'rate_limit');
    expect(getDevNetworkState().rules.openrouter).toBe('rate_limit');
  });

  it('state panel flips profile switches through handleUserDataChange', async () => {
    const user = userEvent.setup();
    render(<StatePanel />);

    const toggle = screen.getByRole('switch', { name: 'Smart TEF' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(get().userData.smartTefEnabled).toBe(true);
  });

  it('playground renders the live breakdown and stored snapshot fields', () => {
    useEnergyMapStore.setState({
      ...get(),
      userData: {
        ...get().userData,
        dailySnapshots: {
          [TODAY]: {
            date: TODAY,
            tdee: 2400,
            intake: 2000,
            deficit: 400,
            goalAtSnapshot: 'cutting',
            goalTarget: 300,
            stepCount: 8000,
            stepSource: 'tracked',
            isTrainingDay: false,
          } as DailySnapshot,
        },
      },
    });
    render(<PlaygroundPanel />);

    expect(screen.getByText('Breakdown for ' + TODAY)).toBeInTheDocument();
    expect(screen.getByText('Total TDEE')).toBeInTheDocument();
    expect(screen.getByText('Goal-seeded target')).toBeInTheDocument();
    expect(screen.getAllByText('2400').length).toBeGreaterThan(0);
  });
});

describe('devApply resets keep data through import path', () => {
  it('reset all data restores defaults and leaves a backup', async () => {
    get().saveStepEntry({
      date: TODAY,
      steps: 4321,
      source: 'manual',
    });
    const { resetDevAllData } = await import('./devApply.ts');
    const result = await resetDevAllData();
    expect(result.ok).toBe(true);
    expect(get().userData.stepEntries).toHaveLength(0);
    expect(getDefaultEnergyMapData().age).toBe(get().userData.age);
    expect(getDevBackup()?.label).toBe('Reset all data');
  });
});

describe('devApply undo-slot safety', () => {
  it('keeps the previous backup when a later apply fails', async () => {
    const first = await applyDevScenario('cut_28');
    expect(first.ok).toBe(true);
    const previous = getDevBackup();
    expect(previous!.label).toBe('Scenario · Moderate cut · 28 days');
    const dataBefore = get().userData;

    failures.saveDocuments = true;
    const failed = await applyDevScenario('fresh_defaults');

    expect(failed.ok).toBe(false);
    expect(get().userData).toBe(dataBefore);
    expect(getDevBackup()).toBe(previous);
  });

  it('does not evict an existing backup for a snapshot rebuild', async () => {
    await applyDevScenario('cut_28');
    const previous = getDevBackup();
    const result = rebuildSnapshotsForTrackedDates();
    expect(result.ok).toBe(true);
    expect(getDevBackup()).toBe(previous);
  });
});

describe('quick add feedback reflects store sanitizers', () => {
  it('reports clamped weight/body fat and rejects out-of-range resting HR', async () => {
    const user = userEvent.setup();
    render(<DeveloperSettingsSection />);

    const weightInput = screen.getByLabelText('Weight kg');
    await user.clear(weightInput);
    await user.type(weightInput, '500');
    await user.click(screen.getByRole('button', { name: 'Add weigh-in' }));
    expect(
      screen.getByText(/Saved weigh-in 210 kg for today \(clamped from 500\)/)
    ).toBeInTheDocument();
    expect(
      get().userData.weightEntries.find((entry) => entry.date === TODAY)?.weight
    ).toBe(210);

    const bodyFatInput = screen.getByLabelText('Body fat %');
    await user.clear(bodyFatInput);
    await user.type(bodyFatInput, '150');
    await user.click(screen.getByRole('button', { name: 'Add body fat' }));
    expect(
      screen.getByText(/Saved body fat 60% for today \(clamped from 150\)/)
    ).toBeInTheDocument();
    expect(
      get().userData.bodyFatEntries.find((entry) => entry.date === TODAY)
        ?.bodyFat
    ).toBe(60);

    const hrInput = screen.getByLabelText('Resting HR');
    await user.clear(hrInput);
    await user.type(hrInput, '200');
    await user.click(screen.getByRole('button', { name: 'Add resting HR' }));
    expect(
      screen.getByText(
        /Resting HR must be a whole number between 30 and 120 bpm/
      )
    ).toBeInTheDocument();
    expect(get().userData.heartRateEntries).toHaveLength(0);
  });
});

describe('diagnostics environment readout', () => {
  it('renders the DEV flag as a boolean and labels the explicit opt-in', () => {
    render(<DiagnosticsPanel />);
    expect(
      screen.getByText('Dev server (DEV)').parentElement
    ).toHaveTextContent('true');
    expect(
      screen.getByText('VITE_DEV_TOOLS opt-in').parentElement
    ).toHaveTextContent('false');
    expect(screen.queryByText('unknown')).toBeNull();
  });
});
