import type { GeoPoint, SessionRoute } from '../../types/sessions.ts';
import type { Untrusted } from '../../types/primitives.ts';

/**
 * GPS routes as Google Encoded Polylines, one string per unpaused segment
 * (pure; Node-tested in tests/utils/routePolyline.test.ts).
 */
const PRECISION = 1e5;
const MAX_ROUTE_POINTS = 1000;
const TOLERANCE_METERS = 2;
const METERS_PER_DEGREE = 111_320;

const isCoordinate = (point: Untrusted<GeoPoint>): point is GeoPoint =>
  Number.isFinite(point?.lat) &&
  Number.isFinite(point?.lng) &&
  Math.abs(point.lat) <= 90 &&
  Math.abs(point.lng) <= 180;

const encodeNumber = (value: number): string => {
  let rest = value < 0 ? ~(value << 1) : value << 1;
  let text = '';
  while (rest >= 0x20) {
    text += String.fromCharCode((0x20 | (rest & 0x1f)) + 63);
    rest >>= 5;
  }
  return text + String.fromCharCode(rest + 63);
};

export const encodePolyline = (points: GeoPoint[]): string => {
  let previousLat = 0;
  let previousLng = 0;
  return points
    .map((point) => {
      const lat = Math.round(point.lat * PRECISION);
      const lng = Math.round(point.lng * PRECISION);
      const text =
        encodeNumber(lat - previousLat) + encodeNumber(lng - previousLng);
      previousLat = lat;
      previousLng = lng;
      return text;
    })
    .join('');
};

export const decodePolyline = (text: string): GeoPoint[] => {
  const points: GeoPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const readNumber = () => {
    let shift = 0;
    let value = 0;
    let byte;
    do {
      byte = text.charCodeAt(index) - 63;
      index += 1;
      value |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (index < text.length) {
    lat += readNumber();
    lng += readNumber();
    points.push({ lat: lat / PRECISION, lng: lng / PRECISION });
  }
  return points;
};

/** Metres from `point` to the segment `start`-`end` on a local flat map. */
const distanceToSegment = (
  point: GeoPoint,
  start: GeoPoint,
  end: GeoPoint
): number => {
  const lngScale = METERS_PER_DEGREE * Math.cos((start.lat * Math.PI) / 180);
  const px = (point.lng - start.lng) * lngScale;
  const py = (point.lat - start.lat) * METERS_PER_DEGREE;
  const dx = (end.lng - start.lng) * lngScale;
  const dy = (end.lat - start.lat) * METERS_PER_DEGREE;
  const lengthSquared = dx * dx + dy * dy;
  const along =
    lengthSquared > 0
      ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared))
      : 0;
  return Math.hypot(px - along * dx, py - along * dy);
};

/**
 * Douglas-Peucker: how far each point it keeps sticks out from the line drawn
 * without it, 0 for a dropped point. The ends are always kept. Uses its own
 * stack, so a long route cannot overflow.
 */
const rankPoints = (points: GeoPoint[]): number[] => {
  const ranks = new Array<number>(points.length).fill(0);
  ranks[0] = Infinity;
  ranks[points.length - 1] = Infinity;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let farthest = -1;
    let farthestDistance = TOLERANCE_METERS;
    for (let index = first + 1; index < last; index += 1) {
      const distance = distanceToSegment(
        points[index],
        points[first],
        points[last]
      );
      if (distance > farthestDistance) {
        farthest = index;
        farthestDistance = distance;
      }
    }
    if (farthest > 0) {
      ranks[farthest] = farthestDistance;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return ranks;
};

/**
 * Compacts raw GPS segments for storage.
 *
 * @param {Array<Array<{ lat: number, lng: number }>>} segments one per
 *   unpaused stretch, in order.
 * @returns {{ polylines: string[], bounds: object, source: string } | null}
 */
export const buildStoredRoute = (
  segments: Untrusted<GeoPoint>[][] | null | undefined,
  source?: string
): SessionRoute | null => {
  const usable = (segments ?? [])
    .map((segment) => segment.filter(isCoordinate))
    .filter((segment) => segment.length >= 2);
  if (usable.length === 0) {
    return null;
  }

  const ranks = usable.map(rankPoints);
  // Over the cap, only the points that shape the route most stay.
  const cutoff =
    ranks
      .flat()
      .filter((rank) => rank > 0)
      .sort((left, right) => right - left)[MAX_ROUTE_POINTS] ?? 0;
  const simplified = usable.map((segment, index) =>
    segment.filter((_, point) => {
      const rank = ranks[index][point];
      return rank > cutoff || rank === Infinity;
    })
  );

  const bounds = {
    minLat: Infinity,
    maxLat: -Infinity,
    minLng: Infinity,
    maxLng: -Infinity,
  };
  usable.flat().forEach(({ lat, lng }) => {
    bounds.minLat = Math.min(bounds.minLat, lat);
    bounds.maxLat = Math.max(bounds.maxLat, lat);
    bounds.minLng = Math.min(bounds.minLng, lng);
    bounds.maxLng = Math.max(bounds.maxLng, lng);
  });
  return { polylines: simplified.map(encodePolyline), bounds, source };
};
