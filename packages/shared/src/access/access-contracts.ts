import { z } from 'zod';

import { isoDateSchema } from '../projects/project-contracts';
import { paginationQuerySchema } from '../api/pagination';
import type { UserAction } from '../users/user-administration-contracts';
import { COMPANY_ROLES, PROJECT_ROLES } from './permissions';

// ---- US-008 role assignment ------------------------------------------------------------

export const changeCompanyRoleRequestSchema = z.object({
  roleCode: z.enum(COMPANY_ROLES),
});
export type ChangeCompanyRoleRequest = z.input<typeof changeCompanyRoleRequestSchema>;

export const addProjectRoleRequestSchema = z.object({
  projectId: z.uuid(),
  roleCode: z.enum(PROJECT_ROLES),
  validFrom: isoDateSchema.nullable().optional(),
  validUntil: isoDateSchema.nullable().optional(),
});
export type AddProjectRoleRequest = z.input<typeof addProjectRoleRequestSchema>;

export const updateProjectRoleRequestSchema = z.object({
  roleCode: z.enum(PROJECT_ROLES).optional(),
  validUntil: isoDateSchema.nullable().optional(),
});
export type UpdateProjectRoleRequest = z.input<typeof updateProjectRoleRequestSchema>;

export type ProjectRoleState = 'active' | 'scheduled' | 'ended';

export interface ProjectRoleAssignmentDto {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectStatus: string;
  roleCode: string;
  /** Calendar dates (`YYYY-MM-DD`) in the company's time zone; null = no limit. */
  validFrom: string | null;
  validUntil: string | null;
  state: ProjectRoleState;
}

export interface UserDetailDto {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  lastLoginAt: number | null;
  companyRole: string | null;
  projectRoles: ProjectRoleAssignmentDto[];
  pastProjectRoles: ProjectRoleAssignmentDto[];
  /** The last change of status (US-082); null for someone whose status never changed. */
  statusReason: string | null;
  statusChangedAt: number | null;
  statusChangedByName: string | null;
  /** Only for holders of `users.access.reset` (US-115). */
  lockedUntil: number | null;
  /** What this reader may do with this user now. */
  actions: UserAction[];
  /** Why suspending and archiving are missing from `actions`, when that needs saying. */
  blockedBy: 'last_administrator' | null;
}

// ---- US-009 permission assignment ------------------------------------------------------

export const updateRolePermissionsRequestSchema = z.object({
  version: z.number().int().min(0),
  granted: z.array(z.string().min(1).max(100)).max(200),
});
export type UpdateRolePermissionsRequest = z.input<typeof updateRolePermissionsRequestSchema>;

export const resetRolePermissionsRequestSchema = z.object({
  version: z.number().int().min(0),
});

export interface RoleSummaryDto {
  code: string;
  userCount: number;
  customised: boolean;
  companyWide: boolean;
}

/** US-083: `ending=true` puts roles that end within 30 days first. */
export const roleHoldersQuerySchema = paginationQuerySchema.extend({
  project: z.uuid().optional(),
  ending: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export type RoleHoldersQuery = z.output<typeof roleHoldersQuerySchema>;

export interface RoleHolderDto {
  assignmentId: string;
  userId: string;
  fullName: string;
  status: string;
  scope: 'company' | 'project';
  project: { id: string; code: string; name: string } | null;
  /** Calendar dates in the company's time zone. */
  validFrom: string | null;
  validUntil: string | null;
  /** Starts later. */
  scheduled: boolean;
}

/** US-084: one change of a role's permissions, from the audit log. */
export interface RoleHistoryItemDto {
  id: string;
  at: number;
  actorName: string | null;
  added: string[];
  removed: string[];
  reset: boolean;
}

export interface RoleHistoryPageDto {
  items: RoleHistoryItemDto[];
  nextBefore: string | null;
}

export interface RolePermissionDto {
  code: string;
  module: string;
  scope: 'company' | 'project';
  granted: boolean;
  default: boolean;
  locked: boolean;
}

export interface RoleDetailDto {
  code: string;
  companyWide: boolean;
  userCount: number;
  customised: boolean;
  /** Epoch ms of the last change, 0 if never changed; sent back on save (FR-8). */
  version: number;
  permissions: RolePermissionDto[];
}
