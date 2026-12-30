'use client';

import type { DocumentDto, DocumentVersionDto } from '@hse/shared';
import { ExternalLink, Eye, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { cn } from '@/utils/cn';

import { useFileSize } from './document-ui';
import { documentsService } from './documents.service';

/** US-077: up to here a desktop loads the preview at once. */
const AT_ONCE_BYTES = 5 * 1024 * 1024;

/**
 * US-077: images and PDF on the page, read with the reader's sign-in. Mount it with the version
 * as `key`, so another version starts afresh.
 */
export function DocumentPreview({
  document,
  version,
}: {
  document: DocumentDto;
  version: DocumentVersionDto;
}) {
  const t = useTranslations('documents.preview');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const size = useFileSize();
  const shown = version.fileType === 'pdf' || version.fileType === 'image';
  const [asked, setAsked] = useState(
    () => version.sizeBytes < AT_ONCE_BYTES && window.matchMedia('(min-width: 640px)').matches,
  );
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!shown || !asked) return;
    const state: { gone: boolean; url: string | null } = { gone: false, url: null };
    documentsService.content(document.projectId, document.id, version.id).then(
      (blob) => {
        if (state.gone) return;
        state.url = URL.createObjectURL(blob);
        setUrl(state.url);
      },
      (failure: unknown) => {
        if (!state.gone) setError(errorMessage(failure));
      },
    );
    return () => {
      state.gone = true;
      if (state.url) URL.revokeObjectURL(state.url);
    };
  }, [shown, asked, attempt, document.projectId, document.id, version.id, errorMessage]);

  if (!shown)
    return (
      <p className="rounded-xl border border-border bg-muted p-6 text-center">
        {t(version.fileType === 'word' ? 'noWord' : 'noExcel')}
      </p>
    );
  if (!asked)
    return (
      <Button variant="secondary" fullWidth onClick={() => setAsked(true)}>
        <Eye aria-hidden className="size-5" />
        {t('show', { size: size(version.sizeBytes) })}
      </Button>
    );
  if (error)
    return (
      <div className="flex flex-col items-start gap-2">
        <Alert tone="danger">{error}</Alert>
        <Button
          variant="secondary"
          onClick={() => {
            setError(null);
            setAttempt((current) => current + 1);
          }}
        >
          {tc('retry')}
        </Button>
      </div>
    );
  if (!url)
    return (
      <p role="status" className="flex items-center gap-3 rounded-xl border border-border p-6">
        <Spinner />
        {t('loading')}
      </p>
    );
  if (version.fileType === 'image')
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <div className="max-h-[80dvh] overflow-auto rounded-xl border border-border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL, not an optimisable asset */}
          <img
            src={url}
            alt={document.title}
            className={cn('mx-auto', zoomed ? 'w-[200%] max-w-none' : 'max-h-[75dvh] max-w-full object-contain')}
          />
        </div>
        <Button variant="secondary" className="self-start" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <ZoomOut aria-hidden className="size-5" /> : <ZoomIn aria-hidden className="size-5" />}
          {t(zoomed ? 'zoomOut' : 'zoomIn')}
        </Button>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {navigator.pdfViewerEnabled ? (
        <iframe
          src={url}
          title={t('frame', { title: document.title })}
          className="h-[80dvh] w-full rounded-xl border border-border"
        />
      ) : null}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className={cn(buttonVariants({ variant: 'secondary' }), 'self-start')}
      >
        <ExternalLink aria-hidden className="size-5" />
        {t('openPdf')}
      </a>
    </div>
  );
}
