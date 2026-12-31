import { REPORT_LIMITS } from '@hse/shared';

import type { FileStorageService } from '../file-storage';

/** All photos of a file together; with their text form the page stays far below 50 MB. */
const BUDGET_BYTES = 15 * 1024 * 1024;

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

const dataUrl = (type: string, bytes: Uint8Array) => `data:${type};base64,${base64(bytes)}`;

/** Reads pictures for a PDF as `data:` addresses. */
export class ReportPhotos {
  constructor(
    private readonly files: FileStorageService,
    private readonly companyId: string,
    /** Cloudflare Images; without it photos keep their size. */
    private readonly images: ImagesBinding | undefined,
  ) {}

  private async read(fileId: string): Promise<{ type: string; bytes: Uint8Array } | null> {
    const opened = await this.files.open(fileId, this.companyId);
    if (!opened) return null;
    const type = opened.row.contentType;
    if (!/^image\/(png|jpeg|webp)$/.test(type)) {
      void opened.body.cancel();
      return null;
    }
    return { type, bytes: new Uint8Array(await new Response(opened.body).arrayBuffer()) };
  }

  /** US-069 FR-5: at most 1,200 px on the long side. The original when that fails. */
  private async reduce(photo: { type: string; bytes: Uint8Array }): Promise<typeof photo> {
    if (!this.images) return photo;
    try {
      const edge = REPORT_LIMITS.photoLongEdge;
      const result = await this.images
        .input(new Response(photo.bytes as Uint8Array<ArrayBuffer>).body as ReadableStream<Uint8Array>)
        .transform({ width: edge, height: edge, fit: 'scale-down' })
        .output({ format: 'image/jpeg', quality: 80 });
      const bytes = new Uint8Array(await result.response().arrayBuffer());
      return bytes.length > 0 ? { type: 'image/jpeg', bytes } : photo;
    } catch {
      return photo;
    }
  }

  async logo(fileId: string | null): Promise<string | null> {
    if (!fileId) return null;
    const logo = await this.read(fileId).catch(() => null);
    return logo ? dataUrl(logo.type, logo.bytes) : null;
  }

  /** By file id: null = can't be read; a photo that isn't there was left out for size. */
  async load(fileIds: readonly string[]): Promise<Map<string, string | null>> {
    const result = new Map<string, string | null>();
    let used = 0;
    for (const fileId of new Set(fileIds)) {
      const photo = await this.read(fileId).catch(() => null);
      if (!photo) {
        result.set(fileId, null);
        continue;
      }
      const reduced = await this.reduce(photo);
      if (used + reduced.bytes.length > BUDGET_BYTES) continue;
      used += reduced.bytes.length;
      result.set(fileId, dataUrl(reduced.type, reduced.bytes));
    }
    return result;
  }
}
