'use client';

import {
  type ReportBlock,
  type ReportColumnType,
  type ReportDocument,
  type ReportValue,
  reportText,
  reportValueText,
} from '@hse/shared';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Fragment, type ReactNode } from 'react';

import { Chart } from '@/modules/dashboard/chart';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { cn } from '@/utils/cn';

const isNumeric = (type: ReportColumnType) => type === 'number' || type === 'percent';

function Value({ type, value }: { type: ReportColumnType; value: ReportValue }) {
  const language = useLocale();
  // The company's time zone, as in the file: the report is the same for every reader.
  const timeZone = useCompany()?.timeZone ?? 'Asia/Riyadh';
  const text = reportValueText(type, value, { language, timeZone });
  if (value === null || value === '') return text;
  return isNumeric(type) || type === 'reference' ? (
    <bdi dir="ltr" className={cn(type === 'reference' && 'whitespace-nowrap')}>
      {text}
    </bdi>
  ) : (
    <bdi>{text}</bdi>
  );
}

function Table({ block }: { block: Extract<ReportBlock, { kind: 'table' }> }) {
  const width = block.columns.reduce((sum, column) => sum + (column.weight ?? 1), 0);
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold">{block.title}</h2>
      {block.rows.length === 0 ? (
        <p className="text-muted-foreground">{block.empty}</p>
      ) : (
        // Wide tables scroll inside their frame, with the keyboard too.
        <div
          role="region"
          aria-label={block.title}
          tabIndex={0}
          className="overflow-x-auto rounded-xl border border-border"
        >
          <table className="w-full text-sm" style={{ minWidth: `${String(Math.round(width * 5.5))}rem` }}>
            <thead className="bg-muted">
              <tr>
                {block.columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'p-2 align-bottom font-semibold',
                      isNumeric(column.type) ? 'text-end' : 'text-start',
                    )}
                    style={{ width: `${(((column.weight ?? 1) / width) * 100).toFixed(2)}%` }}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                // The rows of one answer never change places.
                <tr key={index} className="border-t border-border">
                  {block.columns.map((column, place) => {
                    const value = <Value type={column.type} value={row[place] ?? null} />;
                    const href = place === 0 ? block.links?.[index] : null;
                    return (
                      <td
                        key={column.key}
                        className={cn(
                          'whitespace-pre-line p-2 align-top [overflow-wrap:anywhere]',
                          isNumeric(column.type) && 'text-end tabular-nums',
                        )}
                      >
                        {href ? (
                          <Link
                            href={href}
                            className="font-medium text-primary underline-offset-4 hover:underline"
                          >
                            {value}
                          </Link>
                        ) : (
                          value
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Block({ block }: { block: ReportBlock }) {
  const t = useTranslations('reports.page');
  const month = useTranslations('dashboard.chart')('month');
  switch (block.kind) {
    case 'heading':
      return <h2 className="text-lg font-semibold">{block.text}</h2>;
    case 'text':
      return (
        <p
          className={cn(
            'whitespace-pre-line',
            block.tone === 'note' && 'rounded-lg bg-muted p-3 text-sm',
          )}
        >
          {block.text}
        </p>
      );
    case 'figures':
      return (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {block.items.map((item) => (
            <div
              key={item.label}
              className="flex min-h-20 flex-col-reverse justify-center gap-1 rounded-xl border border-border p-3"
            >
              <dt className="text-sm">{item.label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                <Value type={item.type} value={item.value} />
              </dd>
            </div>
          ))}
        </dl>
      );
    case 'table':
      return <Table block={block} />;
    case 'chart':
      return (
        <Chart
          title={block.title}
          form={block.form}
          labels={block.labels}
          series={block.series}
          labelTitle={block.form === 'columns' ? month : t('group')}
          {...(block.stacked ? { stacked: true } : {})}
        />
      );
    // Only the PDF of one record has these; it has no page.
    case 'details':
    case 'photos':
      return null;
  }
}

function Scope({ document }: { document: ReportDocument }) {
  const language = useLocale();
  const { calendarDate } = useDateFormat();
  const say = (key: Parameters<typeof reportText>[0]) => reportText(key, language);
  const lines: [string, ReactNode][] = [];
  if (document.period)
    lines.push([
      say('period'),
      <bdi key="period">
        {calendarDate(document.period.from)} – {calendarDate(document.period.to)}
      </bdi>,
    ]);
  lines.push(
    document.projects.length > 0
      ? [
          say(document.projects.length === 1 ? 'project' : 'projects'),
          document.projects.map(({ code, name }, index) => (
            <Fragment key={code}>
              {index > 0 ? ' · ' : ''}
              <bdi dir="ltr">{code}</bdi> <bdi>{name}</bdi>
            </Fragment>
          )),
        ]
      : [say('covers'), say('wholeCompany')],
  );
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {lines.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** T-166: the report document on the page: the same figures, charts and tables as the file. */
export function ReportView({ document }: { document: ReportDocument }) {
  // Tables of numbers stand side by side in the file only by chance; here everything is one column,
  // and neighbouring charts share a row on wide screens.
  const groups: ReportBlock[][] = [];
  for (const block of document.blocks) {
    const last = groups.at(-1);
    if (block.kind === 'chart' && last?.[0]?.kind === 'chart') last.push(block);
    else groups.push([block]);
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Scope document={document} />
      {groups.map((group, index) =>
        group.length > 1 ? (
          <div key={index} className="grid min-w-0 gap-4 lg:grid-cols-2">
            {group.map((block, place) => (
              <Block key={place} block={block} />
            ))}
          </div>
        ) : (
          group.map((block) => <Block key={index} block={block} />)
        ),
      )}
    </div>
  );
}
