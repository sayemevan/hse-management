import {
  addProjectRoleRequestSchema,
  adminPasswordResetRequestSchema,
  changeCompanyRoleRequestSchema,
  endAccessRequestSchema,
  giveAccessRequestSchema,
  type ProjectRoleAssignmentDto,
  resetRolePermissionsRequestSchema,
  type RoleHolderDto,
  roleHoldersQuerySchema,
  updateProjectRoleRequestSchema,
  updateRolePermissionsRequestSchema,
  updateUserDetailsRequestSchema,
  type UserDetailDto,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { accepted, created, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import {
  identityContextFor,
  permissionResolverFor,
  type ProjectRoleView,
  requireCompanyPermission,
  RoleInsightService,
  RoleAssignmentService,
  RolePermissionService,
  UserAdministrationService,
  userNames,
  type UserRolesView,
  validateIdentitySession,
} from '../identity';
import { ProjectDirectory, type ProjectFacts } from '../project';
import { userOpenWork } from './open-work';

const signedIn = authenticate(validateIdentitySession);
const idParam = z.object({ id: z.uuid() });
const assignmentParam = z.object({ id: z.uuid(), assignmentId: z.uuid() });
const sessionParam = z.object({ id: z.uuid(), sessionId: z.uuid() });
const historyQuery = z.object({ before: z.string().max(100).optional() });
const roleParam = z.object({ roleCode: z.string().min(1).max(40) });

function deps(c: Context<AppEnv>) {
  return { db: createDatabase(c.env.DB), meta: requestMeta(c), clock: Date.now };
}

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

/** A project of this company, or 404 (T-35: identity never reads the project table). */
async function projectOf(c: Context<AppEnv>, projectId: string): Promise<ProjectFacts> {
  const facts = await new ProjectDirectory(createDatabase(c.env.DB)).get(
    tenantCompany(c).id,
    projectId,
  );
  if (!facts) throw new NotFoundError();
  return facts;
}

function administrationOf(c: Context<AppEnv>): UserAdministrationService {
  return new UserAdministrationService(
    identityContextFor(c),
    tenantCompany(c),
    c.get('principal'),
    permissionResolverFor(c),
  );
}

async function toDetail(c: Context<AppEnv>, view: UserRolesView): Promise<UserDetailDto> {
  const all = [...view.projectRoles, ...view.pastProjectRoles];
  const projects = await new ProjectDirectory(createDatabase(c.env.DB)).getMany(
    tenantCompany(c).id,
    all.map((role) => role.projectId),
  );
  const withProject = (role: ProjectRoleView): ProjectRoleAssignmentDto => {
    const project = projects.get(role.projectId);
    return {
      ...role,
      projectCode: project?.code ?? '',
      projectName: project?.name ?? '',
      projectStatus: project?.status ?? 'archived',
    };
  };
  const changedBy = view.user.statusChangedBy;
  const administration = administrationOf(c);
  const [allowed, mine] = await Promise.all([
    administration.allowed(view.user),
    permissionResolverFor(c).companyPermissions(c.get('principal').userId, tenantCompany(c).id),
  ]);
  return {
    id: view.user.id,
    fullName: view.user.fullName,
    email: view.user.archivedEmail ?? view.user.email,
    phone: view.user.phone,
    status: view.user.status,
    lastLoginAt: view.user.lastLoginAt?.getTime() ?? null,
    companyRole: view.companyRole,
    projectRoles: view.projectRoles.map(withProject),
    pastProjectRoles: view.pastProjectRoles.map(withProject),
    statusReason: view.user.statusReason,
    statusChangedAt: view.user.statusChangedAt?.getTime() ?? null,
    statusChangedByName: changedBy
      ? ((await userNames(createDatabase(c.env.DB), [changedBy])).get(changedBy) ?? null)
      : null,
    lockedUntil: mine.has('users.access.reset') ? administration.lockedUntil(view.user) : null,
    actions: allowed.actions,
    blockedBy: allowed.blockedBy,
  };
}

async function detailFor(c: Context<AppEnv>, userId: string): Promise<UserDetailDto> {
  return toDetail(c, await new RoleAssignmentService(deps(c)).view(tenantCompany(c), userId));
}

/** `/api/v1/users/{id}…` — US-008 role assignment. Mounted next to the identity user routes. */
export const userAccessRoutes = new Hono<AppEnv>()
  .get(
    '/:id',
    signedIn,
    requireCompanyPermission('users.view'),
    validate('param', idParam),
    async (c) => ok(c, await detailFor(c, c.req.valid('param').id)),
  )
  .put(
    '/:id/company-role',
    signedIn,
    requireCompanyPermission('users.roles.assign'),
    validate('param', idParam),
    validate('json', changeCompanyRoleRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      await new RoleAssignmentService(deps(c)).changeCompanyRole(
        tenantCompany(c),
        c.get('principal'),
        id,
        c.req.valid('json').roleCode,
      );
      return ok(c, await detailFor(c, id), { message: 'Role changed' });
    },
  )
  .post(
    '/:id/project-roles',
    signedIn,
    requireCompanyPermission('users.roles.assign'),
    validate('param', idParam),
    validate('json', addProjectRoleRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const input = c.req.valid('json');
      const project = await projectOf(c, input.projectId);
      await new RoleAssignmentService(deps(c)).addProjectRole(
        tenantCompany(c),
        c.get('principal'),
        id,
        project,
        input,
      );
      return created(c, await detailFor(c, id), { message: 'Added to project' });
    },
  )
  .patch(
    '/:id/project-roles/:assignmentId',
    signedIn,
    requireCompanyPermission('users.roles.assign'),
    validate('param', assignmentParam),
    validate('json', updateProjectRoleRequestSchema),
    async (c) => {
      const { id, assignmentId } = c.req.valid('param');
      const service = new RoleAssignmentService(deps(c));
      const company = tenantCompany(c);
      const project = await projectOf(
        c,
        await service.assignmentProjectId(company, id, assignmentId),
      );
      await service.updateProjectRole(
        company,
        c.get('principal'),
        id,
        assignmentId,
        project,
        c.req.valid('json'),
      );
      return ok(c, await detailFor(c, id), { message: 'Project role saved' });
    },
  )
  .delete(
    '/:id/project-roles/:assignmentId',
    signedIn,
    requireCompanyPermission('users.roles.assign'),
    validate('param', assignmentParam),
    async (c) => {
      const { id, assignmentId } = c.req.valid('param');
      const service = new RoleAssignmentService(deps(c));
      const company = tenantCompany(c);
      const project = await projectOf(
        c,
        await service.assignmentProjectId(company, id, assignmentId),
      );
      await service.removeProjectRole(company, c.get('principal'), id, assignmentId, project);
      return c.body(null, 204);
    },
  )
  // ---- US-082 ----------------------------------------------------------------------------
  .get(
    '/:id/open-work',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    async (c) => {
      const { id } = c.req.valid('param');
      const company = tenantCompany(c);
      // 404 for a user of another company.
      await new RoleAssignmentService(deps(c)).view(company, id);
      return ok(
        c,
        await userOpenWork(createDatabase(c.env.DB), permissionResolverFor(c), company.id, id),
      );
    },
  )
  .patch(
    '/:id',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    validate('json', updateUserDetailsRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      await administrationOf(c).updateDetails(id, c.req.valid('json'));
      return ok(c, await detailFor(c, id), { message: 'User saved' });
    },
  )
  .post(
    '/:id/suspend',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    validate('json', endAccessRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      await administrationOf(c).suspend(id, c.req.valid('json'));
      return ok(c, await detailFor(c, id), { message: 'User suspended' });
    },
  )
  .post(
    '/:id/reactivate',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    validate('json', giveAccessRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      await administrationOf(c).reactivate(id, c.req.valid('json'));
      return ok(c, await detailFor(c, id), { message: 'User reactivated' });
    },
  )
  .post(
    '/:id/archive',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    validate('json', endAccessRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const directory = new ProjectDirectory(createDatabase(c.env.DB));
      await administrationOf(c).archive(id, c.req.valid('json'), (projectIds) =>
        directory.getMany(tenantCompany(c).id, projectIds),
      );
      return ok(c, await detailFor(c, id), { message: 'User archived' });
    },
  )
  .post(
    '/:id/restore',
    signedIn,
    requireCompanyPermission('users.status.change'),
    validate('param', idParam),
    validate('json', giveAccessRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      await administrationOf(c).restore(id, c.req.valid('json'));
      return ok(c, await detailFor(c, id), { message: 'User restored' });
    },
  )
  // ---- US-115 ----------------------------------------------------------------------------
  .post(
    '/:id/unlock',
    signedIn,
    requireCompanyPermission('users.access.reset'),
    validate('param', idParam),
    async (c) => {
      await administrationOf(c).unlock(c.req.valid('param').id);
      return c.body(null, 204);
    },
  )
  .post(
    '/:id/password-reset',
    signedIn,
    requireCompanyPermission('users.access.reset'),
    validate('param', idParam),
    validate('json', adminPasswordResetRequestSchema),
    async (c) =>
      accepted(
        c,
        await administrationOf(c).sendPasswordReset(
          c.req.valid('param').id,
          c.req.valid('json').blockCurrent,
        ),
        { message: 'Link sent' },
      ),
  )
  .get(
    '/:id/sessions',
    signedIn,
    requireCompanyPermission('users.access.reset'),
    validate('param', idParam),
    async (c) => ok(c, await administrationOf(c).devices(c.req.valid('param').id)),
  )
  .delete(
    '/:id/sessions',
    signedIn,
    requireCompanyPermission('users.access.reset'),
    validate('param', idParam),
    async (c) => {
      await administrationOf(c).signOut(c.req.valid('param').id);
      return c.body(null, 204);
    },
  )
  .delete(
    '/:id/sessions/:sessionId',
    signedIn,
    requireCompanyPermission('users.access.reset'),
    validate('param', sessionParam),
    async (c) => {
      const { id, sessionId } = c.req.valid('param');
      await administrationOf(c).signOut(id, sessionId);
      return c.body(null, 204);
    },
  );

/** `/api/v1/roles` — US-009 permission assignment. */
export const roleRoutes = new Hono<AppEnv>()
  .get('/', signedIn, requireCompanyPermission('roles.view'), async (c) =>
    ok(c, await new RolePermissionService(deps(c)).list(tenantCompany(c))),
  )
  .get(
    '/:roleCode',
    signedIn,
    requireCompanyPermission('roles.view'),
    validate('param', roleParam),
    async (c) =>
      ok(
        c,
        await new RolePermissionService(deps(c)).detail(
          tenantCompany(c),
          c.req.valid('param').roleCode,
        ),
      ),
  )
  // US-083: the people behind the number. Needs both rights.
  .get(
    '/:roleCode/holders',
    signedIn,
    requireCompanyPermission('roles.view'),
    requireCompanyPermission('users.view'),
    validate('param', roleParam),
    validate('query', roleHoldersQuerySchema),
    async (c) => {
      const company = tenantCompany(c);
      const db = createDatabase(c.env.DB);
      const { items, meta } = await new RoleInsightService(db).holders(
        company,
        c.req.valid('param').roleCode,
        c.req.valid('query'),
      );
      const projects = await new ProjectDirectory(db).getMany(
        company.id,
        items.flatMap((item) => item.projectId ?? []),
      );
      const holders = items.map(({ projectId, ...item }): RoleHolderDto => {
        const project = projectId ? projects.get(projectId) : undefined;
        return {
          ...item,
          project: project ? { id: project.id, code: project.code, name: project.name } : null,
        };
      });
      return ok(c, holders, { meta: { ...meta } });
    },
  )
  // US-084
  .get(
    '/:roleCode/history',
    signedIn,
    requireCompanyPermission('roles.view'),
    validate('param', roleParam),
    validate('query', historyQuery),
    async (c) =>
      ok(
        c,
        await new RoleInsightService(createDatabase(c.env.DB)).history(
          tenantCompany(c),
          c.req.valid('param').roleCode,
          c.req.valid('query').before,
        ),
      ),
  )
  .put(
    '/:roleCode/permissions',
    signedIn,
    requireCompanyPermission('roles.permissions.edit'),
    validate('param', roleParam),
    validate('json', updateRolePermissionsRequestSchema),
    async (c) => {
      const { version, granted } = c.req.valid('json');
      const role = await new RolePermissionService(deps(c)).update(
        tenantCompany(c),
        c.get('principal'),
        c.req.valid('param').roleCode,
        version,
        granted,
      );
      return ok(c, role, { message: 'Permissions saved' });
    },
  )
  .post(
    '/:roleCode/permissions/reset',
    signedIn,
    requireCompanyPermission('roles.permissions.edit'),
    validate('param', roleParam),
    validate('json', resetRolePermissionsRequestSchema),
    async (c) => {
      const role = await new RolePermissionService(deps(c)).reset(
        tenantCompany(c),
        c.get('principal'),
        c.req.valid('param').roleCode,
        c.req.valid('json').version,
      );
      return ok(c, role, { message: 'Permissions reset' });
    },
  );
