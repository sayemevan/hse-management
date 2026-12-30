import type {
  EnvironmentOverviewDto,
  RecordActionRequest,
  UpdateWasteRecordRequest,
  WasteFileKind,
  WasteOptionsDto,
  WastePageDto,
  WasteRecordDto,
  WasteRecordRequest,
  WasteTypeDto,
  WasteTypeRequest,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const enc = encodeURIComponent;
const base = (projectId: string) => `/projects/${enc(projectId)}/waste-records`;
const one = (projectId: string, id: string, suffix = '') => `${base(projectId)}/${enc(id)}${suffix}`;

const get = async <T>(path: string): Promise<T> => (await authorizedRequest<T>(path)).data;
const send = async <T>(
  path: string,
  body?: unknown,
  method: 'POST' | 'PATCH' | 'DELETE' = 'POST',
): Promise<T> =>
  (await authorizedRequest<T>(path, { method, ...(body === undefined ? {} : { body }) })).data;

/** US-105. */
export const environmentService = {
  overview: (projectId: string) =>
    get<EnvironmentOverviewDto>(`/projects/${enc(projectId)}/environment/overview`),
};

/** US-103. */
export const wasteService = {
  list: (projectId: string, filters: Record<string, unknown>) =>
    get<WastePageDto>(`${base(projectId)}${queryString(filters)}`),
  options: (projectId: string) => get<WasteOptionsDto>(`${base(projectId)}/options`),
  get: (projectId: string, id: string) => get<WasteRecordDto>(one(projectId, id)),
  create: (projectId: string, body: WasteRecordRequest) => send<WasteRecordDto>(base(projectId), body),
  update: (projectId: string, id: string, body: UpdateWasteRecordRequest) =>
    send<WasteRecordDto>(one(projectId, id), body, 'PATCH'),
  void: (projectId: string, id: string, version: number, reason: string) =>
    send<WasteRecordDto>(one(projectId, id, '/void'), { version, reason }),
  raiseAction: (projectId: string, id: string, body: RecordActionRequest) =>
    send<WasteRecordDto>(one(projectId, id, '/actions'), body),
  async addFile(projectId: string, id: string, file: File, kind: WasteFileKind) {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    return (
      await authorizedRequest<WasteRecordDto>(one(projectId, id, '/files'), { method: 'POST', body: form })
    ).data;
  },
  removeFile: (projectId: string, id: string, fileId: string) =>
    send<WasteRecordDto>(one(projectId, id, `/files/${enc(fileId)}`), undefined, 'DELETE'),
  file: (projectId: string, id: string, fileId: string) =>
    authorizedBlob(one(projectId, id, `/files/${enc(fileId)}`)),
};

/** O-292: Settings → Environment. */
export const wasteTypesService = {
  list: async () =>
    (await get<{ types: WasteTypeDto[] }>('/environment-settings/waste-types')).types,
  create: (body: WasteTypeRequest) => send<WasteTypeDto>('/environment-settings/waste-types', body),
  update: (id: string, body: WasteTypeRequest) =>
    send<WasteTypeDto>(`/environment-settings/waste-types/${enc(id)}`, body, 'PATCH'),
  setStatus: (id: string, status: 'active' | 'retired') =>
    send<WasteTypeDto>(
      `/environment-settings/waste-types/${enc(id)}/${status === 'retired' ? 'retire' : 'reactivate'}`,
    ),
};
