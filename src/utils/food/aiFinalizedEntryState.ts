import {
  getFallbackReasonChipLabel as resolveCanonicalFallbackReasonLabel,
  getLookupDecisionReasonChipLabel as resolveCanonicalDecisionReasonLabel,
  getLookupStatusChipLabel as resolveCanonicalLookupStatusLabel,
} from '../../services/foodLookupReasons.ts';
import type { AiFoodEntry, AiLookupMeta } from '../../types/ai.ts';

export interface EntryBadge {
  label: string;
  className: string;
}

interface FinalizedEntry {
  entry?: Partial<AiFoodEntry> | null;
  lookupMeta?: AiLookupMeta | null;
}

const PRIMARY_BADGE_BY_SOURCE: Readonly<Record<string, EntryBadge>> =
  Object.freeze({
    local: {
      label: 'Verified match',
      className: 'bg-accent-green/20 text-accent-green',
    },
    cloud: {
      label: 'Verified match',
      className: 'bg-accent-green/20 text-accent-green',
    },
    ai_web_search: {
      label: 'Estimated from web',
      className: 'bg-accent-amber/20 text-accent-amber',
    },
    estimate: {
      label: 'AI estimate',
      className: 'bg-accent-slate/20 text-accent-slate',
    },
  });

const WARNING_PRIMARY_BADGE = Object.freeze({
  label: 'Needs review',
  className: 'bg-accent-red/20 text-accent-red',
});

const getPrimaryBadgeForSource = (source: string): EntryBadge =>
  PRIMARY_BADGE_BY_SOURCE[source] || PRIMARY_BADGE_BY_SOURCE.estimate;

export const getFinalizedSourceBadge = (source: string): EntryBadge =>
  getPrimaryBadgeForSource(source);

export const getFallbackReasonChipLabel = (
  reasonCode: string | null | undefined
) => resolveCanonicalFallbackReasonLabel(reasonCode);

export const getLookupStatusChipLabel = (status: string | null | undefined) =>
  resolveCanonicalLookupStatusLabel(status);

export const getLookupDecisionReasonChipLabel = (
  reasonCode: string | null | undefined
) => resolveCanonicalDecisionReasonLabel(reasonCode);

export const resolveFinalizedEntryPrimaryBadge = ({
  entry = null,
  lookupMeta = null,
}: FinalizedEntry = {}): EntryBadge => {
  if (entry?.nutritionIntegrityIssue) {
    return WARNING_PRIMARY_BADGE;
  }

  if (lookupMeta?.acceptedFromHistory) {
    return {
      label: 'Reused match',
      className: 'bg-accent-blue/15 text-accent-blue',
    };
  }

  if (lookupMeta?.verificationFallbackUsed) {
    return PRIMARY_BADGE_BY_SOURCE.estimate;
  }

  const source =
    String(
      lookupMeta?.usedSource ||
        entry?.aiLookupSource ||
        entry?.source ||
        'estimate'
    )
      .trim()
      .toLowerCase() || 'estimate';
  return getPrimaryBadgeForSource(source);
};

export const buildFinalizedEntryCardState = ({
  entry = null,
  lookupMeta = null,
  primaryLookupReasonCode = null,
}: FinalizedEntry & { primaryLookupReasonCode?: string | null } = {}) => {
  return {
    primaryBadge: resolveFinalizedEntryPrimaryBadge({
      entry,
      lookupMeta,
    }),
    detailsSummary: {
      fallbackReason: getFallbackReasonChipLabel(primaryLookupReasonCode),
      lookupStatus: getLookupStatusChipLabel(lookupMeta?.status),
      decisionReason: getLookupDecisionReasonChipLabel(
        lookupMeta?.decisionReason
      ),
      confidenceLabel: String(
        lookupMeta?.matchConfidence || entry?.confidence || ''
      )
        .trim()
        .toLowerCase(),
    },
  };
};
