import {
  type contactOrderRequestSchema,
  type contactRequestSchema,
  type copyContactsRequestSchema,
  EMERGENCY_LIMITS,
  type EmergencyPersonOptionDto,
  generateId,
  normalizeSearchText,
  type ProjectContactDto,
} from '@hse/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { Statement } from '../../database/unit-of-work';
import { userSummaries } from '../identity';
import { WorkforceDirectory } from '../workforce';
import { type EmergencyContext, type EmergencyScope, inChunks } from './emergency-context';
import { EmergencyContactLimitError } from './emergency.errors';
import { emergencyContact, type EmergencyContactRow } from './emergency.schema';

type ContactInput = z.output<typeof contactRequestSchema>;

/** External services first, then the site team, each in its own order. */
const ORDER = [
  sql`case when ${emergencyContact.group} = 'external' then 0 else 1 end`,
  asc(emergencyContact.position),
  asc(emergencyContact.createdAt),
];
const OPTIONS_MAX = 20;

/** US-106 (O-296): the project's emergency contacts. */
export class ContactService {
  constructor(private readonly ctx: EmergencyContext) {}

  rows(companyId: string, projectId: string): Promise<EmergencyContactRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyContact)
      .where(
        and(
          eq(emergencyContact.companyId, companyId),
          eq(emergencyContact.projectId, projectId),
          isNull(emergencyContact.removedAt),
        ),
      )
      .orderBy(...ORDER)
      .all();
  }

  async list(scope: EmergencyScope): Promise<ProjectContactDto[]> {
    const rows = await this.rows(scope.tenant.id, scope.project.id);
    const left = scope.access.manage ? await this.leftOf(scope, rows) : new Set<string>();
    return rows.map((row) => ({
      id: row.id,
      group: row.group,
      role: row.role,
      roleName: row.roleName,
      name: row.name,
      phone: row.phone,
      phoneAlt: row.phoneAlt,
      hours: row.hours,
      note: row.note,
      linked: !scope.access.manage
        ? null
        : row.userId
          ? 'user'
          : row.workforceMemberId
            ? 'workforce'
            : null,
      left: left.has(row.id),
      version: row.version,
    }));
  }

  /** FR-6: linked people without access or an assignment on the project today. */
  private async leftOf(
    scope: EmergencyScope,
    rows: readonly EmergencyContactRow[],
  ): Promise<Set<string>> {
    const { tenant, project } = scope;
    const memberIds = rows.flatMap((r) => r.workforceMemberId ?? []);
    const [members, facts] = await Promise.all([
      this.ctx.audience.members(tenant.id, project.id),
      new WorkforceDirectory(this.ctx.db).facts(
        tenant.id,
        project.id,
        memberIds,
        this.ctx.today(tenant),
      ),
    ]);
    return new Set(
      rows
        .filter(
          (r) =>
            (r.userId && !members.includes(r.userId)) ||
            (r.workforceMemberId &&
              (!(facts.get(r.workforceMemberId)?.assigned ?? false) ||
                facts.get(r.workforceMemberId)?.archived)),
        )
        .map((r) => r.id),
    );
  }

  /** Project users and the crew of today; a phone only when the reader may see it on the profile. */
  async options(scope: EmergencyScope, search: string): Promise<EmergencyPersonOptionDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const { tenant, project, principal } = scope;
    const wanted = normalizeSearchText(search);
    const matches = (name: string) => normalizeSearchText(name).includes(wanted);
    const directory = new WorkforceDirectory(this.ctx.db);
    const today = this.ctx.today(tenant);
    const [memberIds, crewIds, company] = await Promise.all([
      this.ctx.audience.members(tenant.id, project.id),
      directory.crewOn(tenant.id, project.id, today),
      this.ctx.resolver.companyPermissions(principal.userId, tenant.id),
    ]);
    const seesPhones = company.has('users.view');
    const [users, crew] = await Promise.all([
      inChunks(memberIds, async (part) => [...(await userSummaries(this.ctx.db, part)).values()]),
      inChunks(crewIds, async (part) => [
        ...(await directory.facts(tenant.id, project.id, part, today)).values(),
      ]),
    ]);
    return [
      ...users
        .filter((u) => !u.former && matches(u.fullName))
        .map((u) => ({
          kind: 'user' as const,
          id: u.id,
          name: u.fullName,
          detail: null,
          phone: seesPhones || u.id === principal.userId ? u.phone : null,
        })),
      ...crew
        .filter((m) => matches(m.fullName) || (m.altName !== null && matches(m.altName)))
        .map((m) => ({
          kind: 'workforce' as const,
          id: m.id,
          name: m.fullName,
          detail: [m.jobPositionName, m.employer].filter(Boolean).join(' · ') || null,
          // A worker's record has no number of their own, and family contacts are never offered.
          phone: null,
        })),
    ]
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, OPTIONS_MAX);
  }

  private async checkPerson(
    scope: EmergencyScope,
    input: ContactInput,
    current: EmergencyContactRow | null,
  ): Promise<void> {
    const { tenant, project } = scope;
    if (input.userId && input.userId !== current?.userId) {
      const members = await this.ctx.audience.members(tenant.id, project.id);
      if (!members.includes(input.userId))
        throw new ValidationError([{ path: 'userId', message: 'notMember' }]);
    }
    if (input.workforceMemberId && input.workforceMemberId !== current?.workforceMemberId) {
      const facts = await new WorkforceDirectory(this.ctx.db).facts(
        tenant.id,
        project.id,
        [input.workforceMemberId],
        this.ctx.today(tenant),
      );
      if (!facts.get(input.workforceMemberId)?.assigned)
        throw new ValidationError([{ path: 'workforceMemberId', message: 'notMember' }]);
    }
  }

  private values(input: ContactInput) {
    return {
      group: input.group,
      role: input.role,
      roleName: input.role === 'other' ? (input.roleName ?? null) : null,
      userId: input.userId ?? null,
      workforceMemberId: input.workforceMemberId ?? null,
      name: input.name,
      phone: input.phone,
      phoneAlt: input.phoneAlt,
      hours: input.hours ?? null,
      note: input.note ?? null,
    };
  }

  private insert(
    scope: EmergencyScope,
    values: ReturnType<ContactService['values']>,
    position: number,
  ): { id: string; statement: Statement } {
    const id = generateId();
    const now = this.ctx.now();
    const by = scope.principal.userId;
    return {
      id,
      statement: this.ctx.db.insert(emergencyContact).values({
        id,
        companyId: scope.tenant.id,
        projectId: scope.project.id,
        ...values,
        position,
        removedAt: null,
        removedBy: null,
        version: 1,
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      }),
    };
  }

  /** The limit once more inside the batch, for two people adding at once. */
  private limitGuard(projectId: string, adding: number): Statement {
    return this.ctx.db
      .select({
        ok: sql<number>`case when count(*) + ${adding} <= ${EMERGENCY_LIMITS.contactsMax} then 1 else json('contacts changed') end`,
      })
      .from(emergencyContact)
      .where(and(eq(emergencyContact.projectId, projectId), isNull(emergencyContact.removedAt)));
  }

  async add(scope: EmergencyScope, input: ContactInput): Promise<ProjectContactDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const rows = await this.rows(scope.tenant.id, scope.project.id);
    if (rows.length >= EMERGENCY_LIMITS.contactsMax) throw new EmergencyContactLimitError();
    await this.checkPerson(scope, input, null);
    const added = this.insert(scope, this.values(input), nextPosition(rows));
    await this.ctx.commit(
      this.limitGuard(scope.project.id, 1),
      added.statement,
      ...this.record(scope, added.id, 'emergency_contact.added', input, { newValue: { ...input } }),
    );
    return this.list(scope);
  }

  private record(
    scope: EmergencyScope,
    id: string,
    event: 'emergency_contact.added' | 'emergency_contact.updated' | 'emergency_contact.removed',
    contact: Pick<EmergencyContactRow, 'role' | 'name'>,
    values: { oldValue?: Record<string, unknown>; newValue?: Record<string, unknown> },
  ): Statement[] {
    // The history shows the role and the name, never a phone number.
    return this.ctx.record(scope, { type: 'emergency_contact', id }, event, {
      ...values,
      snapshot: { contactRole: contact.role, contactName: contact.name },
    });
  }

  private async load(scope: EmergencyScope, id: string, version: number | undefined) {
    const row = (await this.rows(scope.tenant.id, scope.project.id)).find((r) => r.id === id);
    if (!row) throw new NotFoundError();
    if (version !== undefined && version !== row.version)
      throw new ConflictError('Someone else changed this contact. Reload to see the latest version.');
    return row;
  }

  private bump(scope: EmergencyScope, row: EmergencyContactRow, values: Partial<EmergencyContactRow>) {
    return [
      this.ctx.db
        .select({
          ok: sql<number>`case when ${emergencyContact.version} = ${row.version} then 1 else json('contact changed') end`,
        })
        .from(emergencyContact)
        .where(eq(emergencyContact.id, row.id)),
      this.ctx.db
        .update(emergencyContact)
        .set({
          ...values,
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: scope.principal.userId,
        })
        .where(eq(emergencyContact.id, row.id)),
    ];
  }

  async update(scope: EmergencyScope, id: string, input: ContactInput): Promise<ProjectContactDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const row = await this.load(scope, id, input.version);
    await this.checkPerson(scope, input, row);
    const values = this.values(input);
    const before = Object.fromEntries(
      Object.keys(values).map((key) => [key, row[key as keyof typeof values]]),
    );
    const rows = await this.rows(scope.tenant.id, scope.project.id);
    await this.ctx.commit(
      ...this.bump(scope, row, {
        ...values,
        ...(values.group === row.group ? {} : { position: nextPosition(rows) }),
      }),
      ...this.record(scope, id, 'emergency_contact.updated', input, {
        oldValue: before,
        newValue: values,
      }),
    );
    return this.list(scope);
  }

  async remove(
    scope: EmergencyScope,
    id: string,
    version: number | undefined,
  ): Promise<ProjectContactDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const row = await this.load(scope, id, version);
    await this.ctx.commit(
      ...this.bump(scope, row, { removedAt: this.ctx.now(), removedBy: scope.principal.userId }),
      ...this.record(scope, id, 'emergency_contact.removed', row, { oldValue: { name: row.name } }),
    );
    return this.list(scope);
  }

  async reorder(
    scope: EmergencyScope,
    input: z.output<typeof contactOrderRequestSchema>,
  ): Promise<ProjectContactDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const rows = (await this.rows(scope.tenant.id, scope.project.id)).filter(
      (r) => r.group === input.group,
    );
    if (
      input.ids.length !== rows.length ||
      new Set(input.ids).size !== rows.length ||
      !rows.every((r) => input.ids.includes(r.id))
    )
      throw new ConflictError('The list has changed. Reload to see the latest version.');
    await this.ctx.commit(
      ...input.ids.map((id, index) =>
        this.ctx.db
          .update(emergencyContact)
          .set({ position: index + 1 })
          .where(eq(emergencyContact.id, id)),
      ),
      ...this.ctx.record(
        scope,
        { type: 'emergency_contact', id: scope.project.id },
        'emergency_contact.reordered',
        { newValue: { group: input.group, ids: input.ids } },
      ),
    );
    return this.list(scope);
  }

  /** The external services of another project the reader may view. */
  async copy(
    scope: EmergencyScope,
    input: z.output<typeof copyContactsRequestSchema>,
  ): Promise<ProjectContactDto[]> {
    this.ctx.assertMay(scope, scope.access.manage);
    const { tenant, project, principal } = scope;
    const from = await this.ctx.accessOf(principal.userId, tenant.id, input.fromProjectId);
    if (!from.view || input.fromProjectId === project.id) throw new NotFoundError();
    const ids = [...new Set(input.contactIds)];
    const source = await this.ctx.db
      .select()
      .from(emergencyContact)
      .where(
        and(
          eq(emergencyContact.companyId, tenant.id),
          eq(emergencyContact.projectId, input.fromProjectId),
          eq(emergencyContact.group, 'external'),
          isNull(emergencyContact.removedAt),
          inArray(emergencyContact.id, ids),
        ),
      )
      .orderBy(asc(emergencyContact.position))
      .all();
    if (source.length !== ids.length)
      throw new ValidationError([{ path: 'contactIds', message: 'invalid' }]);
    const rows = await this.rows(tenant.id, project.id);
    if (rows.length + source.length > EMERGENCY_LIMITS.contactsMax)
      throw new EmergencyContactLimitError();
    const position = nextPosition(rows);
    await this.ctx.commit(
      this.limitGuard(project.id, source.length),
      ...source.map(
        (row, index) =>
          this.insert(
            scope,
            {
              group: 'external',
              role: row.role,
              roleName: row.roleName,
              userId: null,
              workforceMemberId: null,
              name: row.name,
              phone: row.phone,
              phoneAlt: row.phoneAlt,
              hours: row.hours,
              note: row.note,
            },
            position + index,
          ).statement,
      ),
      ...this.ctx.record(
        scope,
        { type: 'emergency_contact', id: project.id },
        'emergency_contact.copied',
        {
          newValue: { fromProjectId: input.fromProjectId, contactIds: ids },
          snapshot: { count: source.length },
        },
      ),
    );
    return this.list(scope);
  }
}

function nextPosition(rows: readonly EmergencyContactRow[]): number {
  return rows.reduce((max, row) => Math.max(max, row.position), 0) + 1;
}
