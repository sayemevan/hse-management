import type { z } from 'zod';

import { actionListQuerySchema } from '../actions/action-contracts';
import { drillListQuerySchema } from '../emergency/emergency-contracts';
import { wasteListQuerySchema } from '../environment/environment-contracts';
import {
  equipmentListQuerySchema,
  equipmentRegisterQuerySchema,
} from '../equipment/equipment-contracts';
import { inspectionListQuerySchema } from '../inspections/inspection-contracts';
import { permitListQuerySchema } from '../permits/permit-contracts';
import { projectListQuerySchema } from '../projects/project-contracts';
import { riskAssessmentListQuerySchema } from '../risk-assessments/risk-assessment-contracts';
import { safetyEventListQuerySchema } from '../safety-events/safety-event-contracts';
import { toolboxTalkListQuerySchema } from '../toolbox-talks/toolbox-talk-contracts';
import { workforceListQuerySchema } from '../workforce/workforce-contracts';

const paging = { offset: true, limit: true } as const;

/**
 * US-070: the lists that can be taken along as an Excel file. Each has the filters of its list's
 * own request, so the file holds the rows the list shows.
 */
export const LIST_EXPORTS = {
  'actions.list': actionListQuerySchema.omit({ cursor: true }).strict(),
  'inspections.list': inspectionListQuerySchema.omit(paging).strict(),
  'permits.list': permitListQuerySchema.omit(paging).strict(),
  'safety_events.list': safetyEventListQuerySchema.omit(paging).strict(),
  'risk_assessments.list': riskAssessmentListQuerySchema.omit(paging).strict(),
  'toolbox_talks.list': toolboxTalkListQuerySchema.omit(paging).strict(),
  'waste.register': wasteListQuerySchema.omit(paging).strict(),
  'drills.register': drillListQuerySchema.omit(paging).strict(),
  'equipment.list': equipmentListQuerySchema.omit(paging).strict(),
  /** The company's register, with the items of every project and of none. */
  'equipment.register': equipmentRegisterQuerySchema.omit(paging).strict(),
  'workforce.list': workforceListQuerySchema.omit({ page: true }).strict(),
  'projects.list': projectListQuerySchema.omit({ page: true, pageSize: true }).strict(),
} as const satisfies Record<string, z.ZodType>;

export type ListExportKey = keyof typeof LIST_EXPORTS;
export type ListExportFilters<K extends ListExportKey> = z.output<(typeof LIST_EXPORTS)[K]>;
export const LIST_EXPORT_KEYS = Object.keys(LIST_EXPORTS) as ListExportKey[];

export function isListExport(key: string): key is ListExportKey {
  return key in LIST_EXPORTS;
}

/** What a person needs in the project, beside `projects.reports.create`. */
export const PROJECT_EXPORT_PERMISSIONS = {
  'actions.list': 'projects.actions.view',
  'inspections.list': 'projects.inspections.view',
  'permits.list': 'projects.permits.view',
  'safety_events.list': 'projects.safety_events.view',
  'risk_assessments.list': 'projects.risk_assessments.view',
  'toolbox_talks.list': 'projects.toolbox_talks.view',
  'waste.register': 'projects.waste.view',
  'drills.register': 'projects.emergency.view',
  'equipment.list': 'projects.equipment.view',
} as const satisfies Partial<Record<ListExportKey, string>>;
export type ProjectExportKey = keyof typeof PROJECT_EXPORT_PERMISSIONS;

/** The company permission beside `reports.workforce.create`. */
export const COMPANY_EXPORT_PERMISSIONS = {
  'workforce.list': 'workforce.view',
  'equipment.register': 'equipment.manage',
} as const satisfies Partial<Record<ListExportKey, string>>;
