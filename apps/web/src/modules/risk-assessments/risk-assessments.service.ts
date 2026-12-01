import type {
  CommentDto,
  CommentPageDto,
  ControlActionRequest,
  CopySourceDto,
  CreateRiskAssessmentRequest,
  HazardTypeListDto,
  HazardTypeRequest,
  MyRiskAssessmentsPageDto,
  MyRiskAssessmentTab,
  RiskAssessmentCompareDto,
  RiskAssessmentDto,
  RiskAssessmentPageDto,
  RiskAssessmentRevisionDto,
  RiskAssessmentTransitionRequest,
  RiskTeamMemberInput,
  TimelinePageDto,
  UpdateRiskAssessmentRequest,
  WorksheetStepInput,
} from "@hse/shared";

import { authorizedBlob, authorizedRequest } from "@/modules/auth/auth-session";
import { queryString } from "@/modules/inspections/inspections.service";

const enc = encodeURIComponent;
const base = (projectId: string) =>
  `/projects/${enc(projectId)}/risk-assessments`;
const one = (projectId: string, id: string, suffix = "") =>
  `${base(projectId)}/${enc(id)}${suffix}`;

export function assessmentHref(projectId: string, id: string): string {
  return `/projects/${projectId}/risk-assessments/${id}`;
}

/** O-189: hazard types. */
export const hazardTypesService = {
  async list(): Promise<HazardTypeListDto> {
    return (
      await authorizedRequest<HazardTypeListDto>(
        "/risk-assessment-settings/hazard-types",
      )
    ).data;
  },
  async create(body: HazardTypeRequest): Promise<void> {
    await authorizedRequest("/risk-assessment-settings/hazard-types", {
      method: "POST",
      body,
    });
  },
  async update(id: string, body: HazardTypeRequest): Promise<void> {
    await authorizedRequest(
      `/risk-assessment-settings/hazard-types/${enc(id)}`,
      {
        method: "PATCH",
        body,
      },
    );
  },
  async move(id: string, direction: "up" | "down"): Promise<void> {
    await authorizedRequest(
      `/risk-assessment-settings/hazard-types/${enc(id)}/move`,
      {
        method: "POST",
        body: { direction },
      },
    );
  },
  async setActive(id: string, active: boolean): Promise<void> {
    await authorizedRequest(
      `/risk-assessment-settings/hazard-types/${enc(id)}/${active ? "reactivate" : "deactivate"}`,
      { method: "POST" },
    );
  },
};

/** PLT-35, US-059 – US-063. */
export const riskAssessmentsService = {
  async list(
    projectId: string,
    filters: Record<string, unknown>,
  ): Promise<RiskAssessmentPageDto> {
    return (
      await authorizedRequest<RiskAssessmentPageDto>(
        `${base(projectId)}${queryString(filters)}`,
      )
    ).data;
  },
  async mine(tab: MyRiskAssessmentTab): Promise<MyRiskAssessmentsPageDto> {
    return (
      await authorizedRequest<MyRiskAssessmentsPageDto>(
        `/me/risk-assessments?tab=${tab}`,
      )
    ).data;
  },
  async copySources(
    projectId: string,
    search: string,
  ): Promise<CopySourceDto[]> {
    return (
      await authorizedRequest<CopySourceDto[]>(
        `${base(projectId)}/copy-sources${queryString({ search })}`,
      )
    ).data;
  },
  async create(
    projectId: string,
    body: CreateRiskAssessmentRequest,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(base(projectId), {
        method: "POST",
        body,
      })
    ).data;
  },
  async get(projectId: string, id: string): Promise<RiskAssessmentDto> {
    return (await authorizedRequest<RiskAssessmentDto>(one(projectId, id)))
      .data;
  },
  async update(
    projectId: string,
    id: string,
    body: UpdateRiskAssessmentRequest,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(one(projectId, id), {
        method: "PATCH",
        body,
      })
    ).data;
  },
  async setTeam(
    projectId: string,
    id: string,
    version: number,
    members: RiskTeamMemberInput[],
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(one(projectId, id, "/team"), {
        method: "PUT",
        body: { version, members },
      })
    ).data;
  },
  async saveWorksheet(
    projectId: string,
    id: string,
    version: number,
    steps: WorksheetStepInput[],
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, "/worksheet"),
        {
          method: "PUT",
          body: { version, steps },
        },
      )
    ).data;
  },
  async rerate(
    projectId: string,
    id: string,
    version: number,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, "/rerate"),
        {
          method: "POST",
          body: { version },
        },
      )
    ).data;
  },
  async upload(
    projectId: string,
    id: string,
    file: File,
    caption: string,
  ): Promise<void> {
    const form = new FormData();
    form.append("file", file);
    if (caption.trim()) form.append("caption", caption.trim());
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
  async reviewStart(projectId: string, id: string): Promise<void> {
    await authorizedRequest(one(projectId, id, "/review-start"), {
      method: "POST",
    });
  },
  async transition(
    projectId: string,
    id: string,
    body: RiskAssessmentTransitionRequest,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, "/transitions"),
        {
          method: "POST",
          body,
        },
      )
    ).data;
  },
  async revise(projectId: string, id: string): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, "/revisions"),
        {
          method: "POST",
        },
      )
    ).data;
  },
  async revisions(
    projectId: string,
    id: string,
  ): Promise<RiskAssessmentRevisionDto[]> {
    return (
      await authorizedRequest<RiskAssessmentRevisionDto[]>(
        one(projectId, id, "/revisions"),
      )
    ).data;
  },
  async compare(
    projectId: string,
    id: string,
    withId: string,
  ): Promise<RiskAssessmentCompareDto> {
    return (
      await authorizedRequest<RiskAssessmentCompareDto>(
        one(projectId, id, `/compare?with=${enc(withId)}`),
      )
    ).data;
  },
  async reviewDate(
    projectId: string,
    id: string,
    reviewDueOn: string,
    reason: string,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, "/review-date"),
        {
          method: "PATCH",
          body: { reviewDueOn, reason },
        },
      )
    ).data;
  },
  async transferOwner(
    projectId: string,
    id: string,
    ownerId: string,
    reason: string,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(one(projectId, id, "/owner"), {
        method: "PATCH",
        body: { ownerId, reason },
      })
    ).data;
  },
  async raiseAction(
    projectId: string,
    id: string,
    controlId: string,
    body: ControlActionRequest,
  ): Promise<RiskAssessmentDto> {
    return (
      await authorizedRequest<RiskAssessmentDto>(
        one(projectId, id, `/controls/${enc(controlId)}/actions`),
        { method: "POST", body },
      )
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
