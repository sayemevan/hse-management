import { z } from 'zod';

import type { ActivityEntryDto } from '../activity/activity-contracts';
import { PROJECT_STATUSES, type ProjectStatus } from '../projects/project-contracts';

/** Dashboards (Sprint 18: PLT-46, US-064, US-065; T-171). */

/** What can fail on its own and is then named in `unavailable`. */
export const DASHBOARD_MODULES = [
  'safety_events',
  'permits',
  'actions',
  'inspections',
  'equipment',
  'risk_assessments',
  'workforce',
  'toolbox_talks',
  'emergency',
  'activity',
] as const;
export type DashboardModule = (typeof DASHBOARD_MODULES)[number];

export type DashboardTone = 'normal' | 'warning' | 'danger';

/** Every number of a dashboard, with the list it counts: `path` inside the project. */
export const DASHBOARD_FIGURES = {
  critical_events: {
    module: 'safety_events',
    path: 'safety-events?filter=critical_high',
    tone: 'danger',
  },
  expired_permits: { module: 'permits', path: 'permits?filter=expired_open', tone: 'danger' },
  overdue_investigations: {
    module: 'safety_events',
    path: 'safety-events?filter=overdue',
    tone: 'warning',
  },
  overdue_actions: { module: 'actions', path: 'actions?due=overdue', tone: 'warning' },
  overdue_inspections: { module: 'inspections', path: 'inspections?filter=overdue', tone: 'warning' },
  unavailable_equipment: {
    module: 'equipment',
    path: 'equipment?filter=unavailable',
    tone: 'danger',
  },
  overdue_equipment: { module: 'equipment', path: 'equipment?filter=overdue', tone: 'warning' },
  overdue_risk_assessments: {
    module: 'risk_assessments',
    path: 'risk-assessments?filter=review_overdue',
    tone: 'warning',
  },
  workforce_attention: { module: 'workforce', path: 'workforce?attention=true', tone: 'warning' },
  permits_in_force: { module: 'permits', path: 'permits?filter=in_force', tone: 'normal' },
  permits_pending: { module: 'permits', path: 'permits?filter=pending', tone: 'normal' },
  open_hazards: {
    module: 'safety_events',
    path: 'safety-events?filter=open&family=hazard',
    tone: 'normal',
  },
  open_incidents: {
    module: 'safety_events',
    path: 'safety-events?filter=open&family=incident',
    tone: 'normal',
  },
  inspections_today: { module: 'inspections', path: 'inspections?filter=today', tone: 'normal' },
  open_actions: { module: 'actions', path: 'actions?status=open,in_progress', tone: 'normal' },
  inspections_to_review: {
    module: 'inspections',
    path: 'inspections?filter=to_review',
    tone: 'normal',
  },
} as const satisfies Record<
  string,
  { module: DashboardModule; path: string; tone: DashboardTone }
>;
export type DashboardFigure = keyof typeof DASHBOARD_FIGURES;

export function figureHref(projectId: string, figure: DashboardFigure): string {
  return `/projects/${projectId}/${DASHBOARD_FIGURES[figure].path}`;
}

/** US-065: only what is above zero, in this order. */
export const ATTENTION_FIGURES = [
  'critical_events',
  'expired_permits',
  'overdue_investigations',
  'overdue_actions',
  'overdue_inspections',
  'unavailable_equipment',
  'overdue_equipment',
  'overdue_risk_assessments',
  'workforce_attention',
] as const satisfies readonly DashboardFigure[];
export const NOW_FIGURES = [
  'permits_in_force',
  'permits_pending',
  'open_hazards',
  'open_incidents',
  'inspections_today',
  'open_actions',
  'inspections_to_review',
] as const satisfies readonly DashboardFigure[];
/** US-064: the columns of the projects overview. */
export const OVERVIEW_FIGURES = [
  'critical_events',
  'overdue_actions',
  'overdue_inspections',
  'permits_in_force',
  'overdue_investigations',
  'overdue_risk_assessments',
  'workforce_attention',
] as const satisfies readonly DashboardFigure[];
export type OverviewFigure = (typeof OVERVIEW_FIGURES)[number];
/** US-064: "overdue plus Critical and High events" decides the order. */
export const OVERVIEW_URGENT_FIGURES = [
  'critical_events',
  'overdue_actions',
  'overdue_inspections',
  'overdue_investigations',
  'overdue_risk_assessments',
] as const satisfies readonly OverviewFigure[];
/** US-064: "Today in my projects". */
export const TODAY_FIGURES = [
  'permits_in_force',
  'inspections_today',
  'critical_events',
  'overdue_actions',
] as const satisfies readonly DashboardFigure[];
export type TodayFigure = (typeof TODAY_FIGURES)[number];

export const DASHBOARD_LIMITS = {
  items: 10,
  upcoming: 10,
  upcomingDays: 7,
  activity: 5,
  /** An investigation is shown this many days before it is due. */
  investigationDays: 3,
  eventMonths: 12,
  actionMonths: 6,
  chartProjects: 10,
  /** The screens load again when the reader comes back after this time (O-350). */
  refreshMinutes: 5,
} as const;

/** What can wait for a person, most urgent type first within the same urgency. */
export const DASHBOARD_ITEM_KINDS = [
  'permit_sign',
  'investigation',
  'action_due',
  'inspection_due',
  'toolbox_talk',
  'event_review',
  'risk_assessment_approve',
  'inspection_review',
  'action_verify',
] as const;
export type DashboardItemKind = (typeof DASHBOARD_ITEM_KINDS)[number];

