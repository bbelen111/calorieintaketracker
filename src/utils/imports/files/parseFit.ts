/**
 * Garmin's FIT files (pure; Node-tested in
 * tests/utils/imports/files/parseFit.test.ts). Only the messages a workout
 * needs are read. Field and enum numbers are from the public FIT profile.
 */
import { ImportFileError } from './importFileError.ts';
import { EMPTY_ACTIVITY_DETAILS } from './fileActivity.ts';
import type { TelemetrySample, TimeWindow } from '../../../types/sessions.ts';
import type { FileActivity } from './fileActivity.ts';

/** 31 December 1989, where FIT starts counting seconds. */
const FIT_EPOCH_SECONDS = 631_065_600;
const SEMICIRCLES_TO_DEGREES = 180 / 2 ** 31;
const TIMESTAMP_FIELD = 253;

const MESSAGE = { session: 18, lap: 19, record: 20, event: 21 } as const;
const WANTED = new Set<number>(Object.values(MESSAGE));

type Fields = Map<number, number>;

interface FieldLayout {
  number: number;
  size: number;
  type: number;
}

interface MessageLayout {
  message: number;
  isLittle: boolean;
  fields: FieldLayout[];
  /** Developer fields, skipped. */
  extraSize: number;
}

/** One number of a base type; `null` for the type's "not recorded" value. */
const readValue = (
  view: DataView,
  at: number,
  { size, type }: FieldLayout,
  isLittle: boolean
): number | null => {
  const check = (value: number, invalid: number) =>
    value === invalid ? null : value;
  switch (type & 0x1f) {
    case 0: // enum
    case 2: // uint8
    case 13: // byte
      return size === 1 ? check(view.getUint8(at), 0xff) : null;
    case 1:
      return size === 1 ? check(view.getInt8(at), 0x7f) : null;
    case 3:
      return size === 2 ? check(view.getInt16(at, isLittle), 0x7fff) : null;
    case 4:
      return size === 2 ? check(view.getUint16(at, isLittle), 0xffff) : null;
    case 5:
      return size === 4 ? check(view.getInt32(at, isLittle), 0x7fffffff) : null;
    case 6:
      return size === 4
        ? check(view.getUint32(at, isLittle), 0xffffffff)
        : null;
    default:
      return null;
  }
};

const DAMAGED = 'This FIT file is damaged or incomplete.';

export const isFit = (bytes: Uint8Array): boolean =>
  bytes.length > 12 && String.fromCharCode(...bytes.subarray(8, 12)) === '.FIT';

type Messages = Record<keyof typeof MESSAGE, Fields[]> & {
  /** False when the data ends early or stops making sense. */
  isComplete: boolean;
};

