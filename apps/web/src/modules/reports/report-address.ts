import {
  DATE_PERIODS,
  type DatePeriod,
  daysBetween,
  defaultReportPeriod,
  isListReport,
  type ListReportKey,
  periodRange,
  REPORT_FILTERS,
  REPORT_LIMITS,
  reportFilterFields,
  type ReportInfoDto,
  type ReportRunDto,
} from '@hse/shared';

type Info = Pick<ReportInfoDto, 'period' | 'projectIds' | 'company'>;
export type RangeIssue = 'missing' | 'endBeforeStart' | 'tooLong';

export interface ReportAddress {
  /** The filters of the report, and `projects`, as in the address. */
  values: Record<string, string>;
  /** Null: two dates of one's own. */
  period: DatePeriod | null;
  from: string;
  to: string;
  /** Why these dates can't be used. */
  issue: RangeIssue | null;
  /** The chosen projects; empty = all (or the whole company). */
  projects: string[];
  /** The one project the report covers: only then a place can be chosen. */
  onlyProject: string | null;
  /** Values that aren't valid any more, by name. */
  dropped: string[];
}

const isDay = (value: string | undefined): value is string =>
  value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

function rangeIssue(from: string, to: string): RangeIssue | null {
  if (!from || !to) return 'missing';
  if (from > to) return 'endBeforeStart';
  return daysBetween(from, to) + 1 > REPORT_LIMITS.periodDays ? 'tooLong' : null;
}

/** O-336, US-081: what the address of a report page says. A bad value is left out and named. */
export function readReportAddress(
  key: ListReportKey,
  info: Info,
  params: Readonly<Record<string, string>>,
  today: string,
): ReportAddress {
  const values: Record<string, string> = {};
  const dropped: string[] = [];
  const shape = REPORT_FILTERS[key].shape as Record<
    string,
    { safeParse: (value: string) => { success: boolean } }
  >;
  for (const name of reportFilterFields(key)) {
    const value = params[name];
    if (!value) continue;
    if (shape[name]?.safeParse(value).success) values[name] = value;
    else dropped.push(name);
  }

  const asked = params.projects?.split(',').filter(Boolean) ?? [];
  const projects = [...new Set(asked)]
    .filter((id) => info.projectIds.includes(id))
    .slice(0, REPORT_LIMITS.projects);
  if (projects.length < new Set(asked).size) dropped.push('projects');
  if (projects.length > 0) values.projects = projects.join(',');
  const [first] = projects.length > 0 ? projects : info.projectIds;
  const covered = projects.length > 0 ? projects.length : info.company ? 0 : info.projectIds.length;
  const onlyProject = covered === 1 ? (first ?? null) : null;
  if (!onlyProject && values.place) {
    delete values.place;
    dropped.push('place');
  }

  const period = DATE_PERIODS.find((name) => name === params.period) ?? null;
  const ownDates = !period && (params.from !== undefined || params.to !== undefined);
  const named = period ?? (ownDates ? null : defaultReportPeriod(today));
  const { from, to } = named
    ? periodRange(named, today)
    : { from: isDay(params.from) ? params.from : '', to: isDay(params.to) ? params.to : '' };
  return {
    values,
    period: named,
    from,
    to,
    issue: info.period ? rangeIssue(from, to) : null,
    projects,
    onlyProject,
    dropped,
  };
}

/** The page of a report with the filters of an earlier file ("Make again"). Null for a record. */
export function reportHref(
  run: Pick<ReportRunDto, 'reportKey' | 'recordId' | 'filters' | 'projects' | 'from' | 'to'>,
): string | null {
  if (run.recordId || !isListReport(run.reportKey)) return null;
  const params = new URLSearchParams(run.filters);
  if (run.from && run.to) {
    params.set('from', run.from);
    params.set('to', run.to);
  }
  if (run.projects.length > 0) params.set('projects', run.projects.map(({ id }) => id).join(','));
  const text = params.toString();
  return `/reports/${run.reportKey}${text ? `?${text}` : ''}`;
}
