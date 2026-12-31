'use client';

import {
  ACTION_PRIORITIES,
  ACTION_SOURCES,
  ACTION_TYPES,
  ACTION_VIEWS,
  COMPLIANCE_VIEWS,
  ENVIRONMENT_FILTERS,
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  INSPECTION_STATUSES,
  type ListReportKey,
  localized,
  PERMIT_CATEGORIES,
  PERMIT_REPORT_STATUSES,
  PERMIT_VIEWS,
  RECORD_KINDS,
  reportFilterFields,
  type ReportInfoDto,
  reportLabel,
  type ReportLabelGroup,
  type ReportListDto,
  reportText,
  type ReportTextKey,
  REVIEW_STATES,
  RISK_ASSESSMENT_KINDS,
  RISK_BAND_KEYS,
  SAFETY_EVENT_FAMILIES,
  SAFETY_EVENT_STATUSES,
  SAFETY_SEVERITIES,
} from '@hse/shared';
import { useLocale } from 'next-intl';
import { useCallback, useMemo } from 'react';

import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission } from '@/modules/auth/require-permission';
import {
  type FilterDef,
  type FilterOption,
  loadPeople,
  loadPlaces,
  useOptions,
} from '@/modules/filters/filter-defs';
import { templatesService } from '@/modules/inspections/inspections.service';
import { permitsService } from '@/modules/permits/permits.service';
import { safetySettingsService } from '@/modules/safety-events/safety-events.service';

type Words =
  | { group: ReportLabelGroup; values: readonly string[]; many?: true }
  | { texts: Readonly<Record<string, ReportTextKey>> };

/** Filters with fixed values: `<module>.<filter>`, else `<report key>.<filter>`. */
const FIXED: Record<string, Words> = {
  'inspections.summary.status': {
    group: 'inspectionStatus',
    values: INSPECTION_STATUSES,
    many: true,
  },
  'inspections.findings.status': { group: 'findingStatus', values: FINDING_STATUSES, many: true },
  'inspections.severity': { group: 'severity', values: FINDING_SEVERITIES, many: true },
  'permits.category': { group: 'permitCategory', values: PERMIT_CATEGORIES, many: true },
  'permits.status': { group: 'permitStatus', values: PERMIT_REPORT_STATUSES, many: true },
  'permits.view': {
    texts: {
      all: 'viewAll',
      in_force: 'viewInForce',
      expired_open: 'expiredOpen',
    } satisfies Record<(typeof PERMIT_VIEWS)[number], ReportTextKey>,
  },
  'safety_events.family': { group: 'eventFamily', values: SAFETY_EVENT_FAMILIES },
  'safety_events.severity': { group: 'severity', values: SAFETY_SEVERITIES, many: true },
  'safety_events.status': { group: 'eventStatus', values: SAFETY_EVENT_STATUSES, many: true },
  'safety_events.environment': { group: 'environment', values: ENVIRONMENT_FILTERS },
  'actions.priority': { group: 'severity', values: ACTION_PRIORITIES, many: true },
  'actions.type': { group: 'actionType', values: ACTION_TYPES, many: true },
  'actions.source': { group: 'actionSource', values: ACTION_SOURCES },
  'actions.view': {
    texts: {
      open: 'viewOpen',
      overdue: 'viewOverdue',
      closed: 'viewClosed',
      raised: 'viewRaised',
    } satisfies Record<(typeof ACTION_VIEWS)[number], ReportTextKey>,
  },
  'risk_assessments.kind': { group: 'riskKind', values: RISK_ASSESSMENT_KINDS },
  'risk_assessments.band': { group: 'riskBand', values: RISK_BAND_KEYS, many: true },
  'risk_assessments.review': {
    texts: {
      valid: 'reviewValid',
      soon: 'reviewSoon',
      overdue: 'reviewOverdue',
    } satisfies Record<(typeof REVIEW_STATES)[number], ReportTextKey>,
  },
  'workforce.view': {
    texts: {
      attention: 'viewAttention',
      expired: 'expired',
      expiring: 'expiring',
      all: 'viewAll',
    } satisfies Record<(typeof COMPLIANCE_VIEWS)[number], ReportTextKey>,
  },
  'workforce.kind': { group: 'recordKind', values: RECORD_KINDS, many: true },
};
/** The register without a choice shows this one (the first of its list). */
export const DEFAULT_VIEWS: Partial<Record<ListReportKey, string>> = {
  'permits.register': PERMIT_VIEWS[0],
  'actions.register': ACTION_VIEWS[0],
  'workforce.compliance': COMPLIANCE_VIEWS[0],
};

