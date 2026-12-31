import type {
  AddProjectRoleRequest,
  AdminPasswordResetDto,
  CompanyRole,
  PaginationMeta,
  RoleDetailDto,
  RoleHistoryPageDto,
  RoleHolderDto,
  RoleSummaryDto,
  UpdateProjectRoleRequest,
  UpdateUserDetailsRequest,
  UserDetailDto,
  UserDeviceDto,
  UserOpenWorkDto,
} from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

const user = (id: string, suffix = '') => `/users/${encodeURIComponent(id)}${suffix}`;

/** US-008 (a user's roles) and US-009 (roles and their permissions). */
export const accessService = {
  async user(id: string): Promise<UserDetailDto> {
    return (await authorizedRequest<UserDetailDto>(user(id))).data;
  },

  async changeCompanyRole(id: string, roleCode: CompanyRole): Promise<UserDetailDto> {
    return (
      await authorizedRequest<UserDetailDto>(user(id, '/company-role'), {
        method: 'PUT',
        body: { roleCode },
      })
    ).data;
  },

  async addProjectRole(id: string, request: AddProjectRoleRequest): Promise<UserDetailDto> {
    return (
      await authorizedRequest<UserDetailDto>(user(id, '/project-roles'), {
        method: 'POST',
        body: request,
      })
    ).data;
  },

  async updateProjectRole(
    id: string,
    assignmentId: string,
    request: UpdateProjectRoleRequest,
  ): Promise<UserDetailDto> {
    return (
      await authorizedRequest<UserDetailDto>(
        user(id, `/project-roles/${encodeURIComponent(assignmentId)}`),
        { method: 'PATCH', body: request },
      )
    ).data;
  },

  async removeProjectRole(id: string, assignmentId: string): Promise<void> {
    await authorizedRequest<null>(user(id, `/project-roles/${encodeURIComponent(assignmentId)}`), {
      method: 'DELETE',
    });
  },

  // ---- US-082: status and details ----------------------------------------------------------

  async openWork(id: string): Promise<UserOpenWorkDto> {
    return (await authorizedRequest<UserOpenWorkDto>(user(id, '/open-work'))).data;
  },

  /** Suspend or archive (with a reason), reactivate or restore. */
  async changeStatus(
    id: string,
    action: 'suspend' | 'archive' | 'reactivate' | 'restore',
    body: { expectedStatus: string; reason?: string },
  ): Promise<UserDetailDto> {
    return (await authorizedRequest<UserDetailDto>(user(id, `/${action}`), { method: 'POST', body }))
      .data;
  },

  async updateDetails(id: string, body: UpdateUserDetailsRequest): Promise<UserDetailDto> {
    return (await authorizedRequest<UserDetailDto>(user(id), { method: 'PATCH', body })).data;
  },

  // ---- US-115: security --------------------------------------------------------------------

  async unlock(id: string): Promise<void> {
    await authorizedRequest<null>(user(id, '/unlock'), { method: 'POST' });
  },

  async resetPassword(id: string, blockCurrent: boolean): Promise<AdminPasswordResetDto> {
    return (
      await authorizedRequest<AdminPasswordResetDto>(user(id, '/password-reset'), {
        method: 'POST',
        body: { blockCurrent },
      })
    ).data;
  },

  async devices(id: string): Promise<UserDeviceDto[]> {
    return (await authorizedRequest<UserDeviceDto[]>(user(id, '/sessions'))).data;
  },

  /** One device, or all of them. */
  async endSessions(id: string, sessionId: string | null): Promise<void> {
    await authorizedRequest<null>(
      user(id, sessionId ? `/sessions/${encodeURIComponent(sessionId)}` : '/sessions'),
      { method: 'DELETE' },
    );
  },

  // ---- US-083, US-084: people and history of a role ----------------------------------------

  async roleHolders(
    code: string,
    query: { page: number; project?: string | undefined; ending: boolean },
  ): Promise<{ items: RoleHolderDto[]; meta: PaginationMeta | undefined }> {
    const params = new URLSearchParams({ page: String(query.page), pageSize: '25' });
    if (query.project) params.set('project', query.project);
    if (query.ending) params.set('ending', 'true');
    const response = await authorizedRequest<RoleHolderDto[]>(
      `/roles/${encodeURIComponent(code)}/holders?${params.toString()}`,
    );
    return { items: response.data, meta: response.meta as PaginationMeta | undefined };
  },

  async roleHistory(code: string, before: string | null): Promise<RoleHistoryPageDto> {
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    return (
      await authorizedRequest<RoleHistoryPageDto>(
        `/roles/${encodeURIComponent(code)}/history${query}`,
      )
    ).data;
  },

  async roles(): Promise<RoleSummaryDto[]> {
    return (await authorizedRequest<RoleSummaryDto[]>('/roles')).data;
  },

  async role(code: string): Promise<RoleDetailDto> {
    return (await authorizedRequest<RoleDetailDto>(`/roles/${encodeURIComponent(code)}`)).data;
  },

  async saveRole(code: string, version: number, granted: string[]): Promise<RoleDetailDto> {
    return (
      await authorizedRequest<RoleDetailDto>(`/roles/${encodeURIComponent(code)}/permissions`, {
        method: 'PUT',
        body: { version, granted },
      })
    ).data;
  },

  async resetRole(code: string, version: number): Promise<RoleDetailDto> {
    return (
      await authorizedRequest<RoleDetailDto>(
        `/roles/${encodeURIComponent(code)}/permissions/reset`,
        { method: 'POST', body: { version } },
      )
    ).data;
  },
};
