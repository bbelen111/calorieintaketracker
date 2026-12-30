import { crc32, deflateRawSync } from 'node:zlib';

/** A zip as other programs write it: one deflated entry per file. */
export const createZip = (
  files: Record<string, string>,
  { isStored = false, flags = 0 }: { isStored?: boolean; flags?: number } = {}
): Uint8Array<ArrayBuffer> => {
  const parts: Buffer[] = [];
  const listing: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([name, text]) => {
    const nameBytes = Buffer.from(name);
    const plain = Buffer.from(text);
    const packed = isStored ? plain : deflateRawSync(plain);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(flags, 2);
    shared.writeUInt16LE(isStored ? 0 : 8, 4);
    shared.writeUInt32LE(crc32(plain), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(plain.length, 18);
    shared.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 3, 4]),
      shared,
      nameBytes,
      packed,
    ]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    listing.push(
      Buffer.concat([
        Buffer.from([0x50, 0x4b, 1, 2, 20, 0]),
        shared,
        tail,
        nameBytes,
      ])
    );
    parts.push(local);
    offset += local.length;
  });
  const directory = Buffer.concat(listing);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(listing.length, 8);
  end.writeUInt16LE(listing.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
};
