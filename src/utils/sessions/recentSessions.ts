import { normalizeDateKey } from '../data/dateKeys.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { SessionBase } from '../../types/sessions.ts';

export interface RecentSession<S extends SessionBase> {
  session: S;
  dateKey: DateKey;
}

/**
 * The newest sessions first: by day, then start time, then the order they were
 * logged in. Sessions without a valid date are left out.
 */
export const getRecentSessions = <S extends SessionBase>(
  sessions: readonly S[],
  count: number
): RecentSession<S>[] =>
  sessions
    .flatMap((session, index) => {
      const dateKey = normalizeDateKey(session?.date);
      return dateKey ? [{ session, dateKey, index }] : [];
    })
    .sort(
      (left, right) =>
        right.dateKey.localeCompare(left.dateKey) ||
        compareStart(left.session, right.session) ||
        right.index - left.index
    )
    .slice(0, count)
    .map(({ session, dateKey }) => ({ session, dateKey }));

/** Only decides when both start times are known. */
const compareStart = (left: SessionBase, right: SessionBase): number => {
  const [leftStart, rightStart] = [
    Number(left.startedAt),
    Number(right.startedAt),
  ];
  return leftStart > 0 && rightStart > 0 ? rightStart - leftStart : 0;
};
