/**
 * Drawn signatures (Sprint 14: T-119, O-241 — answers Q-24). One format for every module: a PNG
 * drawn in the shared signature pad, stored through the file service with the server time, the
 * capturing user and a device label. It is a record of attendance or receipt, not a qualified
 * electronic signature.
 */

export const SIGNATURE_RULES = {
  maxBytes: 200 * 1024,
  maxWidth: 600,
  maxHeight: 240,
  contentTypes: ['image/png'],
  /** At least this share of pixels must carry ink (not fully transparent). */
  minInkRatio: 0.01,
} as const;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

/** The IHDR of a PNG, or null when the bytes are not a PNG. */
export function readPngHeader(bytes: Uint8Array): PngHeader | null {
  if (bytes.length < 33) return null;
  if (!PNG_MAGIC.every((value, index) => bytes[index] === value)) return null;
  const type = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (type !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
    bitDepth: bytes[24]!,
    colorType: bytes[25]!,
    interlace: bytes[28]!,
  };
}

/** Why a signature image is refused, or null when its header is acceptable. */
export function signatureHeaderProblem(
  bytes: Uint8Array,
): 'not_png' | 'too_large' | 'too_big' | null {
  if (bytes.length > SIGNATURE_RULES.maxBytes) return 'too_large';
  const header = readPngHeader(bytes);
  if (!header) return 'not_png';
  if (
    header.width < 1 ||
    header.height < 1 ||
    header.width > SIGNATURE_RULES.maxWidth ||
    header.height > SIGNATURE_RULES.maxHeight
  )
    return 'too_big';
  return null;
}

/** The share of pixels with ink in RGBA pixel data (alpha > 0). */
export function inkRatio(rgba: Uint8Array | Uint8ClampedArray): number {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return 0;
  let ink = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 0) ink += 1;
  return ink / pixels;
}

/** A short device label from a user agent ("Android · Chrome", "iPhone · Safari"). */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  return browser ? `${os} · ${browser}` : os;
}
