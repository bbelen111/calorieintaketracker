const FIT_EPOCH_SECONDS = 631_065_600;

/** [field number, base type, size in bytes] */
type Layout = readonly (readonly [number, number, 1 | 2 | 4])[];

const TIME = [253, 0x86, 4] as const;
const RECORD: Layout = [
  TIME,
  [0, 0x85, 4],
  [1, 0x85, 4],
  [2, 0x84, 2],
  [3, 0x02, 1],
  [6, 0x84, 2],
  [7, 0x84, 2],
];
const SESSION: Layout = [
  TIME,
  [2, 0x86, 4],
  [5, 0x00, 1],
  [6, 0x00, 1],
  [7, 0x86, 4],
  [8, 0x86, 4],
  [9, 0x86, 4],
  [11, 0x84, 2],
  [22, 0x84, 2],
];
const EVENT: Layout = [TIME, [0, 0x00, 1], [1, 0x00, 1]];
const LAYOUTS = { 18: SESSION, 20: RECORD, 21: EVENT } as const;

export interface FitMessage {
  message: keyof typeof LAYOUTS;
  /** Raw values by field number; a missing one is "not recorded". */
  fields: Record<number, number>;
}

export const toFitTime = (date: Date): number =>
  date.getTime() / 1000 - FIT_EPOCH_SECONDS;

/** A FIT file as a watch writes it, checksums left at 0. */
export const createFit = (
  messages: readonly FitMessage[],
  { isLittle = true }: { isLittle?: boolean } = {}
): Uint8Array<ArrayBuffer> => {
  const bytes: number[] = [];
  const push = (value: number, size: 1 | 2 | 4) => {
    const parts = Array.from(
      { length: size },
      (_, index) => Math.floor((value >>> 0) / 256 ** index) & 0xff
    );
    bytes.push(...(isLittle ? parts : parts.reverse()));
  };
  const invalid = (type: number, size: 1 | 2 | 4) =>
    type === 0x85 ? 0x7fffffff : 2 ** (size * 8) - 1;
  messages.forEach(({ message, fields }) => {
    const layout = LAYOUTS[message];
    bytes.push(0x40, 0, isLittle ? 0 : 1);
    push(message, 2);
    bytes.push(layout.length);
    layout.forEach(([number, type, size]) => bytes.push(number, size, type));
    bytes.push(0);
    layout.forEach(([number, type, size]) =>
      push(fields[number] ?? invalid(type, size), size)
    );
  });
  const header = new Uint8Array(14);
  const view = new DataView(header.buffer);
  view.setUint8(0, 14);
  view.setUint32(4, bytes.length, true);
  header.set([0x2e, 0x46, 0x49, 0x54], 8);
  return new Uint8Array([...header, ...bytes, 0, 0]);
};
