'use client';

import { FileText, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { PhotoThumb } from '@/modules/equipment/equipment-ui';
import { openBlob } from '@/modules/workforce/workforce-ui';

export interface RecordFile {
  id: string;
  name: string;
  contentType: string;
  /** Such as "Disposal proof". */
  label?: string;
  removable?: boolean;
}

/** The files of a record: photos as thumbnails, documents as links, both with the reader's token. */
export function RecordFiles({
  files,
  load,
  onRemove,
  empty,
}: {
  files: readonly RecordFile[];
  load: (fileId: string) => Promise<Blob>;
  onRemove?: ((fileId: string) => void) | undefined;
  empty?: ReactNode;
}) {
  const t = useTranslations('recordFiles');
  if (files.length === 0) return empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null;
  return (
    <ul className="flex flex-col gap-2">
      {files.map((file) => (
        <li key={file.id} className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t('open', { name: file.name })}
            onClick={() => void openBlob(() => load(file.id)).catch(() => undefined)}
            className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg border border-border p-2 text-start text-sm hover:bg-muted"
          >
            {file.contentType.startsWith('image/') ? (
              <PhotoThumb load={() => load(file.id)} name="" small />
            ) : (
              <FileText aria-hidden className="mx-3 size-5 shrink-0" />
            )}
            <span className="flex min-w-0 flex-col">
              {file.label ? <span className="font-medium">{file.label}</span> : null}
              <bdi className="truncate text-muted-foreground">{file.name}</bdi>
            </span>
          </button>
          {onRemove && file.removable !== false ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('remove', { name: file.name })}
              onClick={() => onRemove(file.id)}
            >
              <X aria-hidden className="size-5" />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
