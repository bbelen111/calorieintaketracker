/**
 * Geometry of the Cardio card's picture: a recorded route with its elevation,
 * or a running track with one lane a session (pure; Node-tested in
 * tests/utils/cardioScene.test.ts).
 */
import { decodePolyline } from '../sessions/routePolyline.ts';
import type { SessionRoute, SessionTelemetry } from '../../types/sessions.ts';

type XY = readonly [x: number, y: number];

const round = (value: number): number => Math.round(value * 10) / 10;

const toPath = (points: readonly XY[]): string =>
  `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;

/* ---- Route ---- */

export const ROUTE_VIEW = { width: 200, height: 165 } as const;
/** Clear of the text on the left and of the Log button at the top right. */
const ROUTE_BOX = { left: 44, right: 138, top: 24, bottom: 118 };

export interface RouteShape {
  /** One per unpaused stretch. */
  paths: string[];
  start: XY;
  end: XY;
}

/** The route, north up and undistorted, centred in its box. */
export const buildRouteShape = (
  route: SessionRoute | null | undefined
): RouteShape | null => {
  const stretches = (route?.polylines ?? [])
    .map(decodePolyline)
    .filter((points) => points.length >= 2);
  const all = stretches.flat();
  if (all.length === 0) return null;

  const lats = all.map((point) => point.lat);
  const lngs = all.map((point) => point.lng);
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const [west, east] = [Math.min(...lngs), Math.max(...lngs)];
  const lngScale = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const spanX = (east - west) * lngScale;
  const spanY = north - south;
  if (spanX === 0 && spanY === 0) return null;

  const { left, right, top, bottom } = ROUTE_BOX;
  const scale = Math.min(
    spanX > 0 ? (right - left) / spanX : Infinity,
    spanY > 0 ? (bottom - top) / spanY : Infinity
  );
  const offsetX = (left + right - spanX * scale) / 2;
  const offsetY = (top + bottom - spanY * scale) / 2;
  const place = ({ lat, lng }: { lat: number; lng: number }): XY => [
    offsetX + (lng - west) * lngScale * scale,
    offsetY + (north - lat) * scale,
  ];

  return {
    paths: stretches.map((points) => toPath(points.map(place))),
    start: place(all[0]),
    end: place(all[all.length - 1]),
  };
};

/* ---- Elevation ---- */

/** Low enough to stay under the card's last line of text. */
export const ELEVATION_VIEW = { width: 342, height: 20 } as const;
const ELEVATION_COLUMNS = 60;
const MIN_ELEVATION_SAMPLES = 8;
/** Flat ground must look flat, not like magnified GPS noise. */
const MIN_ELEVATION_RANGE_METERS = 25;
const ELEVATION_FLOOR = 0.12;

export interface ElevationShape {
  line: string;
  area: string;
}

export const buildElevationShape = (
  telemetry: SessionTelemetry | null | undefined
): ElevationShape | null => {
  const times = telemetry?.t ?? [];
  const samples = (telemetry?.altitudeM ?? []).flatMap((altitude, index) =>
    altitude != null &&
    Number.isFinite(altitude) &&
    Number.isFinite(times[index])
      ? [[times[index], altitude] as const]
      : []
  );
  if (samples.length < MIN_ELEVATION_SAMPLES) return null;

  const startTime = samples[0][0];
  const duration = samples[samples.length - 1][0] - startTime;
  if (duration <= 0) return null;

  const columns = Array.from({ length: ELEVATION_COLUMNS + 1 }, () => ({
    sum: 0,
    count: 0,
  }));
  samples.forEach(([time, altitude]) => {
    const column =
      columns[Math.round(((time - startTime) / duration) * ELEVATION_COLUMNS)];
    if (!column) return;
    column.sum += altitude;
    column.count += 1;
  });
  const heights = columns.flatMap(({ sum, count }, index) =>
    count > 0 ? [[index, sum / count] as const] : []
  );
  const values = heights.map(([, altitude]) => altitude);
  const lowest = Math.min(...values);
  const range = Math.max(
    Math.max(...values) - lowest,
    MIN_ELEVATION_RANGE_METERS
  );

  const { width, height } = ELEVATION_VIEW;
  // Two units of headroom keep the stroke inside the view.
  const points = heights.map(([index, altitude]): XY => {
    const share =
      ELEVATION_FLOOR + ((altitude - lowest) / range) * (1 - ELEVATION_FLOOR);
    return [(index / ELEVATION_COLUMNS) * width, height - share * (height - 2)];
  });
  const line = toPath(points);
  return { line, area: `${line}L${width} ${height}L0 ${height}Z` };
};

/* ---- Track ---- */

export const TRACK_VIEW = { width: 230, height: 165 } as const;
export const TRACK_TILT = 'rotate(-12 118 89)';
const TRACK_CENTER: XY = [118, 89];
const TRACK_STRAIGHT = 70;
/** Newest session first: the outermost, longest and brightest lane. */
const LANES = [
  { radius: 54, opacity: 1 },
  { radius: 44, opacity: 0.5 },
  { radius: 34, opacity: 0.34 },
  { radius: 24, opacity: 0.22 },
] as const;
export const TRACK_LANES = LANES.length;
/** Just short of closing, so a full lap still has a beginning and an end. */
const FULL_LAP = 0.985;
const SHORTEST_ARC = 0.06;

export interface TrackLane {
  path: string;
  /** Share of the lap that is run; 0 for a lane without a session. */
  share: number;
  opacity: number;
  /** Where the run part ends. */
  end: XY;
}

/** From the start of the home straight, anticlockwise like a real track. */
const buildLanePath = (radius: number): string => {
  const [x, y] = TRACK_CENTER;
  const [left, right] = [x - TRACK_STRAIGHT / 2, x + TRACK_STRAIGHT / 2];
  const [near, far] = [y + radius, y - radius];
  return `M${left} ${near}L${right} ${near}A${radius} ${radius} 0 0 0 ${right} ${far}L${left} ${far}A${radius} ${radius} 0 0 0 ${left} ${near}`;
};

const getLanePoint = (radius: number, share: number): XY => {
  const [x, y] = TRACK_CENTER;
  const half = TRACK_STRAIGHT / 2;
  const bend = Math.PI * radius;
  let rest = share * 2 * (TRACK_STRAIGHT + bend);
  if (rest <= TRACK_STRAIGHT) return [x - half + rest, y + radius];
  rest -= TRACK_STRAIGHT;
  if (rest <= bend) {
    const angle = Math.PI / 2 - rest / radius;
    return [x + half + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  }
  rest -= bend;
  if (rest <= TRACK_STRAIGHT) return [x + half - rest, y - radius];
  rest -= TRACK_STRAIGHT;
  const angle = -Math.PI / 2 - rest / radius;
  return [x - half + radius * Math.cos(angle), y + radius * Math.sin(angle)];
};

/**
 * @param minutes active minutes of the latest sessions, newest first. The
 *   longest of them runs the full lap.
 */
export const buildTrackLanes = (minutes: readonly number[]): TrackLane[] => {
  const shown = LANES.map((_, index) => Math.max(0, minutes[index] || 0));
  const longest = Math.max(...shown);
  return LANES.map(({ radius, opacity }, index) => {
    const share =
      shown[index] > 0
        ? Math.max(SHORTEST_ARC, (shown[index] / longest) * FULL_LAP)
        : 0;
    const [endX, endY] = getLanePoint(radius, share);
    return {
      path: buildLanePath(radius),
      share: Math.round(share * 1000) / 1000,
      opacity,
      end: [round(endX), round(endY)],
    };
  });
};
