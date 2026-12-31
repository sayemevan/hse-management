import { crc32, inflateRawSync } from 'node:zlib';

/** The files of a ZIP, read through its directory; every size and checksum has to be right. */
export function unzip(bytes: Uint8Array): Map<string, string> {
  const file = Buffer.from(bytes);
  const end = file.length - 22;
  if (file.readUInt32LE(end) !== 0x06054b50) throw new Error('No end of the directory');
  const files = new Map<string, string>();
  let at = file.readUInt32LE(end + 16);
  for (let left = file.readUInt16LE(end + 10); left > 0; left--) {
    if (file.readUInt32LE(at) !== 0x02014b50) throw new Error('No directory entry');
    const nameLength = file.readUInt16LE(at + 28);
    const name = file.toString('utf8', at + 46, at + 46 + nameLength);
    const local = file.readUInt32LE(at + 42);
    if (file.readUInt32LE(local) !== 0x04034b50) throw new Error(`No header: ${name}`);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = inflateRawSync(file.subarray(start, start + file.readUInt32LE(at + 20)));
    if (data.length !== file.readUInt32LE(at + 24)) throw new Error(`Wrong size: ${name}`);
    if (crc32(data) !== file.readUInt32LE(at + 16)) throw new Error(`Wrong checksum: ${name}`);
    files.set(name, data.toString('utf8'));
    at += 46 + nameLength;
  }
  if (at !== end) throw new Error('The directory has another length');
  return files;
}

const plain = (xml: string) =>
  xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

export interface SheetRead {
  name: string;
  xml: string;
  /** By row, then by column letter; numbers as Excel stores them. */
  rows: Record<string, string | number>[];
}

/** What a workbook of `reportXlsx` holds. */
export function readXlsx(bytes: Uint8Array): SheetRead[] {
  const files = unzip(bytes);
  const names = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet name="([^"]*)"/g)];
  return names.map(([, name = ''], index) => {
    const xml = files.get(`xl/worksheets/sheet${String(index + 1)}.xml`) ?? '';
    const rows = [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map(([, cells = '']) =>
      Object.fromEntries(
        [
          ...cells.matchAll(
            /<c r="([A-Z]+)\d+" s="\d+"(?: t="inlineStr"><is><t xml:space="preserve">(.*?)<\/t><\/is>|><v>(.*?)<\/v>)<\/c>/gs,
          ),
        ].map(([, column = '', text, number]) => [
          column,
          number === undefined ? plain(text ?? '') : Number(number),
        ]),
      ),
    );
    return { name: plain(name), xml, rows };
  });
}
