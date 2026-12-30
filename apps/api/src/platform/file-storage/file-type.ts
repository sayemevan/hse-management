/**
 * Detects a file's real type from its first bytes (PLT-07 FR-3). The name and the
 * declared content type are never trusted.
 */
const SIGNATURES: readonly { type: string; test: (bytes: Uint8Array) => boolean }[] = [
  {
    type: 'image/png',
    test: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  { type: 'image/jpeg', test: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  {
    type: 'image/webp',
    // "RIFF" <size> "WEBP"
    test: (b) =>
      startsWith(b, [0x52, 0x49, 0x46, 0x46]) &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50,
  },
  { type: 'application/pdf', test: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]) },
];

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

/** The detected MIME type, or null when the content matches no known signature. */
export function detectFileType(head: Uint8Array): string | null {
  return SIGNATURES.find((signature) => signature.test(head))?.type ?? null;
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The names in a ZIP archive's central directory, or null when the archive can't be read. */
function zipEntryNames(bytes: Uint8Array): string[] | null {
  if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last 22 bytes, before an optional comment of up to 64 KB.
  let end = bytes.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < first) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const names: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const length = view.getUint16(at + 28, true);
    names.push(decoder.decode(bytes.subarray(at + 46, at + 46 + length)));
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return names;
}

/**
 * T-156: Word and Excel files are ZIP archives, so the first bytes aren't enough. Answers their
 * type from the parts inside; null for other archives and for files with macros.
 */
export function detectOfficeType(bytes: Uint8Array): string | null {
  const names = zipEntryNames(bytes)?.map((name) => name.toLowerCase().replaceAll('\\', '/'));
  if (!names?.includes('[content_types].xml')) return null;
  // `xl/workbook.bin` is the binary format (.xlsb), which isn't on the list.
  if (names.some((name) => name.endsWith('vbaproject.bin') || name === 'xl/workbook.bin'))
    return null;
  const word = names.some((name) => name.startsWith('word/'));
  const excel = names.some((name) => name.startsWith('xl/'));
  if (word === excel) return null;
  return word ? DOCX : XLSX;
}

const EXTENSIONS: Record<string, string> = {
  [DOCX]: 'docx',
  [XLSX]: 'xlsx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** The name of a type for people: "PDF", "DOCX". */
export function fileTypeName(contentType: string): string {
  return (EXTENSIONS[contentType] ?? contentType.split('/')[1] ?? contentType)
    .replace(/^jpg$/, 'jpeg')
    .toUpperCase();
}

/**
 * A file name safe to store and to send in `Content-Disposition`: no path, no control
 * characters, at most 200 characters, and an extension that matches the real type.
 */
export function cleanFileName(name: string, contentType: string): string {
  const base =
    name
      .split(/[/\\]/)
      .pop()
      ?.replace(/[\p{Cc}"]/gu, '')
      .trim() ?? '';
  const extension = EXTENSIONS[contentType] ?? 'bin';
  const stem = base.replace(/\.[^.]*$/, '').slice(0, 190) || 'file';
  return `${stem}.${extension}`;
}
