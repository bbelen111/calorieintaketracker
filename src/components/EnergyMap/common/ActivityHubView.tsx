import { memo, useMemo, useState } from 'react';
import {
  Calendar,
  Edit3,
  HeartPulse,
  Info,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { useUnits } from '../../../hooks/useUnits.ts';
import { isHeartRateTrackingEnabled } from '../../../constants/health/heartRate.ts';
import {
  getHeartRateZone,
  resolveHeartRateZones,
} from '../../../utils/calculations/heartRate.ts';
import { formatPanelDate } from '../../../utils/visuals/trackerHelpers.tsx';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { HeartRateSourceGlyph } from './HeartRateBadges.tsx';
import type { LucideIcon } from 'lucide-react';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';
import type {
  HeartRateProfile,
  HeartRateZoneModel,
} from '../../../utils/calculations/heartRate.ts';
import type { EntityId } from '../../../types/primitives.ts';
import type { Session, TrainingSession } from '../../../types/sessions.ts';
import type { UserDataInput } from '../../../types/userData.ts';

/** One logged session with its label and burn worked out. */
export interface HubSessionItem {
  session: Session & Pick<Partial<TrainingSession>, 'rpe'>;
  label: string;
  durationMinutes: number;
  calories: number;
  epocCalories: number;
  isMissingType: boolean;
}

interface SessionRowProps {
  item: HubSessionItem;
  units: UnitFormatter;
  epocEnabled: boolean;
  hrTrackingEnabled: boolean;
  heartRateZoneModel: HeartRateZoneModel | null;
  missingTypeWarning?: string;
  onEdit?: (id: EntityId) => void;
  onRemove?: (id: EntityId) => void;
}

interface ActivityHubViewProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  iconClass: string;
  infoLabel?: string;
  addButtonLabel: string;
  emptyTitle: string;
  emptyDescription: string;
  missingTypeWarning?: string;
  /** Items worked out by the caller... */
  items?: HubSessionItem[];
  /** ...or raw sessions, resolved only for the days on screen. */
  sessions?: Session[];
  resolveSessionItem?(session: Session): HubSessionItem;
  userData?: UserDataInput;
  heartRateProfile?: HeartRateProfile | null;
  onOpenInfo?: () => void;
  onAddSession: () => void;
  onEditSession?: (id: EntityId) => void;
  onRemoveSession?: (id: EntityId) => void;
  onOpenLiveHeartRate?: (() => void) | null;
  onOpenFavourites?: () => void;
  onOpenCalendar?: (() => void) | null;
  calendarLabel?: string;
}

const INITIAL_HISTORY_DAYS = 7;

const toDateKey = (value: unknown) => {
  if (value == null) return null;
  const normalized = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : null;
};

const SessionRow = memo(function SessionRow({
  item,
  units,
  epocEnabled,
  hrTrackingEnabled,
  heartRateZoneModel,
  missingTypeWarning,
  onEdit,
  onRemove,
}: SessionRowProps) {
  const effortType = item.session?.effortType ?? 'intensity';
  const heartRate = Number(item.session?.averageHeartRate);
  const hasHeartRate = Number.isFinite(heartRate) && heartRate > 0;
  const intensityLabel = item.session?.intensity
    ? `${item.session.intensity.charAt(0).toUpperCase()}${item.session.intensity.slice(1)}`
    : 'Moderate';
  const effortDisplay =
    effortType === 'heartRate'
      ? hasHeartRate
        ? `${heartRate} bpm`
        : 'N/A bpm'
      : item.session?.rpe != null
        ? `RPE ${item.session.rpe}`
        : intensityLabel;

  const hrZone =
    hrTrackingEnabled && effortType === 'heartRate'
      ? getHeartRateZone(item.session?.averageHeartRate, heartRateZoneModel)
      : null;

  return (
    <div className="bg-surface-highlight/50 rounded-lg p-4 border border-border/50 flex justify-between items-start gap-4 shadow-lg shadow-background/20">
      <div className="min-w-0">
        <p className="text-foreground font-semibold truncate">{item.label}</p>
        {item.session?.title && (
          <p className="text-foreground/80 text-sm truncate">
            {item.session.title}
          </p>
        )}
        <p className="text-muted text-sm">
          <span className="text-foreground/70">{item.durationMinutes} min</span>
          {' • '}
          {effortDisplay}
          {hrTrackingEnabled && effortType === 'heartRate' && (
            <>
              {hrZone && ` · Z${hrZone.index}`}
              <HeartRateSourceGlyph
                source={item.session?.heartRateSource}
                className="inline ml-1 align-[-1px]"
              />
            </>
          )}
          {' • '}
          <span className="text-foreground/70">
            ~{units.energy.value(item.calories, { grouping: false })}{' '}
            {units.energy.unit}
          </span>
          {epocEnabled && (
            <>
              {' + '}
              <span className="text-foreground/70">
                ~{units.energy.value(item.epocCalories, { grouping: false })}{' '}
                EPOC
              </span>
            </>
          )}
        </p>
        {item.isMissingType && (
          <p className="text-accent-amber text-xs mt-1">{missingTypeWarning}</p>
        )}
      </div>

      <div className="flex items-end gap-5 pt-1 shrink-0">
        <button
          type="button"
          onClick={() => onEdit?.(item.session.id)}
          aria-label={`Edit ${item.label}`}
          className="text-foreground/80 transition-all active:scale-95 pressable-inline focus-ring md:hover:text-foreground md:hover:scale-110"
        >
          <Edit3 size={20} />
        </button>
        <button
          type="button"
          onClick={() => onRemove?.(item.session.id)}
          aria-label={`Delete ${item.label}`}
          className="text-accent-red transition-all active:scale-95 pressable-inline focus-ring md:hover:text-accent-red md:hover:scale-110"
        >
          <Trash2 size={20} />
        </button>
      </div>
    </div>
  );
});

