/**
 * Reads single entries out of a zip (pure; Node-tested in
 * tests/utils/imports/files/readZip.test.ts). Only the listing and the wanted
 * entries are read, so an archive full of photos never enters memory.
 */
import { ImportFileError } from './importFileError.ts';

export interface ZipEntry {
  /** Full path inside the archive. */
  name: string;
  size: number;
  read: () => Promise<Uint8Array<ArrayBuffer>>;
}

/** What one entry may unpack to: a small zip can hold gigabytes of nothing. */
export const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_LENGTH = 22;
const MAX_COMMENT_LENGTH = 0xffff;
const ENTRY_LENGTH = 46;
const LOCAL_LENGTH = 30;
const ENCRYPTED_FLAG = 1;
const STORED = 0;
const DEFLATED = 8;
/** Stands for "see the zip64 record". */
const ZIP64_VALUE = 0xffffffff;

const DAMAGED = 'This zip file is damaged or incomplete.';
const CANNOT_OPEN =
  "This zip file can't be opened here. Unzip it first, then choose the file inside.";

const readView = async (
  file: Blob,
  start: number,
  end: number
): Promise<DataView<ArrayBuffer>> =>
  new DataView(await file.slice(start, end).arrayBuffer());

const TOO_LARGE = 'This zip file holds a file that is too large.';

const decompress = async (
  packed: Blob,
  format: CompressionFormat
): Promise<Uint8Array<ArrayBuffer>> => {
  if (typeof DecompressionStream === 'undefined') {
    throw new ImportFileError(CANNOT_OPEN);
  }
  const reader = packed
    .stream()
    .pipeThrough(new DecompressionStream(format))
    .getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.length;
      // Counted while unpacking: the size in the listing can lie.
      if (size > MAX_UNPACKED_BYTES) {
        await reader.cancel();
        throw new ImportFileError(TOO_LARGE);
      }
      chunks.push(value);
    }
  } catch (error) {
    throw error instanceof ImportFileError
      ? error
      : new ImportFileError(DAMAGED);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  chunks.forEach((chunk) => {
    bytes.set(chunk, offset);
    offset += chunk.length;
  });
  return bytes;
};

const unpack = async (
  packed: Blob,
  method: number
): Promise<Uint8Array<ArrayBuffer>> => {
  if (method === DEFLATED) {
    return decompress(packed, 'deflate-raw');
  }
  if (method !== STORED) {
    throw new ImportFileError(CANNOT_OPEN);
  }
  if (packed.size > MAX_UNPACKED_BYTES) {
    throw new ImportFileError(TOO_LARGE);
  }
  return new Uint8Array(await packed.arrayBuffer());
};

/** Unpacks a .gz; anything else comes back as it is. */
export const gunzip = async (
  bytes: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> =>
  bytes[0] === 0x1f && bytes[1] === 0x8b
    ? decompress(new Blob([bytes]), 'gzip')
    : bytes;

/** Whether a file starts like a zip (a spreadsheet does too). */
export const isZip = async (file: Blob): Promise<boolean> => {
  const view = await readView(file, 0, 4);
  return view.byteLength === 4 && view.getUint32(0, true) === LOCAL_SIGNATURE;
};

/** The files in a zip, folders left out. */
export const listZipEntries = async (file: Blob): Promise<ZipEntry[]> => {
  const tailStart = Math.max(0, file.size - END_LENGTH - MAX_COMMENT_LENGTH);
  const tail = await readView(file, tailStart, file.size);
  let end = tail.byteLength - END_LENGTH;
  while (end >= 0 && tail.getUint32(end, true) !== END_SIGNATURE) {
    end -= 1;
  }
  if (end < 0) {
    throw new ImportFileError(DAMAGED);
  }
  const listingSize = tail.getUint32(end + 12, true);
  const listingStart = tail.getUint32(end + 16, true);
  if (listingStart === ZIP64_VALUE || listingSize === ZIP64_VALUE) {
    throw new ImportFileError(
      'This zip file is too large. Unzip it first, then choose the file inside.'
    );
  }

  const listing = await readView(
    file,
    listingStart,
    listingStart + listingSize
  );
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  while (at + ENTRY_LENGTH <= listing.byteLength) {
    if (listing.getUint32(at, true) !== ENTRY_SIGNATURE) {
      throw new ImportFileError(DAMAGED);
    }
    const flags = listing.getUint16(at + 8, true);
    const method = listing.getUint16(at + 10, true);
    const packedSize = listing.getUint32(at + 20, true);
    const size = listing.getUint32(at + 24, true);
    const nameLength = listing.getUint16(at + 28, true);
    const extraLength = listing.getUint16(at + 30, true);
    const commentLength = listing.getUint16(at + 32, true);
    const localStart = listing.getUint32(at + 42, true);
    const nameStart = at + ENTRY_LENGTH;
    if (nameStart + nameLength > listing.byteLength) {
      throw new ImportFileError(DAMAGED);
    }
    const name = decoder.decode(
      new Uint8Array(listing.buffer, nameStart, nameLength)
    );
    at = nameStart + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) {
      continue;
    }
    entries.push({
      name,
      size,
      read: async () => {
        if (flags & ENCRYPTED_FLAG) {
          throw new ImportFileError(
            'This zip file has a password. Unzip it first, then choose the file inside.'
          );
        }
        const local = await readView(
          file,
          localStart,
          localStart + LOCAL_LENGTH
        );
        if (
          local.byteLength < LOCAL_LENGTH ||
          local.getUint32(0, true) !== LOCAL_SIGNATURE
        ) {
          throw new ImportFileError(DAMAGED);
        }
        const dataStart =
          localStart +
          LOCAL_LENGTH +
          local.getUint16(26, true) +
          local.getUint16(28, true);
        return unpack(file.slice(dataStart, dataStart + packedSize), method);
      },
    });
  }
  return entries;
};
