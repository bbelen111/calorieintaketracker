/**
 * GPX and TCX workouts (pure; Node-tested in
 * tests/utils/imports/files/parseTrack.test.ts).
 */
import { EMPTY_ACTIVITY_DETAILS } from './fileActivity.ts';
import { findElements, findNumber, findText, getAttribute } from './xmlText.ts';
import { findWorkoutType } from './fileWorkout.ts';
import type { TelemetrySample, TimeWindow } from '../../../types/sessions.ts';
import type { FileActivity } from './fileActivity.ts';

interface TrackPoint {
  timeMs: number;
  lat: number | null;
  lng: number | null;
  altitude: number | null;
  heartRate: number | null;
  speed: number | null;
  power: number | null;
}

const EARTH_RADIUS_METERS = 6_371_000;
/** Shorter gaps between two tracks are the recording interval. */
const MIN_PAUSE_MS = 2000;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

const getDistanceMeters = (a: TrackPoint, b: TrackPoint): number => {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) {
    return 0;
  }
  const halfLat = Math.sin(toRadians(b.lat - a.lat) / 2);
  const halfLng = Math.sin(toRadians(b.lng - a.lng) / 2);
  const h =
    halfLat ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * halfLng ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** The time between two tracks of a workout is a pause. */
const findPauses = (tracks: readonly TrackPoint[][]): TimeWindow[] =>
  tracks.slice(1).flatMap((track, index) => {
    const startMs = tracks[index]?.at(-1)?.timeMs;
    const endMs = track[0]?.timeMs;
    return startMs !== undefined &&
      endMs !== undefined &&
      endMs - startMs > MIN_PAUSE_MS
      ? [{ startMs, endMs }]
      : [];
  });

const getChannel = (
  points: readonly TrackPoint[],
  key: 'heartRate' | 'speed' | 'power'
): TelemetrySample[] =>
  points.flatMap((point): TelemetrySample[] => {
    const value = point[key];
    return value === null ? [] : [[point.timeMs, value]];
  });

const getRecording = (tracks: readonly TrackPoint[][]) => {
  const points = tracks.flat();
  return {
    pauses: findPauses(tracks),
    heartRate: getChannel(points, 'heartRate'),
    speed: getChannel(points, 'speed'),
    power: getChannel(points, 'power'),
    route: points.flatMap(({ timeMs, lat, lng, altitude }) =>
      lat === null || lng === null ? [] : [{ timeMs, lat, lng, altitude }]
    ),
  };
};

/** "Trail Running" -> its health-store type, else the file's own word. */
const toWorkoutType = (name: string | null): string =>
  // Older Strava files hold a number of Strava's own.
  name && !/^\d+$/.test(name) ? (findWorkoutType(name) ?? name) : 'other';

const readTime = (text: string | null): number => Date.parse(text ?? '');

const toNumber = (text: string | null): number | null => {
  const value = Number(text);
  return text && Number.isFinite(value) ? value : null;
};

/** Tracks without times are planned routes, not workouts. */
export const parseGpx = (xml: string): FileActivity[] =>
  findElements(xml, 'trk').flatMap(({ body }): FileActivity[] => {
    const tracks = findElements(body, 'trkseg')
      .map((segment) =>
        findElements(segment.body, 'trkpt')
          .map(({ attributes, body: point }): TrackPoint => ({
            timeMs: readTime(findText(point, 'time')),
            lat: toNumber(getAttribute(attributes, 'lat')),
            lng: toNumber(getAttribute(attributes, 'lon')),
            altitude: findNumber(point, 'ele'),
            heartRate: findNumber(point, 'hr'),
            speed: findNumber(point, 'speed'),
            power: findNumber(point, 'power'),
          }))
          .filter(({ timeMs }) => Number.isFinite(timeMs))
      )
      .filter((track) => track.length > 0);
    const startMs = tracks[0]?.[0]?.timeMs;
    const endMs = tracks.at(-1)?.at(-1)?.timeMs;
    if (startMs === undefined || endMs === undefined || endMs <= startMs) {
      return [];
    }
    // A point can have a name too, which is not the name of the workout.
    const head = body.split(/<(?:[\w.-]+:)?trkseg/)[0] ?? '';
    return [
      {
        ...EMPTY_ACTIVITY_DETAILS,
        ...getRecording(tracks),
        startMs,
        endMs,
        workoutType: toWorkoutType(findText(head, 'type')),
        title: findText(head, 'name'),
        notes: findText(head, 'desc'),
        durationSeconds: null,
        calories: null,
        // The format has no total; it has to come from the points.
        distanceMeters:
          tracks.reduce(
            (total, track) =>
              total +
              track.reduce((sum, point, index) => {
                const previous = track[index - 1];
                return previous
                  ? sum + getDistanceMeters(previous, point)
                  : sum;
              }, 0),
            0
          ) || null,
      },
    ];
  });

