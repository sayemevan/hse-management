import type {
  AddAttendeesRequest,
  CreateToolboxTalkRequest,
  MyToolboxTalksPageDto,
  MyToolboxTalkTab,
  TimelinePageDto,
  ToolboxTalkActionRequest,
  ToolboxTalkDto,
  ToolboxTalkFileKind,
  ToolboxTalkFilter,
  ToolboxTalkPageDto,
  ToolboxTalkRiskAssessmentOptionDto,
  ToolboxTalkTopicDto,
  ToolboxTalkTopicRequest,
  ToolboxTalkTransitionRequest,
  ToolboxTalkWarningDto,
  UpdateAttendeeRequest,
  UpdateToolboxTalkRequest,
  UpdateToolboxTalkTopicRequest,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const enc = encodeURIComponent;
const base = (projectId: string) => `/projects/${enc(projectId)}/toolbox-talks`;
const one = (projectId: string, id: string, suffix = '') => `${base(projectId)}/${enc(id)}${suffix}`;
const topic = (id: string, suffix = '') => `/toolbox-talk-settings/topics/${enc(id)}${suffix}`;

export function toolboxTalkHref(projectId: string, id: string): string {
  return `/projects/${projectId}/toolbox-talks/${id}`;
}

export interface ToolboxTalkWorkerOption {
  id: string;
  name: string;
  altName: string | null;
  employeeId: string | null;
  employer: string;
  warnings: ToolboxTalkWarningDto[];
}

export interface ToolboxTalkFilters {
  filter?: ToolboxTalkFilter | null;
  search?: string;
  category?: string;
  mine?: boolean;
  all?: boolean;
  attendee?: string;
  limit?: number;
  offset?: number;
}

/** US-086 (O-234): the company topic library. */
export const toolboxTalkTopicsService = {
  async list(): Promise<ToolboxTalkTopicDto[]> {
    return (await authorizedRequest<ToolboxTalkTopicDto[]>('/toolbox-talk-settings/topics')).data;
  },
  async create(body: ToolboxTalkTopicRequest): Promise<ToolboxTalkTopicDto> {
    return (await authorizedRequest<ToolboxTalkTopicDto>('/toolbox-talk-settings/topics', { method: 'POST', body })).data;
  },
  async update(id: string, body: UpdateToolboxTalkTopicRequest): Promise<ToolboxTalkTopicDto> {
    return (await authorizedRequest<ToolboxTalkTopicDto>(topic(id), { method: 'PATCH', body })).data;
  },
  async setStatus(id: string, status: 'active' | 'retired'): Promise<ToolboxTalkTopicDto> {
    return (
      await authorizedRequest<ToolboxTalkTopicDto>(topic(id, status === 'retired' ? '/retire' : '/reactivate'), {
        method: 'POST',
      })
    ).data;
  },
  async setFile(id: string, file: File): Promise<ToolboxTalkTopicDto> {
    const form = new FormData();
    form.append('file', file);
    return (await authorizedRequest<ToolboxTalkTopicDto>(topic(id, '/file'), { method: 'POST', body: form })).data;
  },
};

/** PLT-37, US-086 – US-090. */
export const toolboxTalksService = {
  async topics(projectId: string, search = ''): Promise<ToolboxTalkTopicDto[]> {
    return (
      await authorizedRequest<ToolboxTalkTopicDto[]>(
        `/projects/${enc(projectId)}/toolbox-talk-topics${queryString({ search })}`,
      )
    ).data;
  },
  topicFile(projectId: string, topicId: string): Promise<Blob> {
    return authorizedBlob(`/projects/${enc(projectId)}/toolbox-talk-topics/${enc(topicId)}/file`);
  },
  async riskAssessments(projectId: string, search = ''): Promise<ToolboxTalkRiskAssessmentOptionDto[]> {
    return (
      await authorizedRequest<ToolboxTalkRiskAssessmentOptionDto[]>(
        `/projects/${enc(projectId)}/toolbox-talk-risk-assessments${queryString({ search })}`,
      )
    ).data;
  },
  async workforce(projectId: string, date: string, search = ''): Promise<ToolboxTalkWorkerOption[]> {
    return (
      await authorizedRequest<ToolboxTalkWorkerOption[]>(
        `/projects/${enc(projectId)}/toolbox-talk-workforce${queryString({ date, search })}`,
      )
    ).data;
  },
  async list(
    projectId: string,
    filters: ToolboxTalkFilters | Record<string, unknown>,
  ): Promise<ToolboxTalkPageDto> {
    return (await authorizedRequest<ToolboxTalkPageDto>(`${base(projectId)}${queryString({ ...filters })}`)).data;
  },
  async mine(tab: MyToolboxTalkTab): Promise<MyToolboxTalksPageDto> {
    return (await authorizedRequest<MyToolboxTalksPageDto>(`/me/toolbox-talks${queryString({ tab })}`)).data;
  },
  async create(projectId: string, body: CreateToolboxTalkRequest): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(base(projectId), { method: 'POST', body })).data;
  },
  async get(projectId: string, id: string): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id))).data;
  },
  async update(projectId: string, id: string, body: UpdateToolboxTalkRequest): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id), { method: 'PATCH', body })).data;
  },
  async setRiskAssessments(projectId: string, id: string, revisionIds: string[]): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/risk-assessments'), {
        method: 'PUT',
        body: { revisionIds },
      })
    ).data;
  },
  async addAttendees(projectId: string, id: string, body: AddAttendeesRequest): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/attendees'), { method: 'POST', body })).data;
  },
  async markExpected(projectId: string, id: string, markExpected: 'present' | 'absent'): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/attendees/mark'), {
        method: 'POST',
        body: { markExpected },
      })
    ).data;
  },
  async updateAttendee(
    projectId: string,
    id: string,
    attendeeId: string,
    body: UpdateAttendeeRequest,
  ): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, `/attendees/${enc(attendeeId)}`), {
        method: 'PATCH',
        body,
      })
    ).data;
  },
  async removeAttendee(projectId: string, id: string, attendeeId: string): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, `/attendees/${enc(attendeeId)}`), { method: 'DELETE' })
    ).data;
  },
  async sign(
    projectId: string,
    id: string,
    image: Blob,
    target: { attendeeId: string } | { role: 'conductor' },
  ): Promise<ToolboxTalkDto> {
    const form = new FormData();
    form.append('file', new File([image], 'signature.png', { type: 'image/png' }));
    if ('attendeeId' in target) form.append('attendeeId', target.attendeeId);
    else form.append('role', 'conductor');
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/signatures'), { method: 'POST', body: form }))
      .data;
  },
  async unable(projectId: string, id: string, attendeeId: string, reason: string): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/signatures/unable'), {
        method: 'POST',
        body: { attendeeId, reason },
      })
    ).data;
  },
  async conductorConfirm(projectId: string, id: string): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/signatures/conductor-confirm'), { method: 'POST' })
    ).data;
  },
  async clearSignature(projectId: string, id: string, signatureId: string): Promise<ToolboxTalkDto> {
    return (
      await authorizedRequest<ToolboxTalkDto>(one(projectId, id, `/signatures/${enc(signatureId)}`), {
        method: 'DELETE',
      })
    ).data;
  },
  signatureImage(projectId: string, id: string, signatureId: string): Promise<Blob> {
    return authorizedBlob(one(projectId, id, `/signatures/${enc(signatureId)}/image`));
  },
  async confirm(projectId: string, id: string): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/confirm'), { method: 'POST' })).data;
  },
  async addFile(
    projectId: string,
    id: string,
    file: File,
    kind: ToolboxTalkFileKind,
    caption: string,
  ): Promise<ToolboxTalkDto> {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    if (caption.trim()) form.append('caption', caption.trim());
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/files'), { method: 'POST', body: form })).data;
  },
  async removeFile(projectId: string, id: string, fileId: string): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, `/files/${enc(fileId)}`), { method: 'DELETE' }))
      .data;
  },
  file(projectId: string, id: string, fileId: string): Promise<Blob> {
    return authorizedBlob(one(projectId, id, `/files/${enc(fileId)}`));
  },
  async transition(projectId: string, id: string, body: ToolboxTalkTransitionRequest): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/transitions'), { method: 'POST', body })).data;
  },
  async addendum(projectId: string, id: string, text: string): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/addenda'), { method: 'POST', body: { text } }))
      .data;
  },
  async raiseAction(projectId: string, id: string, body: ToolboxTalkActionRequest): Promise<ToolboxTalkDto> {
    return (await authorizedRequest<ToolboxTalkDto>(one(projectId, id, '/actions'), { method: 'POST', body })).data;
  },
  async history(projectId: string, id: string): Promise<TimelinePageDto> {
    return (await authorizedRequest<TimelinePageDto>(one(projectId, id, '/history'))).data;
  },
};
