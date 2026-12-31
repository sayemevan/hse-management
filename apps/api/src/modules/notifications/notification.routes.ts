import {
  type NotificationDto,
  notificationListQuerySchema,
  type NotificationOpenDto,
  type NotificationPageDto,
  type NotificationParams,
  type NotificationType,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import { NotFoundError } from '../../core/errors/app-error';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import {
  NotificationService,
  parseCursor,
  type NotificationRow,
} from '../../platform/notification';
import { permissionResolverFor, userNames, validateIdentitySession } from '../identity';
import { ActionDirectory } from '../action';
import { DocumentDirectory } from '../document';
import { EmergencyDirectory } from '../emergency';
import { EquipmentDirectory } from '../equipment';
import { InspectionDirectory } from '../inspection';
import { SafetyEventDirectory } from '../safety-event';
import { RiskAssessmentDirectory } from '../risk-assessment';
import { PermitDirectory } from '../permit';
import { ToolboxTalkDirectory } from '../toolbox-talk';
import { ProjectDirectory } from '../project';

const signedIn = authenticate(validateIdentitySession);
const idParam = z.object({ id: z.uuid() });

function companyOf(c: Context<AppEnv>) {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): NotificationService {
  return new NotificationService(createDatabase(c.env.DB));
}

/**
 * PLT-17 FR-2: for each type, the permission the reader needs now to open the record, and
 * where it opens (T-41). `null` route = nothing to open (the notice is the whole message).
 */
type Target =
  | {
      kind: 'project';
      permission: 'projects.view' | 'projects.members.view' | 'projects.workforce.view';
      suffix: string;
    }
  /** PLT-20 digest: the project's Workforce tab when sent for one project, else the directory. */
  | { kind: 'workforce_digest' }
  /** Sprint 8: the action page, if the reader may still view the action (T-65). */
  | { kind: 'action' }
  /** PLT-24: My actions, due today and overdue. */
  | { kind: 'my_actions' }
  /** Sprint 10: the inspection page, if the reader may still view it. */
  | { kind: 'inspection' }
  /** Sprint 10: My inspections, To review. */
  | { kind: 'my_inspections' }
  /** Sprint 11: the event page, if the reader may still see the event (T-93). */
  | { kind: 'safety_event' }
  /** Sprint 11: My reports, To review. */
  | { kind: 'my_safety_events' }
  /** Sprint 12: the assessment page, if the reader may still see the revision (T-101). */
  | { kind: 'risk_assessment' }
  /** Sprint 12: My risk assessments, Review due. */
  | { kind: 'my_risk_assessments' }
  /** Sprint 13: the permit page, if the reader may still see the permit (T-111). */
  | { kind: 'permit' }
  /** Sprint 14: the toolbox talk page, if the reader may still see it (T-120). */
  | { kind: 'toolbox_talk' }
  /** Sprint 14 (O-258): the project PPE tab for store keepers and issuers, else My PPE. */
  | { kind: 'ppe'; suffix: string }
  /** Sprint 15: the equipment page, on a project where the reader sees the item now (T-139). */
  | { kind: 'equipment' }
  /** Sprint 15 (O-279): the project Equipment tab with the digest's filter. */
  | { kind: 'equipment_digest'; filter: string }
  | {
      kind: 'company';
      permission: 'roles.view' | 'users.view' | 'subscription.view' | 'workforce.view' | null;
      route: (row: NotificationRow, params: NotificationParams) => string;
    }
  | { kind: 'emergency' }
  /** Sprint 17: the document page, if the reader may still view it (T-154). */
  | { kind: 'document' }
  | { kind: 'none' };

const reportRunRoute = (row: NotificationRow) => `/reports/runs?run=${row.entityId ?? ''}`;

const userRoute = (row: NotificationRow) => `/settings/users/${row.entityId ?? ''}`;

const TARGETS: Record<NotificationType, Target> = {
  'project.member.added': { kind: 'project', permission: 'projects.view', suffix: '' },
  'project.member.joined': {
    kind: 'project',
    permission: 'projects.members.view',
    suffix: '/members',
  },
  'project.member.role_changed': { kind: 'project', permission: 'projects.view', suffix: '' },
  'project.member.removed': { kind: 'none' },
  'project.member.access_ending': { kind: 'project', permission: 'projects.view', suffix: '' },
  'project.status.changed': { kind: 'project', permission: 'projects.view', suffix: '' },
  'project.archived': { kind: 'project', permission: 'projects.view', suffix: '' },
  'project.restored': { kind: 'project', permission: 'projects.view', suffix: '' },
  'company.role.changed': { kind: 'company', permission: null, route: () => '/profile' },
  'role.permissions.changed': {
    kind: 'company',
    permission: 'roles.view',
    route: (_row, params) => `/settings/roles/${params.roleCode ?? ''}`,
  },
  'user.locked': {
    kind: 'company',
    permission: 'users.view',
    route: (row) => `/settings/users/${row.entityId ?? ''}`,
  },
  'subscription.reminder': {
    kind: 'company',
    permission: 'subscription.view',
    route: () => '/settings/subscription',
  },
  // Sprint 7
  'workforce.attention.digest': { kind: 'workforce_digest' },
  'workforce.record.expiring': { kind: 'company', permission: null, route: () => '/me/workforce' },
  'workforce.assignment.added': { kind: 'company', permission: null, route: () => '/me/workforce' },
  'workforce.member.suspended': {
    kind: 'project',
    permission: 'projects.workforce.view',
    suffix: '/workforce',
  },
  // Sprint 8
  'action.assigned': { kind: 'action' },
  'action.unassigned': { kind: 'action' },
  'action.collaborator_added': { kind: 'action' },
  'action.due_tomorrow': { kind: 'action' },
  'action.overdue': { kind: 'action' },
  'action.due_digest': { kind: 'my_actions' },
  'action.verification_needed': { kind: 'action' },
  'action.sent_back': { kind: 'action' },
  'action.verified': { kind: 'action' },
  'action.closed': { kind: 'action' },
  'action.voided': { kind: 'action' },
  'action.due_date_changed': { kind: 'action' },
  'action.comment_added': { kind: 'action' },
  'action.owner_lost_access': { kind: 'action' },
  // Sprint 9 (O-131): the conflict review screen; it answers 404 once the conflict is gone.
  'sync.conflict': {
    kind: 'company',
    permission: null,
    route: (row) => `/sync/conflicts/${row.entityId ?? ''}`,
  },
  // Sprint 10 (O-150)
  'inspection.assigned': { kind: 'inspection' },
  'inspection.unassigned': { kind: 'inspection' },
  'inspection.submitted': { kind: 'inspection' },
  'inspection.returned': { kind: 'inspection' },
  'inspection.approved': { kind: 'inspection' },
  'inspection.closed': { kind: 'inspection' },
  'inspection.cancelled': { kind: 'inspection' },
  'inspection.overdue': { kind: 'inspection' },
  'inspection.review_waiting': { kind: 'my_inspections' },
  'inspection.comment_added': { kind: 'inspection' },
  // Sprint 11 (O-175)
  'safety_event.reported': { kind: 'safety_event' },
  'safety_event.high_reported': { kind: 'safety_event' },
  'safety_event.critical_reported': { kind: 'safety_event' },
  'safety_event.investigation_assigned': { kind: 'safety_event' },
  'safety_event.investigation_unassigned': { kind: 'my_safety_events' },
  'safety_event.investigation_completed': { kind: 'safety_event' },
  'safety_event.verification_ready': { kind: 'safety_event' },
  'safety_event.returned': { kind: 'safety_event' },
  'safety_event.closed': { kind: 'safety_event' },
  'safety_event.voided': { kind: 'safety_event' },
  'safety_event.investigation_overdue': { kind: 'safety_event' },
  'safety_event.review_waiting': { kind: 'my_safety_events' },
  'safety_event.comment_added': { kind: 'safety_event' },
  // Sprint 12 (O-199)
  'risk_assessment.submitted': { kind: 'risk_assessment' },
  'risk_assessment.approved': { kind: 'risk_assessment' },
  'risk_assessment.returned': { kind: 'risk_assessment' },
  'risk_assessment.team_added': { kind: 'risk_assessment' },
  'risk_assessment.review_due': { kind: 'risk_assessment' },
  'risk_assessment.comment_added': { kind: 'risk_assessment' },
  // Sprint 13 (O-226)
  'permit.submitted': { kind: 'permit' },
  'permit.approval_required': { kind: 'permit' },
  'permit.changes_requested': { kind: 'permit' },
  'permit.rejected': { kind: 'permit' },
  'permit.approved': { kind: 'permit' },
  'permit.activated': { kind: 'permit' },
  'permit.suspended': { kind: 'permit' },
  'permit.resumed': { kind: 'permit' },
  'permit.extended': { kind: 'permit' },
  'permit.closure_requested': { kind: 'permit' },
  'permit.closed': { kind: 'permit' },
  'permit.expiring': { kind: 'permit' },
  'permit.expired': { kind: 'permit' },
  'permit.risk_assessment_changed': { kind: 'permit' },
  'permit.comment_added': { kind: 'permit' },
  // Sprint 14 (O-248, O-258)
  'toolbox_talk.confirmation_requested': { kind: 'toolbox_talk' },
  'toolbox_talk.completed': { kind: 'toolbox_talk' },
  'ppe.expiring': { kind: 'ppe', suffix: '/ppe?view=issued&filter=expiring' },
  'ppe.expired': { kind: 'ppe', suffix: '/ppe?view=issued&filter=expired' },
  'ppe.low_stock': { kind: 'ppe', suffix: '/ppe?view=stock&filter=low' },
  // Sprint 15 (O-279)
  'equipment.inspection_due': { kind: 'equipment_digest', filter: 'due_soon' },
  'equipment.inspection_overdue': { kind: 'equipment_digest', filter: 'overdue' },
  'equipment.certificate_expiring': { kind: 'equipment_digest', filter: 'certificates' },
  'equipment.certificate_expired': { kind: 'equipment_digest', filter: 'certificates' },
  'equipment.unavailable': { kind: 'equipment' },
  'equipment.released': { kind: 'equipment' },
  // Sprint 16 (O-305)
  'safety_event.significant_spill': { kind: 'safety_event' },
  'emergency.plan_submitted': { kind: 'emergency' },
  'emergency.plan_returned': { kind: 'emergency' },
  'emergency.plan_approved': { kind: 'emergency' },
  'emergency.plan_review_due': { kind: 'emergency' },
  'emergency.plan_review_overdue': { kind: 'emergency' },
  'emergency.drill_planned': { kind: 'emergency' },
  'emergency.drill_closed': { kind: 'emergency' },
  'emergency.drill_due': { kind: 'emergency' },
  'emergency.drill_overdue': { kind: 'emergency' },
  'emergency.drill_not_recorded': { kind: 'emergency' },
  'emergency.response_started': { kind: 'emergency' },
  'emergency.response_closed': { kind: 'emergency' },
  // Sprint 17 (O-327)
  'document.version_added': { kind: 'document' },
  // Sprint 18 (O-347): one's own run; the page itself says when the file is no longer open to them.
  'report.ready': { kind: 'company', permission: null, route: reportRunRoute },
  'report.failed': { kind: 'company', permission: null, route: reportRunRoute },
  // Sprint 19 (US-082)
  'user.suspended': { kind: 'company', permission: 'users.view', route: userRoute },
  'subscription.trial_extended': {
    kind: 'company',
    permission: 'subscription.view',
    route: () => '/settings/subscription',
  },
  'user.archived': { kind: 'company', permission: 'users.view', route: userRoute },
};

async function openTarget(c: Context<AppEnv>, row: NotificationRow): Promise<NotificationOpenDto> {
  const target = TARGETS[row.type];
  const company = companyOf(c);
  const userId = c.get('principal').userId;
  const resolver = permissionResolverFor(c);
  switch (target.kind) {
    case 'none':
      return { route: null, access: true };
    case 'my_actions':
      return { route: '/my-actions?due=overdue,due_today', access: true };
    case 'my_inspections':
      return { route: '/inspections?tab=to_review', access: true };
    case 'my_risk_assessments':
      return { route: '/risk-assessments?tab=review_due', access: true };
    case 'risk_assessment': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new RiskAssessmentDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/risk-assessments/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'permit': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new PermitDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/permits/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'toolbox_talk': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new ToolboxTalkDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/toolbox-talks/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'ppe': {
      if (!row.projectId) return { route: '/me/ppe', access: true };
      const granted = await resolver.projectPermissions(userId, company.id, row.projectId);
      return granted.has('projects.view') && granted.has('projects.ppe.view')
        ? { route: `/projects/${row.projectId}${target.suffix}`, access: true }
        : { route: '/me/ppe', access: true };
    }
    case 'equipment': {
      if (!row.entityId) return { route: null, access: false };
      const route = await new EquipmentDirectory(createDatabase(c.env.DB), resolver).viewableRoute(
        c.get('principal'),
        company,
        row.entityId,
        row.projectId,
      );
      return { route, access: route !== null };
    }
    case 'equipment_digest': {
      if (!row.projectId) return { route: null, access: false };
      const granted = await resolver.projectPermissions(userId, company.id, row.projectId);
      return granted.has('projects.view') && granted.has('projects.equipment.view')
        ? { route: `/projects/${row.projectId}/equipment?filter=${target.filter}`, access: true }
        : { route: null, access: false };
    }
    case 'document': {
      const route = row.entityId
        ? await new DocumentDirectory(createDatabase(c.env.DB), resolver).viewableRoute(
            c.get('principal'),
            company.id,
            row.entityId,
          )
        : null;
      return { route, access: route !== null };
    }
    case 'emergency': {
      const route = await new EmergencyDirectory(createDatabase(c.env.DB), resolver).viewableRoute(
        c.get('principal'),
        company.id,
        { projectId: row.projectId, entityType: row.entityType, entityId: row.entityId },
      );
      return { route, access: route !== null };
    }
    case 'my_safety_events':
      return { route: '/safety-events?tab=to_review', access: true };
    case 'safety_event': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new SafetyEventDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/safety-events/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'inspection': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new InspectionDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/inspections/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'action': {
      if (!row.entityId) return { route: null, access: false };
      const projectId = await new ActionDirectory(createDatabase(c.env.DB), resolver).viewableProject(
        c.get('principal'),
        company.id,
        row.entityId,
      );
      return projectId
        ? { route: `/projects/${projectId}/actions/${row.entityId}`, access: true }
        : { route: null, access: false };
    }
    case 'workforce_digest': {
      if (row.projectId) {
        const granted = await resolver.projectPermissions(userId, company.id, row.projectId);
        return granted.has('projects.workforce.view')
          ? { route: `/projects/${row.projectId}/workforce?attention=true`, access: true }
          : { route: null, access: false };
      }
      const granted = await resolver.companyPermissions(userId, company.id);
      return granted.has('workforce.view')
        ? { route: '/workforce?attention=true', access: true }
        : { route: null, access: false };
    }
    case 'project': {
      if (!row.projectId) return { route: null, access: false };
      const project = await new ProjectDirectory(createDatabase(c.env.DB)).get(
        company.id,
        row.projectId,
      );
      if (!project) return { route: null, access: false };
      const granted = await resolver.projectPermissions(userId, company.id, project.id);
      return granted.has(target.permission)
        ? { route: `/projects/${project.id}${target.suffix}`, access: true }
        : { route: null, access: false };
    }
    case 'company': {
      if (target.permission) {
        const granted = await resolver.companyPermissions(userId, company.id);
        if (!granted.has(target.permission)) return { route: null, access: false };
      }
      const params = JSON.parse(row.params) as NotificationParams;
      return { route: target.route(row, params), access: true };
    }
  }
}

/** `/api/v1/notifications` — PLT-17. Only the signed-in user's own notifications. */
export const notificationRoutes = new Hono<AppEnv>()
  .get('/', signedIn, validate('query', notificationListQuerySchema), async (c) => {
    const { unread, before, limit } = c.req.valid('query');
    const db = createDatabase(c.env.DB);
    const { rows, next } = await new NotificationService(db).list(
      c.get('principal').userId,
      companyOf(c).id,
      { unread, before: parseCursor(before), limit },
    );
    const names = await userNames(
      db,
      rows.flatMap((row) => (row.actorUserId ? [row.actorUserId] : [])),
    );
    const body: NotificationPageDto = {
      nextBefore: next,
      items: rows.map((row): NotificationDto => ({
        id: row.id,
        type: row.type,
        params: JSON.parse(row.params) as NotificationParams,
        actorName: row.actorUserId ? (names.get(row.actorUserId) ?? null) : null,
        projectId: row.projectId,
        createdAt: row.createdAt.getTime(),
        readAt: row.readAt?.getTime() ?? null,
      })),
    };
    return ok(c, body);
  })
  .get('/unread-count', signedIn, async (c) =>
    ok(c, {
      count: await service(c).unreadCount(c.get('principal').userId, companyOf(c).id),
    }),
  )
  .post('/read-all', signedIn, async (c) =>
    ok(c, {
      marked: await service(c).markAllRead(c.get('principal').userId, companyOf(c).id),
    }),
  )
  .post('/:id/read', signedIn, validate('param', idParam), async (c) => {
    const notifications = service(c);
    const userId = c.get('principal').userId;
    const companyId = companyOf(c).id;
    const { id } = c.req.valid('param');
    if (!(await notifications.find(userId, companyId, id))) throw new NotFoundError();
    await notifications.markRead(userId, companyId, id);
    return c.body(null, 204);
  })
  .get('/:id/open', signedIn, validate('param', idParam), async (c) => {
    const notifications = service(c);
    const userId = c.get('principal').userId;
    const companyId = companyOf(c).id;
    const row = await notifications.find(userId, companyId, c.req.valid('param').id);
    if (!row) throw new NotFoundError();
    await notifications.markRead(userId, companyId, row.id);
    return ok(c, await openTarget(c, row));
  });