/**
 * Shared in-tab drill-down layout for WorkoutHubScreen and CardioHubScreen
 * (mirrors Logbook <-> PhaseDetailScreen in-place navigation).
 */
export const ActivityHubView = memo(function ActivityHubView({
  title,
  subtitle,
  icon: Icon,
  iconClass,
  infoLabel,
  addButtonLabel,
  emptyTitle,
  emptyDescription,
  missingTypeWarning,
  items,
  sessions,
  resolveSessionItem,
  userData,
  heartRateProfile,
  onOpenInfo,
  onAddSession,
  onEditSession,
  onRemoveSession,
  onOpenLiveHeartRate,
  onOpenFavourites,
  onOpenCalendar,
  calendarLabel = 'Open activity calendar',
}: ActivityHubViewProps) {
  const units = useUnits();
  const [showAllHistory, setShowAllHistory] = useState(false);
  const todayDateKey = getTodayDateKey();
  const epocEnabled = userData?.epocEnabled ?? true;
  const hrTrackingEnabled = isHeartRateTrackingEnabled(userData);
  const heartRateZoneModel = useMemo(
    () => resolveHeartRateZones(heartRateProfile),
    [heartRateProfile]
  );

  const usesLazyResolution =
    Array.isArray(sessions) && typeof resolveSessionItem === 'function';

  const { todayEntries, historyGroups } = useMemo(() => {
    const today: (Session | HubSessionItem)[] = [];
    const pastByDate = new Map<string, (Session | HubSessionItem)[]>();

    if (usesLazyResolution) {
      for (const session of sessions) {
        const dateKey = toDateKey(session?.date);
        if (dateKey === todayDateKey) {
          today.push(session);
        } else if (dateKey) {
          let group = pastByDate.get(dateKey);
          if (!group) {
            group = [];
            pastByDate.set(dateKey, group);
          }
          group.push(session);
        }
      }
    } else if (Array.isArray(items)) {
      for (const item of items) {
        const dateKey = toDateKey(item.session?.date);
        if (dateKey === todayDateKey) {
          today.push(item);
        } else if (dateKey) {
          let group = pastByDate.get(dateKey);
          if (!group) {
            group = [];
            pastByDate.set(dateKey, group);
          }
          group.push(item);
        }
      }
    }

    const sortedDates = [...pastByDate.keys()].sort((a, b) =>
      b.localeCompare(a)
    );
    return {
      todayEntries: today,
      historyGroups: sortedDates.map((dateKey) => ({
        dateKey,
        label: formatPanelDate(dateKey),
        entries: pastByDate.get(dateKey)!,
      })),
    };
  }, [items, sessions, todayDateKey, usesLazyResolution]);

  const todayItems = useMemo(
    () =>
      usesLazyResolution
        ? (todayEntries as Session[]).map(resolveSessionItem!)
        : (todayEntries as HubSessionItem[]),
    [resolveSessionItem, todayEntries, usesLazyResolution]
  );

  const visibleHistoryGroups = useMemo(() => {
    const sliced = showAllHistory
      ? historyGroups
      : historyGroups.slice(0, INITIAL_HISTORY_DAYS);

    if (!usesLazyResolution) {
      return sliced.map((group) => ({
        dateKey: group.dateKey,
        label: group.label,
        items: group.entries as HubSessionItem[],
      }));
    }

    return sliced.map((group) => ({
      dateKey: group.dateKey,
      label: group.label,
      items: (group.entries as Session[]).map(resolveSessionItem!),
    }));
  }, [historyGroups, resolveSessionItem, showAllHistory, usesLazyResolution]);

  return (
    <div className="space-y-5">
      {/* Header card */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Icon
              className={`${iconClass} shrink-0`}
              size={28}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2 className="text-xl md:text-2xl font-bold text-foreground leading-tight">
                {title}
              </h2>
              <p className="text-muted text-sm">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenCalendar && (
              <button
                type="button"
                onClick={onOpenCalendar}
                aria-label={calendarLabel}
                title={calendarLabel}
                className="p-2 rounded-lg border border-border/60 bg-surface-highlight/40 text-muted transition-colors pressable-inline focus-ring md:hover:text-foreground md:hover:bg-surface-highlight"
              >
                <Calendar size={18} aria-hidden="true" />
              </button>
            )}
            {onOpenInfo && (
              <button
                type="button"
                onClick={onOpenInfo}
                aria-label={infoLabel}
                className="p-2 rounded-lg border border-border/60 bg-surface-highlight/40 text-muted transition-colors pressable-inline focus-ring md:hover:text-foreground md:hover:bg-surface-highlight"
              >
                <Info size={18} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onAddSession}
              className="bg-primary text-primary-foreground px-4 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
            >
              <Plus size={18} aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>

        {/* Quick actions strip */}
        <div className="mt-4 pt-4 border-t border-border/60 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onAddSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
          >
            <Plus size={14} aria-hidden="true" />
            Log Session
          </button>
          {hrTrackingEnabled && onOpenLiveHeartRate && (
            <button
              type="button"
              onClick={onOpenLiveHeartRate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent-red/30 bg-accent-red/10 px-3 py-2 text-xs font-semibold text-accent-red transition-colors pressable-inline focus-ring md:hover:bg-accent-red/20"
            >
              <HeartPulse size={14} aria-hidden="true" />
              Live HR
            </button>
          )}
          {onOpenFavourites && (
            <button
              type="button"
              onClick={onOpenFavourites}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
            >
              <Star
                size={14}
                className="text-accent-amber"
                aria-hidden="true"
              />
              Favourites
            </button>
          )}
        </div>
      </div>

      {/* Today's sessions */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-lg font-bold text-foreground">
            Today&apos;s Sessions
          </h2>
          {todayItems.length > 0 && (
            <span className="text-xs font-semibold text-muted tabular-nums">
              {todayItems.length} logged
            </span>
          )}
        </div>

        {todayItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {todayItems.map((item) => (
              <SessionRow
                key={item.session.id}
                item={item}
                units={units}
                epocEnabled={epocEnabled}
                hrTrackingEnabled={hrTrackingEnabled}
                heartRateZoneModel={heartRateZoneModel}
                missingTypeWarning={missingTypeWarning}
                onEdit={onEditSession}
                onRemove={onRemoveSession}
              />
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={onAddSession}
            className="w-full flex items-center justify-between p-4 rounded-xl border border-dashed border-border bg-surface-highlight/30 text-left transition-all group pressable-card focus-ring md:hover:bg-surface-highlight/50"
          >
            <div>
              <p className="text-base font-bold text-foreground">
                {emptyTitle}
              </p>
              <p className="text-muted text-sm mt-0.5">{emptyDescription}</p>
            </div>
            <Plus
              className="text-muted md:group-hover:text-primary transition-colors shrink-0"
              size={22}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* Recent history */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-lg font-bold text-foreground">Recent History</h2>
          {historyGroups.length > 0 && (
            <span className="text-xs text-muted tabular-nums">
              {historyGroups.length}{' '}
              {historyGroups.length === 1 ? 'day' : 'days'}
            </span>
          )}
        </div>

        {historyGroups.length === 0 ? (
          <p className="text-muted text-sm">
            Past sessions will appear here grouped by date.
          </p>
        ) : (
          <div className="space-y-4">
            {visibleHistoryGroups.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {group.label}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {group.items.map((item) => (
                    <SessionRow
                      key={item.session.id}
                      item={item}
                      units={units}
                      epocEnabled={epocEnabled}
                      hrTrackingEnabled={hrTrackingEnabled}
                      heartRateZoneModel={heartRateZoneModel}
                      missingTypeWarning={missingTypeWarning}
                      onEdit={onEditSession}
                      onRemove={onRemoveSession}
                    />
                  ))}
                </div>
              </div>
            ))}

            {historyGroups.length > INITIAL_HISTORY_DAYS && (
              <button
                type="button"
                onClick={() => setShowAllHistory((prev) => !prev)}
                className="w-full rounded-xl border border-border bg-surface-highlight/40 py-2.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
              >
                {showAllHistory
                  ? 'Show recent days'
                  : `Show all ${historyGroups.length} days`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