/** The same words as the report's own filter line. */
const LABELS: Record<string, ReportTextKey> = {
  projects: 'projects',
  template: 'template',
  category: 'category',
  inspector: 'inspector',
  owner: 'owner',
  place: 'place',
  status: 'status',
  severity: 'severity',
  family: 'family',
  type: 'type',
  environment: 'environmental',
  priority: 'priority',
  source: 'source',
  view: 'view',
  kind: 'kind',
  band: 'remainingRisk',
  review: 'state',
};

const fixedOf = (key: ListReportKey, name: string): Words | undefined =>
  FIXED[`${key}.${name}`] ?? FIXED[`${key.split('.')[0] ?? ''}.${name}`];

const NONE = (): Promise<FilterOption[]> => Promise.resolve([]);

/** US-066 – US-068, US-113, US-114: the filters of a report in the panel of US-080. */
export function useReportFilterDefs(
  key: ListReportKey,
  info: ReportInfoDto,
  projects: ReportListDto['projects'],
  onlyProject: string | null,
): FilterDef[] {
  const locale = useLocale();
  const { user } = useAuth();
  const personal = hasPermission(user, 'workforce.personal.view');
  const fields = useMemo(() => reportFilterFields(key), [key]);
  const [module] = key.split('.');
  const anyProject = info.projectIds[0] ?? null;

  const templates = useOptions(
    useCallback(async () => {
      if (!fields.includes('template')) return NONE();
      if (module === 'permits')
        // The company's templates are the same in each of its projects.
        return anyProject
          ? (await permitsService.templates(anyProject)).map(({ id, name }) => ({
              value: id,
              label: localized(name, locale),
            }))
          : NONE();
      return (await templatesService.list()).items.map((item) => ({
        value: item.id,
        label: localized({ en: item.nameEn, ar: item.nameAr }, locale),
      }));
    }, [fields, module, anyProject, locale]),
  );
  const categories = useOptions(
    useCallback(
      async () =>
        module === 'inspections' && fields.includes('category')
          ? (await templatesService.categories()).map((item) => ({
              value: item.id,
              label: localized({ en: item.nameEn, ar: item.nameAr }, locale),
            }))
          : NONE(),
      [fields, module, locale],
    ),
  );
  const eventTypes = useOptions(
    useCallback(
      async () =>
        module === 'safety_events'
          ? (await safetySettingsService.get()).types.map((item) => ({
              value: item.id,
              label: localized({ en: item.nameEn, ar: item.nameAr }, locale),
            }))
          : NONE(),
      [module, locale],
    ),
  );
  const people = useOptions(
    useCallback(
      () => (fields.includes('inspector') || fields.includes('owner') ? loadPeople() : NONE()),
      [fields],
    ),
  );
  const places = useOptions(
    useCallback(
      () => (onlyProject && fields.includes('place') ? loadPlaces(onlyProject) : NONE()),
      [fields, onlyProject],
    ),
  );

  return useMemo(() => {
    const labelOf = (name: string) =>
      reportText(
        module === 'safety_events' && name === 'type'
          ? 'eventType'
          : module === 'workforce' && name === 'kind'
            ? 'recordType'
            : (LABELS[name] ?? 'filters'),
        locale,
      );
    const defs: FilterDef[] = [];
    if (info.projectIds.length > (info.company ? 0 : 1))
      defs.push({
        kind: 'multi',
        name: 'projects',
        label: labelOf('projects'),
        options: projects
          .filter(({ id }) => info.projectIds.includes(id))
          .map(({ id, code, name }) => ({ value: id, label: `\u2066${code}\u2069 · ${name}` })),
      });
    for (const name of fields) {
      const label = labelOf(name);
      const words = fixedOf(key, name);
      if (words && 'texts' in words) {
        const usual = name === 'view' ? DEFAULT_VIEWS[key] : undefined;
        defs.push({
          kind: 'select',
          name,
          label,
          ...(usual ? { usual } : {}),
          options: Object.entries(words.texts).map(([value, text]) => ({
            value,
            label: reportText(text, locale),
          })),
        });
      } else if (words) {
        const values = words.values.filter(
          // O-339: without personal data the report has neither of these.
          (value) =>
            module !== 'workforce' || personal || (value !== 'medical' && value !== 'document'),
        );
        defs.push({
          kind: words.many ? 'multi' : 'select',
          name,
          label,
          options: values.map((value) => ({
            value,
            label: reportLabel(words.group, value, locale),
          })),
        });
      } else if (name !== 'place' || onlyProject) {
        const loaded: Record<string, FilterOption[] | null> = {
          template: templates,
          category: categories,
          type: eventTypes,
          inspector: people,
          owner: people,
          place: places,
        };
        defs.push({ kind: 'select', name, label, options: loaded[name] ?? null, partial: true });
      }
    }
    return defs;
  }, [
    key, module, locale, personal, fields, info, projects, onlyProject,
    templates, categories, eventTypes, people, places,
  ]);
}
