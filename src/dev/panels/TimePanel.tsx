import { useState } from 'react';
import { CalendarClock, Pause, Play, RotateCcw } from 'lucide-react';
import {
  freezeDevClock,
  getDevClockState,
  jumpDevClockToDateKey,
  resetDevClock,
  resumeDevClock,
  shiftDevClockDays,
  subscribeDevClock,
} from '../clock.ts';
import { seedSnapshotsForToday } from '../devApply.ts';
import {
  DevButton,
  DevCard,
  DevFeedback,
  DevField,
  DevStat,
  DEV_INPUT_CLASS,
  useDevVersion,
} from '../ui.tsx';
import type { DevFeedbackMessage } from '../ui.tsx';

const DAY_MS = 24 * 60 * 60 * 1000;

const formatOffset = (offsetMs: number) => {
  const numeric = Number(offsetMs) || 0;
  if (numeric === 0) return '0 days';
  const totalHours = numeric / (60 * 60 * 1000);
  const sign = totalHours > 0 ? '+' : '−';
  const absoluteDays = Math.abs(totalHours / 24);
  const dayText =
    absoluteDays >= 1
      ? `${Math.floor(absoluteDays)}d ${Math.round((absoluteDays % 1) * 24)}h`
      : `${Math.abs(totalHours).toFixed(1)}h`;
  return `${sign}${dayText}`;
};

export const TimePanel = () => {
  useDevVersion(subscribeDevClock);
  const clock = getDevClockState();
  const [jumpKey, setJumpKey] = useState<string>(clock.dateKey);
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const handleShift = (days: number) => {
    shiftDevClockDays(days);
    setJumpKey(getDevClockState().dateKey);
    setFeedback({
      tone: 'ok',
      text: `Shifted dev clock ${days > 0 ? '+' : ''}${days} day${Math.abs(days) === 1 ? '' : 's'}. Now ${getDevClockState().dateKey}.`,
    });
  };

  const handleJump = () => {
    const ok = jumpDevClockToDateKey(jumpKey);
    if (!ok) {
      setFeedback({ tone: 'error', text: 'Enter a valid date (YYYY-MM-DD).' });
      return;
    }
    setFeedback({
      tone: 'ok',
      text: `Jumped dev clock to ${getDevClockState().dateKey} (${getDevClockState().timeLabel}).`,
    });
  };

  const handleReset = () => {
    resetDevClock();
    setJumpKey(getDevClockState().dateKey);
    setFeedback({ tone: 'ok', text: 'Dev clock reset to real time.' });
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="Session-only time machine"
        description="Shifts Date.now() and no-arg new Date(). Reloading the page always returns to real time; timers, debounce and native notification schedules still run on real time."
        right={
          clock.isMocked ? (
            <span className="rounded-full border border-accent-amber/40 bg-accent-amber/15 px-2 py-0.5 text-[10px] font-semibold text-accent-amber">
              Mocked clock
            </span>
          ) : (
            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-muted">
              Real time
            </span>
          )
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <DevStat
            label="Dev now"
            value={`${clock.dateKey} ${clock.timeLabel}`}
            tone={clock.isMocked ? 'red' : 'default'}
          />
          <DevStat label="Mode" value={clock.mode} />
          <DevStat
            label="Offset"
            value={clock.mode === 'offset' ? formatOffset(clock.offsetMs) : '—'}
          />
          <DevStat
            label="Real now"
            value={new Date(clock.realMs).toLocaleString()}
          />
          <DevStat
            label="Frozen at"
            value={
              clock.mode === 'frozen'
                ? new Date(clock.frozenAtMs).toLocaleString()
                : '—'
            }
          />
          <DevStat
            label="Elapsed real vs dev"
            value={formatOffset(clock.nowMs - clock.realMs)}
          />
        </div>
      </DevCard>

      <DevCard title="Shift">
        <div className="flex flex-wrap gap-2">
          <DevButton variant="secondary" onClick={() => handleShift(-7)}>
            −7 days
          </DevButton>
          <DevButton variant="secondary" onClick={() => handleShift(-1)}>
            −1 day
          </DevButton>
          <DevButton variant="secondary" onClick={() => handleShift(1)}>
            +1 day
          </DevButton>
          <DevButton variant="secondary" onClick={() => handleShift(7)}>
            +7 days
          </DevButton>
          {clock.mode === 'frozen' ? (
            <DevButton
              variant="primary"
              onClick={() => {
                resumeDevClock();
                setFeedback({
                  tone: 'ok',
                  text: 'Clock resumed from frozen time.',
                });
              }}
            >
              <Play size={14} aria-hidden="true" />
              Resume
            </DevButton>
          ) : (
            <DevButton
              variant="warning"
              onClick={() => {
                freezeDevClock();
                setJumpKey(getDevClockState().dateKey);
                setFeedback({
                  tone: 'ok',
                  text: `Clock frozen at ${getDevClockState().dateKey} ${getDevClockState().timeLabel}.`,
                });
              }}
            >
              <Pause size={14} aria-hidden="true" />
              Freeze
            </DevButton>
          )}
        </div>
      </DevCard>

      <DevCard title="Jump to date">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <DevField label="Date key">
              <input
                type="date"
                value={jumpKey}
                onChange={(event) => setJumpKey(event.target.value)}
                className={DEV_INPUT_CLASS}
              />
            </DevField>
          </div>
          <DevButton variant="primary" onClick={handleJump}>
            <CalendarClock size={14} aria-hidden="true" />
            Jump
          </DevButton>
          <DevButton
            variant="secondary"
            onClick={() => setJumpKey(getDevClockState().dateKey)}
          >
            Use dev date
          </DevButton>
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          Jump sets an offset that keeps the current time of day on the chosen
          local calendar date.
        </p>
      </DevCard>

      <DevCard title="Snapshots & reset">
        <div className="flex flex-wrap gap-2">
          <DevButton
            variant="secondary"
            onClick={() => {
              const result = seedSnapshotsForToday();
              setFeedback({
                tone: 'ok',
                text: `Seeded/refreshed snapshot for ${result.dateKey}.`,
              });
            }}
          >
            Seed snapshot for dev-today
          </DevButton>
          <DevButton
            variant="danger"
            disabled={!clock.isMocked}
            onClick={handleReset}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset to real time
          </DevButton>
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          The store re-checks the day key on its next write; after a large jump,
          rebuild snapshots from Storage or use this button for today&apos;s
          snapshot. Notifications scheduled natively still fire on real time.
          {Math.abs(clock.nowMs - clock.realMs) >= DAY_MS
            ? ' Multi-day offset active.'
            : ''}
        </p>
        <DevFeedback feedback={feedback} />
      </DevCard>
    </div>
  );
};
