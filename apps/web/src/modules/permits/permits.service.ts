import type {
  CommentDto,
  CommentPageDto,
  CreatePermitTemplateRequest,
  MyPermitsPageDto,
  MyPermitTab,
  PermitActionRequest,
  PermitBoardDto,
  PermitCheckAnswer,
  PermitCrewMemberInput,
  PermitDto,
  PermitNearbyDto,
  PermitPageDto,
  PermitRiskAssessmentOptionDto,
  PermitTemplateContent,
  PermitTemplateDto,
  PermitTemplateListDto,
  PermitTemplateOptionDto,
  PermitTransitionRequest,
  TimelinePageDto,
  UpdatePermitRequest,
  UpdatePermitTemplateRequest,
} from "@hse/shared";

import { authorizedBlob, authorizedRequest } from "@/modules/auth/auth-session";
import { queryString } from "@/modules/inspections/inspections.service";

const enc = encodeURIComponent;
const base = (projectId: string) => `/projects/${enc(projectId)}/permits`;
const one = (projectId: string, id: string, suffix = "") =>
  `${base(projectId)}/${enc(id)}${suffix}`;
const tpl = (id: string, suffix = "") =>
  `/permit-settings/templates/${enc(id)}${suffix}`;

export function permitHref(projectId: string, id: string): string {
  return `/projects/${projectId}/permits/${id}`;
}

/** US-047: permit templates (settings). */
export const permitTemplatesService = {
  async list(): Promise<PermitTemplateListDto> {
    return (
      await authorizedRequest<PermitTemplateListDto>(
        "/permit-settings/templates",
      )
    ).data;
  },
  async get(id: string): Promise<PermitTemplateDto> {
    return (await authorizedRequest<PermitTemplateDto>(tpl(id))).data;
  },
  async create(body: CreatePermitTemplateRequest): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>("/permit-settings/templates", {
        method: "POST",
        body,
      })
    ).data;
  },
  async update(
    id: string,
    body: UpdatePermitTemplateRequest,
  ): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id), {
        method: "PATCH",
        body,
      })
    ).data;
  },
  async remove(id: string): Promise<void> {
    await authorizedRequest(tpl(id), { method: "DELETE" });
  },
  async openDraft(id: string): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id, "/draft"), {
        method: "POST",
      })
    ).data;
  },
  async saveDraft(
    id: string,
    content: PermitTemplateContent,
    version: number,
  ): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id, "/draft"), {
        method: "PUT",
        body: { content, version },
      })
    ).data;
  },
  async discardDraft(id: string): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id, "/draft"), {
        method: "DELETE",
      })
    ).data;
  },
  async publish(
    id: string,
    version: number,
    changeNote: string,
  ): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id, "/publish"), {
        method: "POST",
        body: { version, changeNote: changeNote.trim() || null },
      })
    ).data;
  },
  async duplicate(id: string): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(tpl(id, "/duplicate"), {
        method: "POST",
      })
    ).data;
  },
  async setStatus(id: string, active: boolean): Promise<PermitTemplateDto> {
    return (
      await authorizedRequest<PermitTemplateDto>(
        tpl(id, active ? "/reactivate" : "/retire"),
        { method: "POST" },
      )
    ).data;
  },
};

