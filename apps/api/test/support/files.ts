/** Small files for document tests: a PDF, a PNG and ZIP packages with chosen entry names. */
export const PDF = (text = 'v1') => new TextEncoder().encode(`%PDF-1.4\n%${text}\n%%EOF`);
export const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);

/** A stored (uncompressed) ZIP with empty entries. */
export function zip(names: readonly string[]): Uint8Array {
  const parts: number[] = [];
  const directory: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const name of names) {
    const bytes = [...new TextEncoder().encode(name)];
    const offset = parts.length;
    const common = [...u16(20), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0)];
    parts.push(...u32(0x04034b50), ...common, ...u16(bytes.length), ...u16(0), ...bytes);
    directory.push(...u32(0x02014b50), ...u16(20), ...common, ...u16(bytes.length));
    directory.push(...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...bytes);
  }
  const start = parts.length;
  return new Uint8Array([
    ...parts,
    ...directory,
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(names.length),
    ...u16(names.length),
    ...u32(directory.length),
    ...u32(start),
    ...u16(0),
  ]);
}
export const DOCX = () => zip(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
export const XLSX = () => zip(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml']);
export const DOCM = () => zip(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']);
