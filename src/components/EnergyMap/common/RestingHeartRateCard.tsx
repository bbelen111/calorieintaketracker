import { memo, useMemo } from 'react';
import { ChevronRight, Watch } from 'lucide-react';
import { HeartRateIcon } from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../utils/data/dateKeys.ts';
import {
  getRestingHrSeries,
  resolveRestingHrTrendFamily,
} from '../../../utils/measurements/heartRate.ts';
import {
  calculateRestingHrTrend,
  resolveHeartRateZones,
} from '../../../utils/calculations/heartRate.ts';
import {
  describeRestingHrMethod,
  formatSignedBpm,
} from '../../../utils/formatting/heartRate.ts';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../constants/health/healthSources.ts';
import {
  connectHeartRateSync,
  useHeartRateSyncState,
} from '../../../services/heartRateSync.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { InsightHeadline } from './InsightHeadline.tsx';
import { CardStatMetric, CardStatSplit } from './CardStatSplit.tsx';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';

const LATEST_LOOKBACK_DAYS = 28;

/**
 * Insights card: resting heart rate (7-day baseline) as the headline, the
 * latest reading and how it was obtained, max HR and the Zone 2 band as an
 * unboxed vertically divided stat split, and the 28-day change in the footer
 * (uncoloured — a lower resting HR is not automatically good news). Same card
 * grammar as the Adaptive Thermogenesis and Rolling Energy Balance cards. Opens
 * the HR tracker (the empty state too, where readings are logged); the empty
 * state also offers a watch connection.
 */
export const RestingHeartRateCard = memo(function RestingHeartRateCard({
  onOpen,
}: {
  onOpen?: () => void;
}) {
  const { heartRateEntries, heartRateProfile } = useEnergyMapStore(
    (state) => ({
      heartRateEntries: state.heartRateEntries ?? [],
      heartRateProfile: state.heartRateProfile,
    }),
    shallow
  );
  const sync = useHeartRateSyncState();
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.INSIGHTS_RESTING_HR
  );
  const todayKey = getTodayDateKey();
  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };

  // Newest reading inside the window, from ONE method family (measured and
  // estimated readings never mix).
  const latest = useMemo(() => {
    const windowKeys = getWindowDateKeys(todayKey, LATEST_LOOKBACK_DAYS);
    const family = resolveRestingHrTrendFamily(heartRateEntries, {
      startDateKey: windowKeys[0],
      endDateKey: todayKey,
    });
    if (!family) {
      return null;
    }
    const series = getRestingHrSeries(heartRateEntries, { family }).filter(
      (entry) => entry.date >= windowKeys[0] && entry.date <= todayKey
    );
    return series[series.length - 1] ?? null;
  }, [heartRateEntries, todayKey]);

  const trend = useMemo(
    () => calculateRestingHrTrend(heartRateEntries, todayKey),
    [heartRateEntries, todayKey]
  );
  const zone2 = useMemo(
    () => resolveHeartRateZones(heartRateProfile)?.zones?.[1] ?? null,
    [heartRateProfile]
  );

  const baseline = heartRateProfile?.restingHr ?? null;
  const hasData = baseline != null || latest != null;
  const canConnect =
    sync.status === HealthConnectStatus.DISCONNECTED ||
    sync.status === HealthConnectStatus.ERROR;

  const subtitle = hasData
    ? `${baseline != null ? '7-day average' : 'Latest'}${
        latest
          ? ` · ${latest.date === todayKey ? 'today' : 'last'} ${
              latest.restingHr
            } (${describeRestingHrMethod(latest.restingHrMethod)})`
          : ''
      }`
    : 'Not tracked yet';

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-lg p-5 md:p-6">
      {hasData ? (
        <button
          type="button"
          onClick={handleOpen}
          className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <HeartRateIcon className="text-accent-blue" size={30} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-foreground">
                Resting Heart Rate
              </h2>
              <p className="text-muted text-sm leading-snug">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center justify-end">
              <InsightHeadline
                testId="resting-hr-headline"
                value={baseline ?? latest?.restingHr ?? '—'}
                unit="bpm"
              />
              <CardHintAnchor
                show={hintSeen}
                hintKey={CARD_HINT_KEYS.INSIGHTS_RESTING_HR}
              />
            </div>
          </div>

          <CardStatSplit
            className="mt-4"
            left={
              <CardStatMetric
                label="Max HR"
                value={
                  heartRateProfile?.maxHr != null ? heartRateProfile.maxHr : '—'
                }
                unit={heartRateProfile?.maxHr != null ? 'bpm' : null}
                valueClass={
                  heartRateProfile?.maxHr != null
                    ? 'text-foreground'
                    : 'text-muted/70'
                }
              />
            }
            right={
              <CardStatMetric
                label="Zone 2"
                value={zone2 ? `${zone2.lowerBpm}–${zone2.upperBpm}` : '—'}
                unit={zone2 ? 'bpm' : null}
                valueClass={zone2 ? 'text-foreground' : 'text-muted/70'}
              />
            }
          />

          <CardHintFooter
            show={!hintSeen}
            hintKey={CARD_HINT_KEYS.INSIGHTS_RESTING_HR}
            className="flex items-center justify-between pt-3.5"
          >
            <span className="text-xs text-accent-blue/80">
              {trend
                ? `${formatSignedBpm(trend.deltaBpm)} over 28 days — tap for details`
                : 'Trend after 7 readings — tap for details'}
            </span>
            <ChevronRight size={16} className="text-muted" />
          </CardHintFooter>
        </button>
      ) : (
        <div>
          <button
            type="button"
            onClick={handleOpen}
            className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
          >
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1">
                <HeartRateIcon className="text-accent-blue" size={30} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold text-foreground">
                  Resting Heart Rate
                </h2>
                <p className="text-muted text-sm leading-snug">{subtitle}</p>
              </div>
              <span className="flex shrink-0 items-center justify-end">
                <CardHintAnchor
                  show={hintSeen}
                  hintKey={CARD_HINT_KEYS.INSIGHTS_RESTING_HR}
                />
              </span>
            </div>
            <p className="mt-3 text-muted text-sm">
              Track your resting heart rate to unlock personal training zones
              and sharper after-burn (EPOC) estimates.
            </p>
            <CardHintFooter
              show={!hintSeen}
              hintKey={CARD_HINT_KEYS.INSIGHTS_RESTING_HR}
              className="flex items-center justify-between pt-3"
            >
              <span className="text-xs text-accent-blue/80">
                Tap to open the tracker
              </span>
              <ChevronRight size={16} className="text-muted" />
            </CardHintFooter>
          </button>
          {(canConnect || sync.status === HealthConnectStatus.CONNECTING) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {canConnect && (
                <button
                  type="button"
                  onClick={() => connectHeartRateSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-surface-highlight px-3 py-2 text-sm font-medium text-foreground focus-ring pressable-inline"
                >
                  <Watch size={16} /> Connect {getHealthSourceName()}
                </button>
              )}
              {sync.status === HealthConnectStatus.CONNECTING && (
                <span className="self-center text-xs text-muted">
                  Connecting…
                </span>
              )}
            </div>
          )}
          {sync.error && (
            <p className="mt-2 text-xs text-accent-orange">{sync.error}</p>
          )}
        </div>
      )}
    </div>
  );
});
