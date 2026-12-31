'use client';

import { type ChartSeries, renderChart, renderSwatch } from '@hse/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import { Card } from '@/components/ui/card';
import { cn } from '@/utils/cn';

/**
 * A chart of `renderChart` (T-172) with its title, legend and the same numbers as a table. The
 * drawing is made at the width of the page, so its text keeps its size.
 */
export function Chart({
  title,
  form,
  labels,
  names = labels,
  series,
  stacked,
  labelTitle,
}: {
  title: string;
  form: 'bars' | 'columns';
  labels: readonly string[];
  /** Longer labels for the table. */
  names?: readonly string[];
  series: readonly ChartSeries[];
  stacked?: boolean;
  /** The heading of the first column of the table. */
  labelTitle: string;
}) {
  const t = useTranslations('dashboard.chart');
  const rtl = useLocale().startsWith('ar');
  const id = `c${useId().replace(/\W/g, '')}`;
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [table, setTable] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  const totals = series.map((item) => item.values.reduce((sum, value) => sum + value, 0));
  const empty = totals.every((value) => value === 0);
  const summary = `${title}. ${series.map((item, index) => `${item.name}: ${String(totals[index] ?? 0)}`).join('; ')}`;
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <h3 className="font-semibold">{title}</h3>
      {empty ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          {series.length > 1 ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {series.map((item, index) => (
                <li key={item.name} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    // Our own drawing: `renderSwatch` writes no text of a user.
                    dangerouslySetInnerHTML={{ __html: renderSwatch(index, `${id}s${String(index)}`) }}
                  />
                  {item.name}
                </li>
              ))}
            </ul>
          ) : null}
          <div
            ref={frame}
            hidden={table}
            className={cn('w-full overflow-hidden', form === 'columns' && 'min-h-44')}
            // `renderChart` escapes every text it draws.
            dangerouslySetInnerHTML={{
              __html:
                width > 0
                  ? renderChart({ form, id, labels, series, rtl, width, summary, ...(stacked ? { stacked } : {}) })
                  : '',
            }}
          />
          {table ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">{title}</caption>
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className="py-2 pe-3 text-start font-semibold">
                      {labelTitle}
                    </th>
                    {series.map((item) => (
                      <th key={item.name} scope="col" className="px-2 py-2 text-end font-semibold">
                        {item.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {names.map((label, index) => (
                    <tr key={label} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2 pe-3 text-start font-normal">
                        <bdi>{label}</bdi>
                      </th>
                      {series.map((item) => (
                        <td key={item.name} className="px-2 py-2 text-end tabular-nums">
                          {item.values[index] ?? 0}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <button
            type="button"
            aria-pressed={table}
            onClick={() => {
              setTable((current) => !current);
            }}
            className="min-h-10 self-start text-sm font-medium text-primary underline-offset-4 hover:underline print:hidden"
          >
            {table ? t('showChart') : t('showTable')}
          </button>
        </>
      )}
    </Card>
  );
}
