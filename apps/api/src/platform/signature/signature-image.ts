import { ErrorCode, inkRatio, readPngHeader, SIGNATURE_RULES, signatureHeaderProblem } from '@hse/shared';

import { AppError } from '../../core/errors/app-error';

/**
 * Sprint 14 (T-119): the server-side check of a drawn signature. The pad sends an 8-bit RGBA,
 * non-interlaced PNG of at most 600 × 240 px and 200 KB with a transparent background; the
 * server decodes it and refuses one with almost no ink (a blank pad).
 */
export class SignatureInvalidError extends AppError {
  constructor(reason: string) {
    super(ErrorCode.SIGNATURE_INVALID, 422, 'The signature could not be read. Sign again.', {
      params: { reason },
    });
  }
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** RGBA pixels of an 8-bit RGBA non-interlaced PNG, or null for any other PNG. */
export async function decodeRgbaPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  const header = readPngHeader(bytes);
  if (!header || header.bitDepth !== 8 || header.colorType !== 6 || header.interlace !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset + 12 + length > bytes.length) return null;
    if (type === 'IDAT') parts.push(bytes.subarray(offset + 8, offset + 8 + length));
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (parts.length === 0) return null;
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  let raw: Uint8Array;
  try {
    raw = await inflate(joined);
  } catch {
    return null;
  }
  const stride = header.width * 4;
  if (raw.length < (stride + 1) * header.height) return null;
  const out = new Uint8Array(stride * header.height);
  for (let y = 0; y < header.height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[src + x]!;
      const left = x >= 4 ? out[row + x - 4]! : 0;
      const up = y > 0 ? out[prev + x]! : 0;
      const upLeft = y > 0 && x >= 4 ? out[prev + x - 4]! : 0;
      let result: number;
      switch (filter) {
        case 0:
          result = value;
          break;
        case 1:
          result = value + left;
          break;
        case 2:
          result = value + up;
          break;
        case 3:
          result = value + ((left + up) >> 1);
          break;
        case 4:
          result = value + paeth(left, up, upLeft);
          break;
        default:
          return null;
      }
      out[row + x] = result & 0xff;
    }
  }
  return out;
}

/** Throws `SIGNATURE_INVALID` unless the upload is an acceptable, non-blank drawn signature. */
export async function assertSignatureImage(file: File): Promise<void> {
  if (file.size === 0 || file.size > SIGNATURE_RULES.maxBytes) throw new SignatureInvalidError('too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = signatureHeaderProblem(bytes);
  if (problem) throw new SignatureInvalidError(problem);
  const pixels = await decodeRgbaPng(bytes);
  if (!pixels) throw new SignatureInvalidError('format');
  if (inkRatio(pixels) < SIGNATURE_RULES.minInkRatio) throw new SignatureInvalidError('blank');
}