/** One recording: from its header to the length the header states. */
const readMessages = (bytes: Uint8Array<ArrayBuffer>): Messages => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint8(0);
  const end = headerSize + view.getUint32(4, true);
  const byNumber = new Map<number, Fields[]>();
  const layouts = new Map<number, MessageLayout>();
  let lastTimestamp = 0;
  let at = headerSize;

  const readData = (local: number, timestamp: number | null) => {
    const layout = layouts.get(local);
    if (!layout) {
      throw new RangeError('Data without a definition');
    }
    const values: Fields = new Map();
    const isWanted = WANTED.has(layout.message);
    layout.fields.forEach((field) => {
      if (isWanted || field.number === TIMESTAMP_FIELD) {
        const value = readValue(view, at, field, layout.isLittle);
        if (value !== null) {
          values.set(field.number, value);
        }
      }
      at += field.size;
    });
    at += layout.extraSize;
    if (timestamp !== null) {
      values.set(TIMESTAMP_FIELD, timestamp);
    }
    lastTimestamp = values.get(TIMESTAMP_FIELD) ?? lastTimestamp;
    if (isWanted) {
      const messages = byNumber.get(layout.message);
      if (messages) {
        messages.push(values);
      } else {
        byNumber.set(layout.message, [values]);
      }
    }
  };

  let isComplete = true;
  try {
    while (at < end) {
      const header = view.getUint8(at);
      at += 1;
      if (header & 0x80) {
        // The low five bits are the seconds since the last full timestamp.
        const offset = header & 0x1f;
        const passed = (offset - (lastTimestamp & 0x1f) + 0x20) & 0x1f;
        readData((header >> 5) & 0x3, lastTimestamp + passed);
      } else if (header & 0x40) {
        const isLittle = view.getUint8(at + 1) === 0;
        const message = view.getUint16(at + 2, isLittle);
        const count = view.getUint8(at + 4);
        at += 5;
        const fields = Array.from({ length: count }, (_, index) => ({
          number: view.getUint8(at + index * 3),
          size: view.getUint8(at + index * 3 + 1),
          type: view.getUint8(at + index * 3 + 2),
        }));
        at += count * 3;
        let extraSize = 0;
        if (header & 0x20) {
          const extraCount = view.getUint8(at);
          at += 1;
          for (let index = 0; index < extraCount; index += 1) {
            extraSize += view.getUint8(at + index * 3 + 1);
          }
          at += extraCount * 3;
        }
        layouts.set(header & 0xf, { message, isLittle, fields, extraSize });
      } else {
        readData(header & 0xf, null);
      }
    }
  } catch (error) {
    // Past the end of the file. Everything before it is still good.
    if (!(error instanceof RangeError)) {
      throw error;
    }
    isComplete = false;
  }
  const get = (message: number) => byNumber.get(message) ?? [];
  return {
    session: get(MESSAGE.session),
    lap: get(MESSAGE.lap),
    record: get(MESSAGE.record),
    event: get(MESSAGE.event),
    isComplete,
  };
};

/** `sub_sport` says more than `sport` where both are known. */
const TYPE_BY_SUB_SPORT: Record<number, string> = {
  1: 'runningTreadmill',
  5: 'bikingStationary',
  6: 'bikingStationary',
  14: 'rowingMachine',
  15: 'elliptical',
  16: 'stairClimbingMachine',
  17: 'swimmingPool',
  18: 'swimmingOpenWater',
  20: 'strengthTraining',
  43: 'yoga',
  44: 'pilates',
  45: 'runningTreadmill',
};

const TYPE_BY_SPORT: Record<number, string> = {
  1: 'running',
  2: 'cycling',
  5: 'swimming',
  6: 'basketball',
  7: 'soccer',
  8: 'tennis',
  9: 'americanFootball',
  11: 'walking',
  12: 'crossCountrySkiing',
  13: 'downhillSkiing',
  14: 'snowboarding',
  15: 'rowing',
  16: 'mountaineering',
  17: 'hiking',
  19: 'paddling',
  21: 'eBiking',
  25: 'golf',
  27: 'horsebackRiding',
  30: 'skating',
  31: 'rockClimbing',
  33: 'iceSkating',
  35: 'snowshoeing',
  37: 'standUpPaddleboarding',
  38: 'surfing',
  41: 'kayaking',
  47: 'boxing',
};
/** Changing shoes between the parts of a triathlon. */
const TRANSITION_SPORT = 3;
const INDOOR_WALKING = 27;
const VIRTUAL_ACTIVITY = 58;

const toMs = (seconds: number): number => (seconds + FIT_EPOCH_SECONDS) * 1000;

/** The timer event; the other events are about the device. */
const TIMER_EVENT = 0;
const TIMER_START = 0;
const TIMER_STOPS = new Set([1, 4, 8, 9]);

const readPauses = (events: readonly Fields[]): TimeWindow[] => {
  const pauses: TimeWindow[] = [];
  let stoppedAt: number | null = null;
  events.forEach((event) => {
    const time = event.get(TIMESTAMP_FIELD);
    const type = event.get(1);
    if (event.get(0) !== TIMER_EVENT || time === undefined) {
      return;
    }
    if (type === TIMER_START) {
      if (stoppedAt !== null && time > stoppedAt) {
        pauses.push({ startMs: toMs(stoppedAt), endMs: toMs(time) });
      }
      stoppedAt = null;
    } else if (type !== undefined && TIMER_STOPS.has(type)) {
      stoppedAt ??= time;
    }
  });
  return pauses;
};

const scale = (
  fields: Fields,
  number: number,
  factor: number,
  offset = 0
): number | null => {
  const value = fields.get(number);
  return value === undefined ? null : value / factor - offset;
};

