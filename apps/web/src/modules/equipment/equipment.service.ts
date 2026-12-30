import type {
  AssignEquipmentRequest,
  EquipmentCategoryDto,
  EquipmentCategoryRequest,
  EquipmentCertificateRequest,
  EquipmentDto,
  EquipmentEvidenceDto,
  EquipmentHistoryGroup,
  EquipmentHoldActionRequest,
  EquipmentInspectionDto,
  EquipmentMaintenanceRequest,
  EquipmentOptionsDto,
  EquipmentPageDto,
  EquipmentSettingsDto,
  EquipmentSummaryDto,
  PlaceSelection,
  RegisterEquipmentRequest,
  ReleaseHoldRequest,
  RetireEquipmentRequest,
  TimelinePageDto,
  UpdateEquipmentRequest,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const enc = encodeURIComponent;
/** Opened from a project, or from the company register (`null`). */
const base = (projectId: string | null) =>
  projectId ? `/projects/${enc(projectId)}/equipment` : '/equipment';
const one = (projectId: string | null, id: string, suffix = '') =>
  `${base(projectId)}/${enc(id)}${suffix}`;

const get = async <T>(path: string): Promise<T> => (await authorizedRequest<T>(path)).data;
const send = async <T>(
  path: string,
  body?: unknown,
  method: 'POST' | 'PATCH' | 'DELETE' = 'POST',
): Promise<T> =>
  (await authorizedRequest<T>(path, { method, ...(body === undefined ? {} : { body }) })).data;
const upload = async <T>(path: string, file: File): Promise<T> => {
  const form = new FormData();
  form.append('file', file);
  return (await authorizedRequest<T>(path, { method: 'POST', body: form })).data;
};

export interface ScheduleBody {
  templateId: string;
  unit: 'day' | 'month';
  count: number;
  noticeDays: number;
  firstDueOn: string;
}

/** PLT-40, US-095 – US-100. */
export const equipmentService = {
  list: (projectId: string | null, filters: Record<string, unknown>) =>
    get<EquipmentPageDto>(`${base(projectId)}${queryString(filters)}`),
  options: (projectId: string | null) => get<EquipmentOptionsDto>(`${base(projectId)}/options`),
  lookup: (projectId: string, code: string) =>
    get<EquipmentSummaryDto>(`${base(projectId)}/lookup${queryString({ code })}`),
  register: (projectId: string, body: RegisterEquipmentRequest) =>
    send<EquipmentDto>(base(projectId), body),
  assign: (projectId: string, body: AssignEquipmentRequest) =>
    send<EquipmentDto>(`${base(projectId)}/assign`, body),
  get: (projectId: string | null, id: string) => get<EquipmentDto>(one(projectId, id)),
  update: (projectId: string | null, id: string, body: UpdateEquipmentRequest) =>
    send<EquipmentDto>(one(projectId, id), body, 'PATCH'),
  changePlace: (projectId: string, id: string, place: PlaceSelection) =>
    send<EquipmentDto>(one(projectId, id, '/assignment'), { place }, 'PATCH'),
  async endAssignment(projectId: string, id: string, toOn: string): Promise<void> {
    await authorizedRequest(one(projectId, id, '/end-assignment'), {
      method: 'POST',
      body: { toOn },
    });
  },
  retire: (id: string, body: RetireEquipmentRequest) =>
    send<EquipmentDto>(one(null, id, '/retire'), body),
  reactivate: (id: string, version: number) =>
    send<EquipmentDto>(one(null, id, '/reactivate'), { version }),
  addPhoto: (projectId: string | null, id: string, file: File) =>
    upload<EquipmentDto>(one(projectId, id, '/files'), file),
  removePhoto: (projectId: string | null, id: string, fileId: string) =>
    send<EquipmentDto>(one(projectId, id, `/files/${enc(fileId)}`), undefined, 'DELETE'),
  file: (projectId: string | null, id: string, fileId: string) =>
    authorizedBlob(one(projectId, id, `/files/${enc(fileId)}`)),

  addSchedule: (projectId: string | null, id: string, body: ScheduleBody) =>
    send<EquipmentDto>(one(projectId, id, '/schedules'), body),
  changeSchedule: (
    projectId: string | null,
    id: string,
    scheduleId: string,
    body: Pick<ScheduleBody, 'unit' | 'count' | 'noticeDays'> & { version: number },
  ) => send<EquipmentDto>(one(projectId, id, `/schedules/${enc(scheduleId)}`), body, 'PATCH'),
  stopSchedule: (projectId: string | null, id: string, scheduleId: string) =>
    send<EquipmentDto>(one(projectId, id, `/schedules/${enc(scheduleId)}/stop`)),

  addCertificate: (
    projectId: string | null,
    id: string,
    body: EquipmentCertificateRequest,
    replaces?: string,
  ) =>
    send<{ id: string }>(
      one(projectId, id, replaces ? `/certificates/${enc(replaces)}/renew` : '/certificates'),
      body,
    ),
  certificateFile: (projectId: string | null, id: string, certificateId: string, file: File) =>
    upload<EquipmentDto>(one(projectId, id, `/certificates/${enc(certificateId)}/file`), file),
  voidCertificate: (projectId: string | null, id: string, certificateId: string, reason: string) =>
    send<EquipmentDto>(one(projectId, id, `/certificates/${enc(certificateId)}/void`), { reason }),

  addMaintenance: (projectId: string | null, id: string, body: EquipmentMaintenanceRequest) =>
    send<{ id: string }>(one(projectId, id, '/maintenance'), body),
  maintenanceFile: (projectId: string | null, id: string, recordId: string, file: File) =>
    upload<EquipmentDto>(one(projectId, id, `/maintenance/${enc(recordId)}/files`), file),
  voidMaintenance: (projectId: string | null, id: string, recordId: string, reason: string) =>
    send<EquipmentDto>(one(projectId, id, `/maintenance/${enc(recordId)}/void`), { reason }),

  reportUnsafe: (projectId: string, id: string, description: string) =>
    send<{ id: string }>(one(projectId, id, '/report-unsafe'), { description }),
  holdFile: (projectId: string, id: string, holdId: string, file: File) =>
    upload<EquipmentDto>(one(projectId, id, `/holds/${enc(holdId)}/files`), file),
  evidence: (projectId: string | null, id: string, holdId: string) =>
    get<EquipmentEvidenceDto>(one(projectId, id, `/holds/${enc(holdId)}/evidence`)),
  release: (projectId: string | null, id: string, holdId: string, body: ReleaseHoldRequest) =>
    send<EquipmentDto>(one(projectId, id, `/holds/${enc(holdId)}/release`), body),
  raiseAction: (projectId: string, id: string, holdId: string, body: EquipmentHoldActionRequest) =>
    send<EquipmentDto>(one(projectId, id, `/holds/${enc(holdId)}/actions`), body),

  inspections: (projectId: string | null, id: string) =>
    get<EquipmentInspectionDto[]>(one(projectId, id, '/inspections')),
  history: (
    projectId: string | null,
    id: string,
    group: EquipmentHistoryGroup | '',
    before: string | null,
  ) => get<TimelinePageDto>(one(projectId, id, `/history${queryString({ group, before })}`)),
};

/** US-095: categories (settings). */
export const equipmentSettingsService = {
  get: () => get<EquipmentSettingsDto>('/equipment-settings/categories'),
  create: (body: EquipmentCategoryRequest) =>
    send<EquipmentCategoryDto>('/equipment-settings/categories', body),
  update: (id: string, body: EquipmentCategoryRequest) =>
    send<EquipmentCategoryDto>(`/equipment-settings/categories/${enc(id)}`, body, 'PATCH'),
  setStatus: (id: string, status: 'active' | 'retired') =>
    send<EquipmentCategoryDto>(
      `/equipment-settings/categories/${enc(id)}/${status === 'retired' ? 'retire' : 'reactivate'}`,
    ),
};
