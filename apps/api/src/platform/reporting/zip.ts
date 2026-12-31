/** T-168: the few parts of the ZIP format that an Excel file needs. */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crcOf(bytes: Uint8Array, before: number): number {
  let crc = ~before;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** UTF-8 names; compressed with "deflate". */
const FLAGS = 0x0800;
const DEFLATE = 8;
const VERSION = 20;
/** 1 January 1980: the file's own properties say when it was made. */
const DAY = 0x0021;

interface Entry {
  name: Uint8Array;
  crc: number;
  packed: Uint8Array;
  size: number;
  offset: number;
}

function record(length: number, fields: readonly (readonly [at: number, bytes: 2 | 4, value: number])[]) {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  for (const [at, size, value] of fields)
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
  return bytes;
}

/** Compresses each file while it is written, so that only the packed bytes stay in memory. */
export class ZipWriter {
  private readonly entries: Entry[] = [];
  private readonly parts: Uint8Array[] = [];
  private length = 0;

  private push(bytes: Uint8Array): void {
    this.parts.push(bytes);
    this.length += bytes.length;
  }

  async add(name: string, chunks: Iterable<string>): Promise<void> {
    const encoder = new TextEncoder();
    const stream = new CompressionStream('deflate-raw');
    const packing = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    let crc = 0;
    let size = 0;
    for (const chunk of chunks) {
      const bytes = encoder.encode(chunk);
      crc = crcOf(bytes, crc);
      size += bytes.length;
      await writer.write(bytes);
    }
    await writer.close();
    const entry: Entry = {
      name: encoder.encode(name),
      crc,
      packed: new Uint8Array(await packing),
      size,
      offset: this.length,
    };
    this.entries.push(entry);
    this.push(
      record(30, [
        [0, 4, 0x04034b50],
        [4, 2, VERSION],
        [6, 2, FLAGS],
        [8, 2, DEFLATE],
        [12, 2, DAY],
        [14, 4, crc],
        [18, 4, entry.packed.length],
        [22, 4, size],
        [26, 2, entry.name.length],
      ]),
    );
    this.push(entry.name);
    this.push(entry.packed);
  }

  finish(): Uint8Array<ArrayBuffer> {
    const start = this.length;
    for (const entry of this.entries) {
      this.push(
        record(46, [
          [0, 4, 0x02014b50],
          [4, 2, VERSION],
          [6, 2, VERSION],
          [8, 2, FLAGS],
          [10, 2, DEFLATE],
          [14, 2, DAY],
          [16, 4, entry.crc],
          [20, 4, entry.packed.length],
          [24, 4, entry.size],
          [28, 2, entry.name.length],
          [42, 4, entry.offset],
        ]),
      );
      this.push(entry.name);
    }
    const count = this.entries.length;
    this.push(
      record(22, [
        [0, 4, 0x06054b50],
        [8, 2, count],
        [10, 2, count],
        [12, 4, this.length - start],
        [16, 4, start],
      ]),
    );
    const file = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      file.set(part, at);
      at += part.length;
    }
    return file;
  }
}