const toActivities = ({
  session,
  lap,
  record,
  event,
}: Messages): FileActivity[] => {
  const allPauses = readPauses(event);

  return session.flatMap((fields): FileActivity[] => {
    const start = fields.get(2);
    const elapsed = scale(fields, 7, 1000) ?? scale(fields, 8, 1000);
    const sport = fields.get(5) ?? 0;
    if (start === undefined || !elapsed || sport === TRANSITION_SPORT) {
      return [];
    }
    const startMs = toMs(start);
    const endMs = startMs + Math.round(elapsed * 1000);
    const isInside = (time: number | undefined): time is number =>
      time !== undefined && toMs(time) >= startMs && toMs(time) <= endMs;
    const samples = record.flatMap((point) => {
      const time = point.get(TIMESTAMP_FIELD);
      return isInside(time) ? [{ point, timeMs: toMs(time) }] : [];
    });
    const channel = (
      read: (point: Fields) => number | null | undefined
    ): TelemetrySample[] =>
      samples.flatMap(({ point, timeMs }): TelemetrySample[] => {
        const value = read(point);
        return value == null ? [] : [[timeMs, value]];
      });
    const subSport = fields.get(6) ?? 0;
    return [
      {
        ...EMPTY_ACTIVITY_DETAILS,
        startMs,
        endMs,
        workoutType:
          TYPE_BY_SUB_SPORT[subSport] ?? TYPE_BY_SPORT[sport] ?? 'other',
        isIndoor: subSport === INDOOR_WALKING || subSport === VIRTUAL_ACTIVITY,
        durationSeconds: scale(fields, 8, 1000),
        calories: fields.get(11) ?? null,
        distanceMeters: scale(fields, 9, 100),
        elevationGainMeters: fields.get(22) ?? null,
        pauses: allPauses.filter(
          (pause) => pause.startMs < endMs && pause.endMs > startMs
        ),
        laps: lap.flatMap((entry) => {
          const lapStart = entry.get(2);
          const lapElapsed = scale(entry, 7, 1000);
          return isInside(lapStart) && lapElapsed
            ? [
                {
                  startMs: toMs(lapStart),
                  endMs: toMs(lapStart) + Math.round(lapElapsed * 1000),
                  distanceMeters: scale(entry, 9, 100) ?? undefined,
                },
              ]
            : [];
        }),
        heartRate: channel((point) => point.get(3)),
        speed: channel(
          (point) => scale(point, 73, 1000) ?? scale(point, 6, 1000)
        ),
        power: channel((point) => point.get(7)),
        route: samples.flatMap(({ point, timeMs }) => {
          const lat = point.get(0);
          const lng = point.get(1);
          return lat === undefined || lng === undefined
            ? []
            : [
                {
                  timeMs,
                  lat: lat * SEMICIRCLES_TO_DEGREES,
                  lng: lng * SEMICIRCLES_TO_DEGREES,
                  altitude: scale(point, 78, 5, 500) ?? scale(point, 2, 5, 500),
                },
              ];
        }),
      },
    ];
  });
};

/** Some devices put several recordings one after another in one file. */
const splitRecordings = (
  bytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer>[] => {
  const recordings: Uint8Array<ArrayBuffer>[] = [];
  let rest = bytes;
  while (isFit(rest)) {
    recordings.push(rest);
    const view = new DataView(rest.buffer, rest.byteOffset, rest.byteLength);
    // Two bytes of checksum follow the data.
    rest = rest.subarray(rest[0] + view.getUint32(4, true) + 2);
  }
  return recordings;
};

/**
 * The workouts of a FIT file; several for a triathlon, none for a course. A
 * file that ends early still counts when its workout was finished: the summary
 * is written last.
 */
export const parseFit = (bytes: Uint8Array<ArrayBuffer>): FileActivity[] => {
  const recordings = splitRecordings(bytes).map(readMessages);
  const activities = recordings.flatMap(toActivities);
  if (
    activities.length === 0 &&
    recordings.some(({ isComplete }) => !isComplete)
  ) {
    throw new ImportFileError(DAMAGED);
  }
  return activities;
};
