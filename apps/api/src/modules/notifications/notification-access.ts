import {
  NOTIFICATION_REGISTRY,
  type NotificationOpenDto,
  type NotificationParams,
} from '@hse/shared';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import type { NotificationRow } from '../../platform/notification';
import { ActionDirectory } from '../action';
import { DocumentDirectory } from '../document';
import { EmergencyDirectory } from '../emergency';
import { EquipmentDirectory } from '../equipment';
import type { PermissionResolver } from '../identity';
import { InspectionDirectory } from '../inspection';
import { PermitDirectory } from '../permit';
import { ProjectDirectory } from '../project';
import { RiskAssessmentDirectory } from '../risk-assessment';
import { SafetyEventDirectory } from '../safety-event';
import { ToolboxTalkDirectory } from '../toolbox-talk';

const NO_ACCESS: NotificationOpenDto = { route: null, access: false };
const open = (route: string | null): NotificationOpenDto => ({ route, access: true });
const opensIf = (route: string | null): NotificationOpenDto => ({ route, access: route !== null });

/** Where the pages of a project's records stand. */
const RECORD_PATHS = {
  action: 'actions',
  inspection: 'inspections',
  safety_event: 'safety-events',
  risk_assessment: 'risk-assessments',
  permit: 'permits',
  toolbox_talk: 'toolbox-talks',
} as const;

/**
 * T-41: what one person may open of their notifications now. "Open" in the app and the emails
 * (T-184) ask the same question here.
 */
export class NotificationAccess {
  private readonly records: Record<
    keyof typeof RECORD_PATHS,
    { viewableProject(principal: Principal, companyId: string, id: string): Promise<string | null> }
  >;
  private readonly known = new Map<string, Promise<NotificationOpenDto>>();

  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver,
    private readonly principal: Principal,
    private readonly company: Pick<TenantCompany, 'id' | 'timeZone'>,
  ) {
    this.records = {
      action: new ActionDirectory(db, resolver),
      inspection: new InspectionDirectory(db, resolver),
      safety_event: new SafetyEventDirectory(db, resolver),
      risk_assessment: new RiskAssessmentDirectory(db, resolver),
      permit: new PermitDirectory(db, resolver),
      toolbox_talk: new ToolboxTalkDirectory(db, resolver),
    };
  }

  /** Several notifications about one record ask once. */
  target(row: NotificationRow): Promise<NotificationOpenDto> {
    const { target } = NOTIFICATION_REGISTRY[row.type];
    const key = JSON.stringify([target, row.projectId, row.entityType, row.entityId, row.params]);
    const simple =
      target.kind in RECORD_PATHS ? `${target.kind}:${row.entityId ?? ''}` : key;
    let answer = this.known.get(simple);
    if (!answer) {
      answer = this.find(row);
      this.known.set(simple, answer);
    }
    return answer;
  }

  private async find(row: NotificationRow): Promise<NotificationOpenDto> {
    const { target } = NOTIFICATION_REGISTRY[row.type];
    const { db, resolver, principal, company } = this;
    const { userId } = principal;
    const { projectId, entityId } = row;
    switch (target.kind) {
      case 'none':
        return open(null);
      case 'my_actions':
        return open('/my-actions?due=overdue,due_today');
      case 'my_inspections':
        return open('/inspections?tab=to_review');
      case 'my_safety_events':
        return open('/safety-events?tab=to_review');
      case 'my_risk_assessments':
        return open('/risk-assessments?tab=review_due');
      case 'action':
      case 'inspection':
      case 'safety_event':
      case 'risk_assessment':
      case 'permit':
      case 'toolbox_talk': {
        if (!entityId) return NO_ACCESS;
        const project = await this.records[target.kind].viewableProject(
          principal,
          company.id,
          entityId,
        );
        return project
          ? open(`/projects/${project}/${RECORD_PATHS[target.kind]}/${entityId}`)
          : NO_ACCESS;
      }
      case 'equipment':
        return opensIf(
          entityId
            ? await new EquipmentDirectory(db, resolver).viewableRoute(
                principal,
                company,
                entityId,
                projectId,
              )
            : null,
        );
      case 'emergency':
        return opensIf(
          await new EmergencyDirectory(db, resolver).viewableRoute(principal, company.id, {
            projectId,
            entityType: row.entityType,
            entityId,
          }),
        );
      case 'document':
        return opensIf(
          entityId
            ? await new DocumentDirectory(db, resolver).viewableRoute(principal, company.id, entityId)
            : null,
        );
      case 'document_digest': {
        const documents = new DocumentDirectory(db, resolver);
        if (row.entityType === 'document' && entityId)
          return opensIf(await documents.viewableRoute(principal, company.id, entityId));
        const library = await documents.libraryRoute(principal, company.id, projectId);
        return library ? open(`${library}?expiry=${target.filter}`) : NO_ACCESS;
      }
      case 'ppe': {
        if (!projectId) return open('/me/ppe');
        const granted = await resolver.projectPermissions(userId, company.id, projectId);
        return granted.has('projects.view') && granted.has('projects.ppe.view')
          ? open(`/projects/${projectId}${target.suffix}`)
          : open('/me/ppe');
      }
      case 'equipment_digest': {
        if (!projectId) return NO_ACCESS;
        const granted = await resolver.projectPermissions(userId, company.id, projectId);
        return granted.has('projects.view') && granted.has('projects.equipment.view')
          ? open(`/projects/${projectId}/equipment?filter=${target.filter}`)
          : NO_ACCESS;
      }
      case 'workforce_digest': {
        if (projectId) {
          const granted = await resolver.projectPermissions(userId, company.id, projectId);
          return granted.has('projects.workforce.view')
            ? open(`/projects/${projectId}/workforce?attention=true`)
            : NO_ACCESS;
        }
        const granted = await resolver.companyPermissions(userId, company.id);
        return granted.has('workforce.view') ? open('/workforce?attention=true') : NO_ACCESS;
      }
      case 'project': {
        if (!projectId) return NO_ACCESS;
        const project = await new ProjectDirectory(db).get(company.id, projectId);
        if (!project) return NO_ACCESS;
        const granted = await resolver.projectPermissions(userId, company.id, project.id);
        return granted.has(target.permission)
          ? open(`/projects/${project.id}${target.suffix}`)
          : NO_ACCESS;
      }
      case 'company': {
        if (target.permission) {
          const granted = await resolver.companyPermissions(userId, company.id);
          if (!granted.has(target.permission)) return NO_ACCESS;
        }
        return open(target.route(entityId ?? '', JSON.parse(row.params) as NotificationParams));
      }
    }
  }
}
