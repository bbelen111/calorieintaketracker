import { render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CalendarModal } from '../components/EnergyMap/modals/common/CalendarModal.tsx';
import { LogbookScreen } from '../components/EnergyMap/screens/LogbookScreen.tsx';
import { PhaseDetailScreen } from '../components/EnergyMap/screens/PhaseDetailScreen.tsx';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import {
  formatPanelDate,
  formatSnapshotDate,
  getOldDataWarning,
} from '../utils/visuals/trackerHelpers.tsx';
import type { DateKey } from '../types/primitives.ts';
import { key, makePhase } from '../../tests/helpers/phasePlanFixtures.ts';

type NodeGlobal = { process: { env: { TZ?: string } } };

/**
 * Date labels behind UTC. The zone is set before the imports because some
 * modules build their `Intl.DateTimeFormat` when they load.
 */
const originalTimeZone = vi.hoisted(() => {
  const previous = (globalThis as unknown as NodeGlobal).process.env.TZ;
  (globalThis as unknown as NodeGlobal).process.env.TZ = 'America/New_York';
  return previous;
});

const PHASE = makePhase(
  { name: 'Spring Cut', startDate: key('2026-03-06') },
  {
    from: key('2026-03-06'),
    weight: 80,
    finish: { by: 'date', endDate: key('2026-03-20') },
  }
);

beforeEach(() => {
  // 9 pm on 10 March in New York, already 11 March in UTC.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-11T01:00:00Z'));
});

afterEach(() => vi.useRealTimers());

afterAll(() => {
  if (originalTimeZone === undefined) {
    delete (globalThis as unknown as NodeGlobal).process.env.TZ;
  } else {
    (globalThis as unknown as NodeGlobal).process.env.TZ = originalTimeZone;
  }
});

it('runs in a time zone behind UTC', () => {
  expect(new Date().getDate()).toBe(10);
  expect(new Date().getUTCDate()).toBe(11);
});

it('names the entry date in tracker captions and snapshots', () => {
  expect(formatPanelDate('2026-03-10')).toBe('Tue, Mar 10, 2026');
  expect(formatSnapshotDate('2026-03-10')).toBe('Mar 10');
  expect(formatSnapshotDate('2026-01-01')).toBe('Jan 1');
  expect(formatSnapshotDate('2025-12-31')).toBe('Dec 31, 2025');
});

it('counts data age from the local today', () => {
  expect(getOldDataWarning('2026-03-10')).toBeNull();
  expect(getOldDataWarning('2026-03-09')?.ageDays).toBe(1);
});

const seedPhase = () =>
  useEnergyMapStore.setState({ phasePlans: [PHASE], weightEntries: [] });

afterEach(() => useEnergyMapStore.setState({ phasePlans: [] }));

it('shows the phase dates and day number on the Logbook card', () => {
  seedPhase();
  render(<LogbookScreen onOpenPhase={vi.fn()} />);

  const card = screen.getByRole('button', { name: /Spring Cut/ });
  expect(card).toHaveTextContent('Mar 6');
  expect(card).toHaveTextContent('Mar 20');
  expect(card).toHaveTextContent('Day 5 of 15');
});

it('shows the phase dates and day number on Phase Detail', () => {
  seedPhase();
  render(
    <PhaseDetailScreen
      phase={PHASE}
      onOpenSheet={vi.fn()}
      onOpenDay={vi.fn()}
    />
  );

  expect(screen.getByText('Day 5 of 15')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Tuesday, Mar 10, today' })
  ).toBeInTheDocument();
});

it.each(['tracker', 'activity'] as const)('labels %s calendar days', (mode) => {
  render(
    <CalendarModal
      mode={mode}
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      onSelectDate={vi.fn()}
      onMonthChange={vi.fn()}
      nutritionData={{}}
      dailySnapshots={{}}
      stepEntries={[]}
      trainingSessions={[]}
      cardioSessions={[]}
      selectedDate={'2026-03-01' as DateKey}
      currentMonth={2}
      currentYear={2026}
    />
  );

  const label = new Date(2026, 2, 5).toLocaleDateString();
  expect(
    screen.getByRole('button', { name: new RegExp(`^Preview ${label}( |$)`) })
  ).toHaveTextContent(/^5/);
});
