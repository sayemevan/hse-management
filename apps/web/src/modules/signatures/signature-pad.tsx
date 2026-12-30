'use client';

import { inkRatio, SIGNATURE_RULES } from '@hse/shared';
import { Eraser } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

/**
 * T-119: a drawn signature, exported as a PNG of at most 600 × 240 with a transparent
 * background (the server checks size, type and that there is enough ink). Works with a finger,
 * a stylus or a mouse; the pad is left-to-right in both languages.
 */
export function SignaturePad({
  label,
  onChange,
}: {
  label: string;
  /** The PNG when the pad has enough ink, else null. */
  onChange: (png: Blob | null) => void;
}) {
  const t = useTranslations('signatures');
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    element.width = SIGNATURE_RULES.maxWidth;
    element.height = SIGNATURE_RULES.maxHeight;
    context.lineWidth = 3;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#111827';
  }, []);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const element = event.currentTarget;
    const box = element.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * element.width,
      y: ((event.clientY - box.top) / box.height) * element.height,
    };
  };

  const finish = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const pixels = context.getImageData(0, 0, element.width, element.height).data;
    if (inkRatio(pixels) < SIGNATURE_RULES.minInkRatio) {
      onChange(null);
      return;
    }
    element.toBlob((blob) => {
      onChange(blob);
    }, 'image/png');
  }, [onChange]);

  const clear = () => {
    const element = canvas.current;
    element?.getContext('2d')?.clearRect(0, 0, element.width, element.height);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <div dir="ltr" className="relative">
        <canvas
          ref={canvas}
          aria-label={label}
          role="img"
          className="aspect-[5/2] w-full touch-none rounded-lg border-2 border-dashed border-border bg-white"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drawing.current = true;
            last.current = point(event);
          }}
          onPointerMove={(event) => {
            if (!drawing.current || !last.current) return;
            const context = event.currentTarget.getContext('2d');
            const next = point(event);
            if (!context) return;
            context.beginPath();
            context.moveTo(last.current.x, last.current.y);
            context.lineTo(next.x, next.y);
            context.stroke();
            last.current = next;
            if (empty) setEmpty(false);
          }}
          onPointerUp={() => {
            drawing.current = false;
            last.current = null;
            finish();
          }}
          onPointerCancel={() => {
            drawing.current = false;
            last.current = null;
          }}
        />
        {empty ? (
          <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-muted-foreground">
            {t('hint')}
          </span>
        ) : null}
      </div>
      <div>
        <Button type="button" variant="secondary" size="sm" onClick={clear}>
          <Eraser aria-hidden className="size-4" />
          {t('clear')}
        </Button>
      </div>
    </div>
  );
}

/** A stored signature image (authorized blob → object URL). */
export function SignatureImage({ load, alt }: { load: () => Promise<Blob>; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current: string | null = null;
    let live = true;
    load().then(
      (blob) => {
        if (!live) return;
        current = URL.createObjectURL(blob);
        setUrl(current);
      },
      () => undefined,
    );
    return () => {
      live = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [load]);
  if (!url) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a private blob URL, not an optimisable asset
  return <img src={url} alt={alt} className="h-16 w-40 rounded border border-border bg-white object-contain" />;
}
