import type {
  AddParticipantsRequest,
  ContactGroup,
  ContactRequest,
  CreateDrillRequest,
  DrillCrewDto,
  DrillDto,
  DrillOptionsDto,
  DrillPageDto,
  DrillTransitionRequest,
  EmergencyEquipmentDto,
  EmergencyOverviewDto,
  EmergencyPersonOptionDto,
  EmergencyPlanDto,
  EmergencyPlanPageDto,
  PlanLanguage,
  PlanTransitionRequest,
  ProjectContactDto,
  RecordActionRequest,
  ResponseDto,
  ResponseEntryDto,
  ResponseEntryRequest,
  ResponsePageDto,
  ResponseTransitionRequest,
  SavePlanRequest,
  StartResponseRequest,
  UpdateDrillRequest,
  UpdateParticipantRequest,
  UpdateResponseRequest,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const enc = encodeURIComponent;
const base = (projectId: string) => `/projects/${enc(projectId)}/emergency`;

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const get = async <T>(path: string): Promise<T> => (await authorizedRequest<T>(path)).data;
const send = async <T>(method: Method, path: string, body?: unknown): Promise<T> =>
  (await authorizedRequest<T>(path, { method, ...(body === undefined ? {} : { body }) })).data;
const upload = async <T>(path: string, file: File): Promise<T> => {
  const form = new FormData();
  form.append('file', file);
  return (await authorizedRequest<T>(path, { method: 'POST', body: form })).data;
};

/** PLT-42, US-108. */
export const emergencyService = {
  overview: (projectId: string) => get<EmergencyOverviewDto>(base(projectId)),
  equipment: (projectId: string, filters: { category?: string; attention?: boolean }) =>
    get<EmergencyEquipmentDto>(`${base(projectId)}/equipment${queryString(filters)}`),
};

/** US-106: every change answers with the whole list. */
const contactItems = async (method: Method, path: string, body?: unknown) =>
  (await send<{ items: ProjectContactDto[] }>(method, path, body)).items;
export const contactsService = {
  list: async (projectId: string) =>
    (await get<{ items: ProjectContactDto[] }>(`${base(projectId)}/contacts`)).items,
  people: async (projectId: string, search: string) =>
    (
      await get<{ items: EmergencyPersonOptionDto[] }>(
        `${base(projectId)}/contacts/people${queryString({ search })}`,
      )
    ).items,
  add: (projectId: string, body: ContactRequest) =>
    contactItems('POST', `${base(projectId)}/contacts`, body),
  update: (projectId: string, id: string, body: ContactRequest) =>
    contactItems('PATCH', `${base(projectId)}/contacts/${enc(id)}`, body),
  remove: (projectId: string, id: string, version: number) =>
    contactItems('DELETE', `${base(projectId)}/contacts/${enc(id)}${queryString({ version })}`),
  reorder: (projectId: string, group: ContactGroup, ids: string[]) =>
    contactItems('PUT', `${base(projectId)}/contacts/order`, { group, ids }),
  copy: (projectId: string, fromProjectId: string, contactIds: string[]) =>
    contactItems('POST', `${base(projectId)}/contacts/copy`, { fromProjectId, contactIds }),
};

/** US-107. */
const revision = (projectId: string, id: string, suffix = '') =>
  `${base(projectId)}/plan/${enc(id)}${suffix}`;
export const planService = {
  page: (projectId: string) => get<EmergencyPlanPageDto>(`${base(projectId)}/plan`),
  get: (projectId: string, id: string) => get<EmergencyPlanDto>(revision(projectId, id)),
  create: (projectId: string, language?: PlanLanguage) =>
    send<EmergencyPlanDto>('POST', `${base(projectId)}/plan`, language ? { language } : {}),
  save: (projectId: string, id: string, body: SavePlanRequest) =>
    send<EmergencyPlanDto>('PUT', revision(projectId, id), body),
  discard: (projectId: string, id: string) =>
    send<EmergencyPlanPageDto>('DELETE', revision(projectId, id)),
  transition: (projectId: string, id: string, body: PlanTransitionRequest) =>
    send<EmergencyPlanDto>('POST', revision(projectId, id, '/transitions'), body),
  confirm: (projectId: string, id: string, body: { version: number; reviewOn: string; note: string }) =>
    send<EmergencyPlanDto>('POST', revision(projectId, id, '/confirm'), body),
  addFile: (projectId: string, id: string, file: File) =>
    upload<EmergencyPlanDto>(revision(projectId, id, '/files'), file),
  removeFile: (projectId: string, id: string, fileId: string) =>
    send<EmergencyPlanDto>('DELETE', revision(projectId, id, `/files/${enc(fileId)}`)),
  file: (projectId: string, id: string, fileId: string) =>
    authorizedBlob(revision(projectId, id, `/files/${enc(fileId)}`)),
};

/** Improvements and files work the same on a drill and on a response log. */
export interface RecordService<T> {
  addImprovement: (projectId: string, id: string, text: string) => Promise<T>;
  updateImprovement: (
    projectId: string,
    id: string,
    improvementId: string,
    body: { text?: string; noActionReason?: string | null },
  ) => Promise<T>;
  removeImprovement: (projectId: string, id: string, improvementId: string) => Promise<T>;
  raiseAction: (
    projectId: string,
    id: string,
    improvementId: string,
    body: RecordActionRequest,
  ) => Promise<T>;
  addFile: (projectId: string, id: string, file: File) => Promise<T>;
  removeFile: (projectId: string, id: string, fileId: string) => Promise<T>;
  file: (projectId: string, id: string, fileId: string) => Promise<Blob>;
}
const record = (kind: 'drills' | 'responses', projectId: string, id: string, suffix = '') =>
  `${base(projectId)}/${kind}/${enc(id)}${suffix}`;
function recordService<T>(kind: 'drills' | 'responses'): RecordService<T> {
  return {
    addImprovement: (p, id, text) => send<T>('POST', record(kind, p, id, '/improvements'), { text }),
    updateImprovement: (p, id, improvementId, body) =>
      send<T>('PATCH', record(kind, p, id, `/improvements/${enc(improvementId)}`), body),
    removeImprovement: (p, id, improvementId) =>
      send<T>('DELETE', record(kind, p, id, `/improvements/${enc(improvementId)}`)),
    raiseAction: (p, id, improvementId, body) =>
      send<T>('POST', record(kind, p, id, `/improvements/${enc(improvementId)}/actions`), body),
    addFile: (p, id, file) => upload<T>(record(kind, p, id, '/files'), file),
    removeFile: (p, id, fileId) => send<T>('DELETE', record(kind, p, id, `/files/${enc(fileId)}`)),
    file: (p, id, fileId) => authorizedBlob(record(kind, p, id, `/files/${enc(fileId)}`)),
  };
}

/** US-109. */
export const drillsService = {
  ...recordService<DrillDto>('drills'),
  list: (projectId: string, filters: Record<string, unknown>) =>
    get<DrillPageDto>(`${base(projectId)}/drills${queryString(filters)}`),
  options: (projectId: string) => get<DrillOptionsDto>(`${base(projectId)}/drills/options`),
  get: (projectId: string, id: string) => get<DrillDto>(record('drills', projectId, id)),
  create: (projectId: string, body: CreateDrillRequest) =>
    send<DrillDto>('POST', `${base(projectId)}/drills`, body),
  update: (projectId: string, id: string, body: UpdateDrillRequest) =>
    send<DrillDto>('PATCH', record('drills', projectId, id), body),
  transition: (projectId: string, id: string, body: DrillTransitionRequest) =>
    send<DrillDto>('POST', record('drills', projectId, id, '/transitions'), body),
  crew: (projectId: string, id: string, search: string) =>
    get<DrillCrewDto>(record('drills', projectId, id, `/crew${queryString({ search })}`)),
  addParticipants: (projectId: string, id: string, body: AddParticipantsRequest) =>
    send<DrillDto>('POST', record('drills', projectId, id, '/participants'), body),
  markRest: (projectId: string, id: string) =>
    send<DrillDto>('PATCH', record('drills', projectId, id, '/participants')),
  updateParticipant: (
    projectId: string,
    id: string,
    participantId: string,
    body: UpdateParticipantRequest,
  ) =>
    send<DrillDto>('PATCH', record('drills', projectId, id, `/participants/${enc(participantId)}`), body),
  removeParticipant: (projectId: string, id: string, participantId: string) =>
    send<DrillDto>('DELETE', record('drills', projectId, id, `/participants/${enc(participantId)}`)),
};

/** US-110. */
export const responsesService = {
  ...recordService<ResponseDto>('responses'),
  list: (projectId: string, filters: Record<string, unknown>) =>
    get<ResponsePageDto>(`${base(projectId)}/responses${queryString(filters)}`),
  get: (projectId: string, id: string) => get<ResponseDto>(record('responses', projectId, id)),
  start: (projectId: string, body: StartResponseRequest) =>
    send<ResponseDto>('POST', `${base(projectId)}/responses`, body),
  update: (projectId: string, id: string, body: UpdateResponseRequest) =>
    send<ResponseDto>('PATCH', record('responses', projectId, id), body),
  transition: (projectId: string, id: string, body: ResponseTransitionRequest) =>
    send<ResponseDto>('POST', record('responses', projectId, id, '/transitions'), body),
  entries: async (projectId: string, id: string, after: number) =>
    (
      await get<{ items: ResponseEntryDto[] }>(
        record('responses', projectId, id, `/entries${queryString({ after })}`),
      )
    ).items,
  addEntry: async (projectId: string, id: string, body: ResponseEntryRequest) =>
    (
      await send<{ items: ResponseEntryDto[] }>(
        'POST',
        record('responses', projectId, id, '/entries'),
        body,
      )
    ).items,
};