const sumOf = (values: readonly (number | null)[]): number | null =>
  values.some((value) => value !== null)
    ? values.reduce<number>((total, value) => total + (value ?? 0), 0)
    : null;

export const parseTcx = (xml: string): FileActivity[] =>
  findElements(xml, 'Activity').flatMap(
    ({ attributes, body }): FileActivity[] => {
      const laps = findElements(body, 'Lap').map((lap) => {
        const startMs = readTime(getAttribute(lap.attributes, 'StartTime'));
        // Totals stand before the first track; points repeat their names.
        const totals = lap.body.split(/<(?:[\w.-]+:)?Track[\s>]/)[0] ?? '';
        const tracks = findElements(lap.body, 'Track')
          .map((track) =>
            findElements(track.body, 'Trackpoint')
              .map(({ body: point }): TrackPoint => {
                const heartRate = findElements(point, 'HeartRateBpm')[0];
                return {
                  timeMs: readTime(findText(point, 'Time')),
                  lat: findNumber(point, 'LatitudeDegrees'),
                  lng: findNumber(point, 'LongitudeDegrees'),
                  altitude: findNumber(point, 'AltitudeMeters'),
                  heartRate: heartRate
                    ? findNumber(heartRate.body, 'Value')
                    : null,
                  speed: findNumber(point, 'Speed'),
                  power: findNumber(point, 'Watts'),
                };
              })
              .filter(({ timeMs }) => Number.isFinite(timeMs))
          )
          .filter((track) => track.length > 0);
        const seconds = findNumber(totals, 'TotalTimeSeconds');
        return {
          startMs,
          endMs: Math.max(
            tracks.at(-1)?.at(-1)?.timeMs ?? 0,
            startMs + (seconds ?? 0) * 1000
          ),
          seconds,
          distanceMeters: findNumber(totals, 'DistanceMeters'),
          calories: findNumber(totals, 'Calories'),
          tracks,
        };
      });
      const startMs = laps[0]?.startMs;
      const endMs = laps.at(-1)?.endMs;
      // Also false for a start time that couldn't be read.
      if (startMs === undefined || endMs === undefined || !(endMs > startMs)) {
        return [];
      }
      return [
        {
          ...EMPTY_ACTIVITY_DETAILS,
          ...getRecording(laps.flatMap(({ tracks }) => tracks)),
          startMs,
          endMs,
          workoutType: toWorkoutType(getAttribute(attributes, 'Sport')),
          notes: findText(body.replace(/<Lap[\s\S]*<\/Lap>/, ''), 'Notes'),
          durationSeconds: sumOf(laps.map(({ seconds }) => seconds)),
          calories: sumOf(laps.map(({ calories }) => calories)),
          distanceMeters: sumOf(laps.map((lap) => lap.distanceMeters)),
          laps: laps.map((lap) => ({
            startMs: lap.startMs,
            endMs: lap.endMs,
            distanceMeters: lap.distanceMeters ?? undefined,
          })),
        },
      ];
    }
  );