/** The personal list behind "Show all". */
export const DASHBOARD_ITEM_LISTS: Record<DashboardItemKind, string> = {
  permit_sign: '/permits?tab=to_approve',
  investigation: '/safety-events?tab=investigating',
  action_due: '/my-actions?due=overdue,due_today',
  inspection_due: '/inspections?tab=assigned',
  toolbox_talk: '/toolbox-talks?tab=conducted',
  event_review: '/safety-events?tab=to_review',
  risk_assessment_approve: '/risk-assessments?tab=to_approve',
  inspection_review: '/inspections?tab=to_review',
  action_verify: '/my-actions?tab=verify',
};

export const UPCOMING_KINDS = [
  'permit_ending',
  'inspection_planned',
  'action_due',
  'risk_assessment_review',
  'worker_record',
  'equipment_certificate',
  'drill_planned',
] as const;
export type UpcomingKind = (typeof UPCOMING_KINDS)[number];

export const OVERVIEW_SORTS = ['urgent', 'name'] as const;
export type OverviewSort = (typeof OVERVIEW_SORTS)[number];
/** Archived projects have no dashboard (PLT-46 FR-6). */
export const OVERVIEW_STATUSES = PROJECT_STATUSES.filter((status) => status !== 'archived');
export const OVERVIEW_DEFAULT_STATUSES: readonly ProjectStatus[] = ['active', 'on_hold'];

export const companyDashboardQuerySchema = z.object({
  /** Statuses separated by commas, or `all`. */
  status: z
    .string()
    .optional()
    .transform((value, ctx): ProjectStatus[] => {
      if (!value) return [...OVERVIEW_DEFAULT_STATUSES];
      if (value === 'all') return [...OVERVIEW_STATUSES];
      const parts = value.split(',');
      const known = OVERVIEW_STATUSES.filter((status) => parts.includes(status));
      if (known.length !== new Set(parts).size) {
        ctx.addIssue({ code: 'custom', message: 'invalid' });
        return z.NEVER;
      }
      return known;
    }),
  sort: z.enum(OVERVIEW_SORTS).default('urgent'),
});
export type CompanyDashboardQuery = z.output<typeof companyDashboardQuerySchema>;

// ---- Answers -----------------------------------------------------------------------------------

export interface DashboardTileDto {
  figure: DashboardFigure;
  value: number;
  /** `normal` for a zero, whatever the figure. */
  tone: DashboardTone;
  href: string;
}

export interface DashboardText {
  en: string | null;
  ar: string | null;
}

export interface DashboardItemDto {
  kind: DashboardItemKind;
  id: string;
  reference: string;
  title: DashboardText;
  projectId: string;
  projectCode: string;
  projectName: string;
  /** Days past its date; 0 = due today, negative = days left, null = no date. */
  daysOverdue: number | null;
  /** The time of day it is about (a talk's start), else null. */
  at: number | null;
  href: string;
}

export interface UpcomingLineDto {
  kind: UpcomingKind;
  id: string;
  /** The day in the company time zone. */
  date: string;
  at: number | null;
  reference: string | null;
  /** The person or item is named only for readers who may open the record (US-065 FR-4). */
  title: DashboardText | null;
  /** The record or certificate that expires. */
  record: { kind: string; type: string | null; name: string | null } | null;
  href: string;
}

export interface MonthlySeriesDto<K extends string> {
  /** `2026-03`, oldest first. */
  months: string[];
  series: { key: K; values: number[] }[];
}
export type EventsByMonthDto = MonthlySeriesDto<'hazard' | 'near_miss' | 'incident'>;
export type ActionsByMonthDto = MonthlySeriesDto<'raised' | 'closed'>;

interface DashboardAnswer {
  generatedAt: number;
  /** The parts that couldn't be read; the rest is complete. */
  unavailable: DashboardModule[];
}

export interface TodayProjectDto {
  id: string;
  code: string;
  name: string;
  values: Record<TodayFigure, number | null>;
}

export interface MyDashboardDto extends DashboardAnswer {
  items: DashboardItemDto[];
  /** How many wait in all, for each kind with more than is shown. */
  more: { kind: DashboardItemKind; total: number; href: string }[];
  /** `projects` lists the projects when several can't be opened as an overview. */
  today: { projectCount: number; tiles: DashboardTileDto[]; projects: TodayProjectDto[] };
}

export interface OverviewProjectDto {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  /** Null = the reader can't see this module here, or it couldn't be read. */
  values: Record<OverviewFigure, number | null>;
}

export interface CompanyDashboardDto extends DashboardAnswer {
  /** False = only the projects this reader may view (US-064 FR-4). */
  allProjects: boolean;
  totals: Record<OverviewFigure, number | null>;
  projects: OverviewProjectDto[];
  charts: {
    eventsByMonth: EventsByMonthDto | null;
    overdueActions: { projectId: string; code: string; value: number }[] | null;
  };
}

export interface ProjectDashboardDto extends DashboardAnswer {
  /** Archived projects have no dashboard; everything else is then empty. */
  archived: boolean;
  attention: DashboardTileDto[];
  now: DashboardTileDto[];
  upcoming: UpcomingLineDto[];
  charts: { eventsByMonth: EventsByMonthDto | null; actionsByMonth: ActionsByMonthDto | null };
  /** Null = the reader has no timeline. */
  activity: ActivityEntryDto[] | null;
}