/** PLT-36, US-048 – US-052. */
export const permitsService = {
  async templates(projectId: string): Promise<PermitTemplateOptionDto[]> {
    return (
      await authorizedRequest<PermitTemplateOptionDto[]>(
        `/projects/${enc(projectId)}/permit-templates`,
      )
    ).data;
  },
  async riskAssessmentOptions(
    projectId: string,
    search: string,
  ): Promise<PermitRiskAssessmentOptionDto[]> {
    return (
      await authorizedRequest<PermitRiskAssessmentOptionDto[]>(
        `/projects/${enc(projectId)}/permit-risk-assessments${queryString({ search })}`,
      )
    ).data;
  },
  async list(
    projectId: string,
    filters: Record<string, unknown>,
  ): Promise<PermitPageDto> {
    return (
      await authorizedRequest<PermitPageDto>(
        `${base(projectId)}${queryString(filters)}`,
      )
    ).data;
  },
  async board(projectId: string): Promise<PermitBoardDto> {
    return (await authorizedRequest<PermitBoardDto>(`${base(projectId)}/board`))
      .data;
  },
  async mine(tab: MyPermitTab): Promise<MyPermitsPageDto> {
    return (await authorizedRequest<MyPermitsPageDto>(`/me/permits?tab=${tab}`))
      .data;
  },
  async create(
    projectId: string,
    body: { templateId: string } | { copyFrom: string },
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(base(projectId), {
        method: "POST",
        body,
      })
    ).data;
  },
  async get(projectId: string, id: string): Promise<PermitDto> {
    return (await authorizedRequest<PermitDto>(one(projectId, id))).data;
  },
  async update(
    projectId: string,
    id: string,
    body: UpdatePermitRequest,
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(one(projectId, id), {
        method: "PATCH",
        body,
      })
    ).data;
  },
  async setCrew(
    projectId: string,
    id: string,
    version: number,
    crew: PermitCrewMemberInput[],
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(one(projectId, id, "/crew"), {
        method: "PUT",
        body: { version, crew },
      })
    ).data;
  },
  async setRiskAssessments(
    projectId: string,
    id: string,
    version: number,
    revisionIds: string[],
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(
        one(projectId, id, "/risk-assessments"),
        {
          method: "PUT",
          body: { version, revisionIds },
        },
      )
    ).data;
  },
  async saveRequestChecks(
    projectId: string,
    id: string,
    version: number,
    answers: PermitCheckAnswer[],
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(
        one(projectId, id, "/checks/request"),
        { method: "PUT", body: { version, answers } },
      )
    ).data;
  },
  async upload(
    projectId: string,
    id: string,
    file: File,
    slot: string,
  ): Promise<void> {
    const form = new FormData();
    form.append("file", file);
    form.append("slot", slot);
    await authorizedRequest(one(projectId, id, "/files"), {
      method: "POST",
      body: form,
    });
  },
  async removeFile(
    projectId: string,
    id: string,
    fileId: string,
  ): Promise<void> {
    await authorizedRequest(one(projectId, id, `/files/${enc(fileId)}`), {
      method: "DELETE",
    });
  },
  async file(projectId: string, id: string, fileId: string): Promise<Blob> {
    return authorizedBlob(one(projectId, id, `/files/${enc(fileId)}`));
  },
  async nearby(projectId: string, id: string): Promise<PermitNearbyDto> {
    return (
      await authorizedRequest<PermitNearbyDto>(one(projectId, id, "/nearby"))
    ).data;
  },
  async reviewStart(projectId: string, id: string): Promise<void> {
    await authorizedRequest(one(projectId, id, "/review-start"), {
      method: "POST",
    });
  },
  async transition(
    projectId: string,
    id: string,
    body: PermitTransitionRequest,
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(one(projectId, id, "/transitions"), {
        method: "POST",
        body,
      })
    ).data;
  },
  async raiseAction(
    projectId: string,
    id: string,
    body: PermitActionRequest,
  ): Promise<PermitDto> {
    return (
      await authorizedRequest<PermitDto>(one(projectId, id, "/actions"), {
        method: "POST",
        body,
      })
    ).data;
  },
  async history(
    projectId: string,
    id: string,
    before: string | null,
  ): Promise<TimelinePageDto> {
    return (
      await authorizedRequest<TimelinePageDto>(
        one(projectId, id, `/history${queryString({ before })}`),
      )
    ).data;
  },
  async comments(
    projectId: string,
    id: string,
    before: string | null,
  ): Promise<CommentPageDto> {
    return (
      await authorizedRequest<CommentPageDto>(
        one(projectId, id, `/comments${queryString({ before })}`),
      )
    ).data;
  },
  async addComment(
    projectId: string,
    id: string,
    body: string,
  ): Promise<CommentDto> {
    return (
      await authorizedRequest<CommentDto>(one(projectId, id, "/comments"), {
        method: "POST",
        body: { body },
      })
    ).data;
  },
  async editComment(
    projectId: string,
    id: string,
    commentId: string,
    body: string,
  ): Promise<CommentDto> {
    return (
      await authorizedRequest<CommentDto>(
        one(projectId, id, `/comments/${enc(commentId)}`),
        {
          method: "PATCH",
          body: { body },
        },
      )
    ).data;
  },
};
