/** The PDF service didn't answer, or answered with something that isn't a PDF. Tried again. */
export class PdfUnavailableError extends Error {
  constructor(reason: string, options?: { cause?: unknown }) {
    super(`PDF service: ${reason}`, options);
    this.name = 'PdfUnavailableError';
  }
}

/** T-167: turns a finished page into a PDF, without scripts and without the network. */
export interface PdfRenderer {
  render: (html: string) => Promise<Uint8Array<ArrayBuffer>>;
}

/** A renderer that never answers must not hold the queue (US-069). */
export const PDF_TIMEOUT_MS = 60_000;

async function pdfOf(name: string, ask: () => Promise<Response>): Promise<Uint8Array<ArrayBuffer>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new PdfUnavailableError(`${name} didn't answer in time`));
    }, PDF_TIMEOUT_MS);
  });
  try {
    const answer = (async () => {
      const response = await ask();
      if (!response.ok) {
        void response.body?.cancel();
        throw new PdfUnavailableError(`${name} answered ${String(response.status)}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    })();
    const bytes = await Promise.race([answer, late]);
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
      throw new PdfUnavailableError(`${name} answered without a PDF`);
    return bytes;
  } catch (cause) {
    if (cause instanceof PdfUnavailableError) throw cause;
    throw new PdfUnavailableError(`${name} can't be reached`, { cause });
  } finally {
    clearTimeout(timer);
  }
}

/** Cloudflare Browser Run (binding `BROWSER`). Not yet tried at Cloudflare: PDF_SPIKE_RESULTS.md. */
export class BrowserRunPdfRenderer implements PdfRenderer {
  constructor(private readonly browser: BrowserRun) {}

  render(html: string): Promise<Uint8Array<ArrayBuffer>> {
    return pdfOf('Browser Run', () =>
      this.browser.quickAction('pdf', {
        html,
        setJavaScriptEnabled: false,
        pdfOptions: { printBackground: true, preferCSSPageSize: true, tagged: true },
      }),
    );
  }
}

/** Development only: the Chrome of this computer, through `npm run pdf:dev` (scripts/pdf-dev.ts). */
export class LocalPdfRenderer implements PdfRenderer {
  constructor(private readonly url: string) {}

  render(html: string): Promise<Uint8Array<ArrayBuffer>> {
    return pdfOf('pdf:dev', () =>
      fetch(this.url, { method: 'POST', body: html, headers: { 'content-type': 'text/html' } }),
    );
  }
}

export function pdfRendererFor(options: {
  browser: BrowserRun | undefined;
  localUrl: string | null;
}): PdfRenderer {
  if (options.localUrl) return new LocalPdfRenderer(options.localUrl);
  if (options.browser) return new BrowserRunPdfRenderer(options.browser);
  return { render: () => Promise.reject(new PdfUnavailableError('no renderer is set up')) };
}
