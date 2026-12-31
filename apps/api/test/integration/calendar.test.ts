import {
  addIsoDays,
  type CalendarDaysDto,
  type CalendarEntriesDto,
  type CalendarEntryDto,
  type CalendarType,
  COMPANY_ROLES,
  PROJECT_ROLES,
  type ProjectDashboardDto,
  zonedDayStart,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { RoleCode } from '../../src/modules/identity';
import { calendarDays, calendarSourceOf, registerCalendarSource } from '../../src/platform/calendar';
import { rowHelpers } from '../support/rows';
import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, crew, createProject, giveProjectRole, signedIn, sql } = teamHelpers(() => harness);
const insert = rowHelpers(() => harness);

const HOUR = 3_600_000;
const ZONE = 'Asia/Riyadh';
/** The instant of a wall-clock hour on a day. */
const at = (offset: number, hour: number) => zonedDayStart(day(offset), ZONE) + hour * HOUR;

let t: Team;
let second: string;
let memberId: string;
/** The records that belong on the calendar of the week, by type; id = what its list shows. */
const expected: Record<string, { list: string; ids: string[] }> = {};
const ids: Record<string, string> = {};
let number = 0;

const on = (projectId = t.projectId) => {
  number += 1;
  return {
    company_id: t.target.id,
    project_id: projectId,
    number,
    created_at: Date.now(),
    updated_at: Date.now(),
    created_by: t.admin.id,
  };
};
const actionRow = (values: Record<string, unknown>, projectId?: string) =>
  insert('action', {
    ...on(projectId),
    source_module: 'manual',
    source_label: 'Manual',
    type: 'corrective',
    priority: 'medium',
    status: 'open',
    title: 'Fix the guard rail',
    owner_id: t.officer.id,
    due_on: day(1),
    ...values,
  });
const talkRow = (values: Record<string, unknown>, projectId?: string) =>
  insert('toolbox_talk', {
    ...on(projectId),
    status: 'in_progress',
    topic_title: JSON.stringify({ en: 'Heat stress', ar: 'الإجهاد الحراري' }),
    topic_points: '[]',
    covered_points: '[]',
    additional_topics: '[]',
    questions: '[]',
    addenda: '[]',
    conductor_id: t.supervisor.id,
    starts_at: at(1, 7),
    talk_date: day(1),
    ...values,
  });
let permitTemplate: { id: string; version: string };
const permitRow = (values: Record<string, unknown>, projectId?: string) =>
  insert('permit', {
    ...on(projectId),
    template_id: permitTemplate.id,
    template_version_id: permitTemplate.version,
    category: 'hot_work',
    status: 'active',
    description: 'Welding',
    starts_at: at(1, 22),
    ends_at: at(2, 2),
    activated_at: at(1, 22),
    requester_id: t.supervisor.id,
    field_values: '{}',
    ...values,
  });
const drillRow = (values: Record<string, unknown>) =>
  insert('emergency_drill', {
    ...on(),
    type: 'fire',
    title: 'Fire drill',
    status: 'planned',
    assembly_points: '[]',
    observer_ids: '[]',
    coordinator_id: t.officer.id,
    planned_at: at(3, 10),
    ...values,
  });
const recordRow = (values: Record<string, unknown>) =>
  insert('workforce_record', {
    company_id: t.target.id,
    workforce_member_id: memberId,
    kind: 'certificate',
    name: 'Rigger',
    expires_on: day(3),
    ...values,
  });

interface Ask {
  from?: string;
  to?: string;
  scope?: 'mine' | 'projects';
  type?: CalendarType;
  project?: string;
  page?: number;
}
const query = ({ from = day(0), to = day(6), scope = 'projects', ...rest }: Ask) =>
  new URLSearchParams({
    from,
    to,
    scope,
    ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, String(value)])),
  }).toString();
const entries = async (who: Person, ask: Ask = {}) =>
  must(await who.client.call<CalendarEntriesDto>('GET', `/calendar/entries?${query(ask)}`));
const days = async (who: Person, ask: Ask = {}) =>
  must(await who.client.call<CalendarDaysDto>('GET', `/calendar/days?${query(ask)}`));
const idsOf = (items: CalendarEntryDto[]) => items.map((item) => item.id).sort();
const perDay = (items: CalendarEntryDto[]) => {
  const counts: Record<string, Record<string, number>> = {};
  for (const { date, type } of items) {
    const its = (counts[date] ??= {});
    its[type] = (its[type] ?? 0) + 1;
  }
  return counts;
};

beforeAll(async () => {
  harness = await startIntegrationEnv();
  t = await team();
  second = (await createProject(t.admin.client)).id;
  const first = async (text: string, ...bind: unknown[]) =>
    (await harness.env.DB.prepare(text).bind(...bind).first<{ id: string }>())?.id ?? '';
  await t.admin.client.call('GET', '/safety-event-settings');
  await t.officer.client.call('GET', `/projects/${t.projectId}/permit-templates`);
  await t.admin.client.call('GET', `/projects/${t.projectId}/equipment/options`);
  await t.admin.client.call('GET', '/document-settings/categories');
  const [category] = must(await t.admin.client.call<{ id: string }[]>('GET', '/inspection-categories'));
  const template = must(
    await t.admin.client.call<{ id: string }>('POST', '/inspection-templates', {
      body: { nameEn: 'Daily check', nameAr: 'فحص يومي', categoryId: category?.id },
    }),
    201,
  );
  const company = t.target.id;
  const permitTemplateId = await first('SELECT id FROM permit_template WHERE company_id = ?', company);
  permitTemplate = {
    id: permitTemplateId,
    version: await first('SELECT id FROM permit_template_version WHERE template_id = ?', permitTemplateId),
  };

  const inspectionVersion = await first(
    'SELECT id FROM inspection_template_version WHERE template_id = ?',
    template.id,
  );
  const inspectionRow = (values: Record<string, unknown>) =>
    insert('inspection', {
      ...on(),
      template_id: template.id,
      template_version_id: inspectionVersion,
      status: 'draft',
      inspector_id: t.inspector.id,
      ...values,
    });
  expected.inspections = {
    list: 'inspections',
    ids: [
      await inspectionRow({ planned_on: day(0) }),
      await inspectionRow({ planned_on: day(5), status: 'closed' }),
      await inspectionRow({ planned_on: null, inspected_on: day(2), status: 'submitted' }),
    ],
  };
  await inspectionRow({ planned_on: day(1), cancelled_at: Date.now() });

  expected.permits = {
    list: 'permits',
    ids: [await permitRow({}), await permitRow({ status: 'pending', activated_at: null })],
  };
  await permitRow({ status: 'draft', activated_at: null });
  await permitRow({ rejected_at: Date.now(), status: 'pending' });
  await permitRow({ cancelled_at: Date.now() });

  const assessmentRow = (values: Record<string, unknown>) =>
    insert('risk_assessment', {
      ...on(),
      series_id: crypto.randomUUID(),
      revision: 0,
      kind: 'jsa',
      title: 'Lifting beams',
      scope: 'Lifting',
      owner_id: t.supervisor.id,
      status: 'approved',
      matrix_version: 1,
      review_due_on: day(4),
      ...values,
    });
  expected.risk_assessments = { list: 'risk-assessments', ids: [await assessmentRow({})] };
  await assessmentRow({ status: 'superseded' });
  await assessmentRow({ status: 'draft' });

  expected.toolbox_talks = {
    list: 'toolbox-talks',
    ids: [await talkRow({}), await talkRow({ status: 'draft', starts_at: at(1, 6) })],
  };
  await talkRow({ cancelled_at: Date.now() });

  ids.planned = await drillRow({});
  ids.held = await drillRow({ status: 'held', planned_at: at(-20, 9), held_at: at(0, 9) });
  expected.drills = { list: 'emergency/drills', ids: [ids.planned, ids.held] };
  await drillRow({ cancelled_at: Date.now() });

  expected.actions = {
    list: 'actions',
    ids: [
      await actionRow({}),
      await actionRow({ status: 'completed', owner_id: t.worker.id }),
      await actionRow({ due_on: day(6), owner_id: t.worker.id }),
    ],
  };
  await actionRow({ status: 'verified' });
  await actionRow({ status: 'closed' });
  await actionRow({ voided_at: Date.now() });
  await actionRow({ due_on: day(7) });

  const eventRow = (values: Record<string, unknown>) =>
    insert('safety_event', {
      ...on(),
      type_id: type,
      family: 'incident',
      title: 'Loose board',
      occurred_at: Date.now() - HOUR,
      reported_by: t.worker.id,
      reported_severity: 'low',
      status: 'under_investigation',
      received_at: Date.now(),
      ...values,
    });
  const type = await first('SELECT id FROM safety_event_type WHERE company_id = ?', company);
  const event = await eventRow({});
  const finished = await eventRow({ status: 'corrective_action' });
  for (const [eventId, completed] of [
    [event, null],
    [finished, Date.now()],
  ] as const)
    await insert('safety_event_investigation', {
      company_id: company,
      event_id: eventId,
      lead_id: t.officer.id,
      due_on: day(2),
      completed_at: completed,
    });
  expected.investigations = { list: 'safety-events', ids: [event] };

  const [member] = await crew(t, ['Karim Adel']);
  memberId = member?.id ?? '';
  ids.certificate = await recordRow({});
  ids.medical = await recordRow({ kind: 'medical', type: 'unfit', issued_on: day(-30), expires_on: day(4) });
  await recordRow({ kind: 'medical', type: 'fit', issued_on: day(-300), expires_on: day(1) });
  await recordRow({ voided_at: Date.now() });
  await recordRow({ replaced_at: Date.now() });

  const equipmentCategory = await first('SELECT id FROM equipment_category WHERE company_id = ?', company);
  const equipmentRow = (code: string, values: Record<string, unknown> = {}) =>
    insert('equipment', {
      company_id: company,
      code,
      code_key: code.toLowerCase(),
      name: code,
      search_key: code,
      category_id: equipmentCategory,
      ownership: 'owned',
      ...values,
    });
  const crane = await equipmentRow('Crane');
  const store = await equipmentRow('Store');
  const retired = await equipmentRow('Retired', { retired_at: Date.now() });
  for (const id of [crane, retired])
    await insert('equipment_assignment', {
      company_id: company,
      equipment_id: id,
      project_id: t.projectId,
      from_on: day(-5),
    });
  const schedule = (id: string, active: number) =>
    insert('equipment_schedule', {
      company_id: company,
      equipment_id: id,
      template_id: crypto.randomUUID(),
      interval_unit: 'day',
      interval_count: 1,
      next_due_on: day(1),
      active,
    });
  const certificate = (id: string) =>
    insert('equipment_certificate', {
      company_id: company,
      equipment_id: id,
      type: 'insurance',
      expires_on: day(2),
    });
  ids.crane = crane;
  ids.schedule = await schedule(crane, 1);
  await schedule(crane, 0);
  await schedule(retired, 1);
  ids.insurance = await certificate(crane);
  ids.storeInsurance = await certificate(store);

  const documentCategory = await first('SELECT id FROM document_category WHERE company_id = ?', company);
  const documentRow = async (values: Record<string, unknown>) => {
    const version = crypto.randomUUID();
    const id = await insert('document', {
      ...on(),
      title: 'Crane licence',
      search_key: 'crane licence',
      tags: '[]',
      access: 'open',
      category_id: documentCategory,
      current_version_id: version,
      expires_on: day(5),
      ...values,
    });
    await insert('document_version', {
      id: version,
      company_id: company,
      document_id: id,
      number: 1,
      file_name: 'licence.pdf',
      created_at: Date.now(),
      created_by: t.officer.id,
    });
    return id;
  };
  ids.restricted = await documentRow({ access: 'restricted' });
  expected.documents = { list: 'documents', ids: [await documentRow({}), ids.restricted] };
  await documentRow({ deleted_at: Date.now() });
  ids.companyDocument = await documentRow({ project_id: null });

  await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', day(6), t.projectId);
  ids.plan = await insert('emergency_plan', {
    ...Object.fromEntries(Object.entries(on()).filter(([key]) => key !== 'number')),
    revision: 1,
    status: 'approved',
    language: 'en',
    content: '{}',
    editor_ids: '[]',
    review_on: day(3),
  });
});
afterAll(async () => {
  await harness.dispose();
});

async function asRole(role: RoleCode): Promise<Person> {
  const { account, client } = await signedIn(t.target, role);
  if ((PROJECT_ROLES as readonly string[]).includes(role))
    await giveProjectRole(account.id, t.target, t.projectId, role);
  return { id: account.id, client };
}

describe('US-118 calendar', () => {
  it.each([...new Set<RoleCode>([...COMPANY_ROLES, ...PROJECT_ROLES])])(
    'shows what the lists show, and counts it: %s',
    async (role) => {
      const who = await asRole(role);
      const { items, unavailable, more } = await entries(who, { project: t.projectId });
      expect(unavailable).toEqual([]);
      expect(more).toBe(false);
      const of = (type: CalendarType) => [
        ...new Set(items.filter((item) => item.type === type).map((item) => item.id)),
      ];
      const listed = async (path: string) => {
        const answer = await who.client.call<{ items: { id: string }[] }>(
          'GET',
          `/projects/${t.projectId}/${path}`,
        );
        return answer.status === 200 ? answer.body.data.items.map((row) => row.id) : [];
      };
      for (const [type, { list, ids: right }] of Object.entries(expected)) {
        let shown = (await listed(list)).filter((id) => right.includes(id));
        // The list shows an event to who reported it, but not its investigation (O-167).
        if (type === 'investigations') {
          const readable = await Promise.all(
            shown.map(async (id) => {
              const { body } = await who.client.call<{ investigation: unknown }>(
                'GET',
                `/projects/${t.projectId}/safety-events/${id}`,
              );
              return body.data.investigation !== null;
            }),
          );
          shown = shown.filter((_, index) => readable[index]);
        }
        expect(of(type as CalendarType).sort(), `${role} ${type}`).toEqual(shown.sort());
      }
      const equipment = (await listed('equipment')).includes(ids.crane ?? '');
      expect(of('equipment_inspections')).toEqual(equipment ? [ids.schedule] : []);
      expect(of('equipment_certificates')).toEqual(equipment ? [ids.insurance] : []);
      const { permissions } = must(
        await who.client.call<{ permissions: string[] }>('GET', '/auth/me'),
      );
      const people = await who.client.call('GET', `/projects/${t.projectId}/workforce`);
      expect(of('worker_records').sort()).toEqual(
        people.status !== 200
          ? []
          : [ids.certificate, ...(permissions.includes('workforce.personal.view') ? [ids.medical] : [])].sort(),
      );
      const reads = await who.client.call<{ myPermissions: string[] }>(
        'GET',
        `/projects/${t.projectId}`,
      );
      const plan = reads.status === 200 && reads.body.data.myPermissions.includes('projects.emergency.view');
      expect(of('projects').sort()).toEqual(
        [...(reads.status === 200 ? [t.projectId] : []), ...(plan ? [ids.plan] : [])].sort(),
      );

      // Each number is the number of entries, for one project and for all.
      for (const ask of [{ project: t.projectId }, {}, { scope: 'mine' as const }]) {
        const list = (await entries(who, ask)).items;
        const counted = Object.fromEntries((await days(who, ask)).days.map((row) => [row.date, row.counts]));
        expect(counted).toEqual(perDay(list));
      }
      // "Next 7 days" of the project shows nothing that the calendar doesn't have (US-065).
      const board = await who.client.call<ProjectDashboardDto>('GET', `/projects/${t.projectId}/dashboard`);
      if (board.status === 200)
        for (const line of board.body.data.upcoming) expect(idsOf(items)).toContain(line.id);
    },
  );

  it('shows only what is my own under "Mine", and all of it under my projects', async () => {
    const mine = async (who: Person) => (await entries(who, { scope: 'mine' })).items;
    const kinds = (items: CalendarEntryDto[]) => [...new Set(items.map((item) => item.type))].sort();
    expect(kinds(await mine(t.officer))).toEqual(['actions', 'documents', 'drills', 'investigations']);
    expect(kinds(await mine(t.inspector))).toEqual(['inspections']);
    expect(kinds(await mine(t.supervisor))).toEqual(['permits', 'risk_assessments', 'toolbox_talks']);
    expect(await mine(t.worker)).toHaveLength(2);
    for (const who of [t.officer, t.supervisor, t.inspector, t.worker]) {
      const all = idsOf((await entries(who)).items);
      for (const id of idsOf(await mine(who))) expect(all).toContain(id);
    }
    // A collaborator, and a follower of a document.
    const action = await actionRow({ due_on: day(3) });
    await insert('action_collaborator', { action_id: action, user_id: t.inspector.id });
    expect(idsOf(await mine(t.inspector))).toContain(action);
    const [open] = expected.documents?.ids ?? [];
    await sql('INSERT INTO document_follower (document_id, user_id, created_at) VALUES (?, ?, 1)', open, t.inspector.id);
    expect(idsOf(await mine(t.inspector))).toContain(open);
    await sql('DELETE FROM document_follower');
    await sql('DELETE FROM action_collaborator');
    await sql('DELETE FROM action WHERE id = ?', action);
  });

  it('shows people their own records, and those without a project what is theirs', async () => {
    const { account, client } = await signedIn(t.target, 'worker');
    const who = { id: account.id, client };
    expect((await entries(who, { scope: 'mine' })).items).toEqual([]);
    await sql('UPDATE user SET workforce_member_id = ? WHERE id = ?', memberId, account.id);
    for (const scope of ['mine', 'projects'] as const) {
      const items = (await entries(who, { scope, type: 'worker_records' })).items;
      expect(idsOf(items)).toEqual([ids.certificate, ids.medical].sort());
      expect(items.map((item) => item.href)).toEqual(['/me/workforce', '/me/workforce']);
      // Of a medical check only that it expires, also not the result.
      expect(items.find((item) => item.id === ids.medical)?.record).toEqual({
        kind: 'medical',
        type: null,
        name: null,
      });
    }
    await sql('UPDATE user SET workforce_member_id = NULL WHERE id = ?', account.id);
    await sql("UPDATE workforce_member SET status = 'terminated' WHERE id = ?", memberId);
    expect((await entries(t.admin, { type: 'worker_records' })).items).toEqual([]);
    await sql("UPDATE workforce_member SET status = 'active' WHERE id = ?", memberId);
  });

  it('names a worker only for readers who may open the profile', async () => {
    const [named] = (await entries(t.admin, { type: 'worker_records' })).items;
    expect(named).toMatchObject({ title: { en: 'Karim Adel' }, href: `/workforce/${memberId}` });
    const me = must(await t.pm.client.call<{ permissions: string[] }>('GET', '/auth/me'));
    if (!me.permissions.includes('workforce.view'))
      expect((await entries(t.pm, { type: 'worker_records' })).items).toMatchObject([
        { title: null, record: null, href: `/projects/${t.projectId}/workforce?attention=true` },
      ]);
  });

  it('puts a permit on every day it touches, and states in words', async () => {
    const own = (await createProject(t.admin.client)).id;
    const on2 = async (from: number, to: number, values = {}) =>
      permitRow({ starts_at: from, ends_at: to, ...values }, own);
    const night = await on2(at(1, 22), at(2, 2));
    const midnight = await on2(at(3, 8), at(4, 0));
    const long = await on2(at(-3, 8), at(9, 8));
    const ended = await on2(at(0, 0), Date.now() - 1);
    const closed = await on2(at(5, 8), at(5, 9), { status: 'closed' });
    const items = (await entries(t.admin, { project: own, type: 'permits' })).items;
    const datesOf = (id: string) => items.filter((item) => item.id === id).map((item) => item.date);
    expect(datesOf(night)).toEqual([day(1), day(2)]);
    expect(datesOf(midnight)).toEqual([day(3)]);
    expect(datesOf(long)).toEqual([0, 1, 2, 3, 4, 5, 6].map(day));
    expect(items.filter((item) => item.id === long).every((item) => item.allDay)).toBe(true);
    const stateOf = (id: string) => items.find((item) => item.id === id)?.state;
    expect([stateOf(night), stateOf(ended), stateOf(closed)]).toEqual([null, 'expired', 'done']);
    // A page can start in the middle of it.
    const later = (await entries(t.admin, { project: own, from: day(2), to: day(2) })).items;
    expect(idsOf(later)).toEqual([night, long].sort());
    await actionRow({ due_on: day(-1), title: 'Late' }, own);
    expect((await entries(t.admin, { project: own, from: day(-1), to: day(-1), type: 'actions' })).items).toMatchObject([
      { title: { en: 'Late' }, state: 'overdue', startsAt: null, allDay: true },
    ]);
  });

  it('orders a day: whole day by type, then by time', async () => {
    const own = (await createProject(t.admin.client)).id;
    await talkRow({ starts_at: at(1, 9), topic_title: '{"en":"Nine"}' }, own);
    await talkRow({ starts_at: at(1, 7), topic_title: '{"en":"Seven"}' }, own);
    await permitRow({ starts_at: at(1, 8), ends_at: at(1, 12), description: 'Eight' }, own);
    await permitRow({ starts_at: at(0, 22), ends_at: at(1, 2), description: 'From last night' }, own);
    await actionRow({ title: 'Action' }, own);
    await permitRow({ starts_at: at(-1, 0), ends_at: at(3, 0), description: 'All day' }, own);
    const { items } = await entries(t.admin, { project: own, from: day(1), to: day(1) });
    expect(items.map((item) => item.title?.en)).toEqual([
      'All day',
      'Action',
      'From last night',
      'Seven',
      'Eight',
      'Nine',
    ]);
  });

  it('gives a busy day in pages of 100 without losing or repeating one', async () => {
    const own = (await createProject(t.admin.client)).id;
    for (let index = 0; index < 150; index += 1)
      await (index % 2 ? talkRow({ starts_at: at(1, 6) + index * 60_000 }, own) : actionRow({}, own));
    const first = await entries(t.admin, { project: own });
    const next = await entries(t.admin, { project: own, page: 2 });
    expect([first.items.length, first.more, next.items.length, next.more]).toEqual([100, true, 50, false]);
    expect(new Set([...idsOf(first.items), ...idsOf(next.items)]).size).toBe(150);
    expect((await days(t.admin, { project: own })).days).toEqual([
      { date: day(1), counts: { actions: 75, toolbox_talks: 75 }, lines: [] },
    ]);
    // The lines of a month are the first entries of each day.
    await actionRow({ due_on: day(2) }, own);
    const { days: month } = must(
      await t.admin.client.call<CalendarDaysDto>(
        'GET',
        `/calendar/days?${query({ project: own, to: day(41) })}&lines=3`,
      ),
    );
    expect(month.map((row) => row.lines.map((line) => line.id))).toEqual([
      first.items.slice(0, 3).map((item) => item.id),
      [expect.any(String)],
    ]);
  });

  it('follows a new date and a cancelled record at once', async () => {
    const own = (await createProject(t.admin.client)).id;
    const talk = await talkRow({}, own);
    const dates = async () => (await days(t.admin, { project: own })).days.map((row) => row.date);
    expect(await dates()).toEqual([day(1)]);
    await sql('UPDATE toolbox_talk SET talk_date = ?, starts_at = ? WHERE id = ?', day(4), at(4, 7), talk);
    expect(await dates()).toEqual([day(4)]);
    await sql('UPDATE toolbox_talk SET cancelled_at = 1 WHERE id = ?', talk);
    expect(await dates()).toEqual([]);
  });

  it('keeps out archived projects, projects without access and other companies', async () => {
    const own = (await createProject(t.admin.client)).id;
    const action = await actionRow({ owner_id: t.worker.id }, own);
    expect(idsOf((await entries(t.admin)).items)).toContain(action);
    // Without a role on that project the action isn't the worker's to open.
    expect(idsOf((await entries(t.worker, { scope: 'mine' })).items)).not.toContain(action);
    expect((await entries(t.worker, { project: own })).items).toEqual([]);
    await sql("UPDATE project SET status = 'archived', expected_end_date = ? WHERE id = ?", day(1), own);
    expect(idsOf((await entries(t.admin)).items)).not.toContain(action);
    expect((await entries(t.admin, { project: own })).items).toEqual([]);
    const other = await team();
    expect((await entries(other.admin)).items).toEqual([]);
    expect((await entries(other.admin, { project: t.projectId })).items).toEqual([]);
    expect((await days(other.admin, { project: t.projectId })).days).toEqual([]);
  });

  it('shows company documents and equipment in store only without a project filter', async () => {
    const all = async (type: CalendarType) => idsOf((await entries(t.admin, { type })).items);
    expect(await all('documents')).toContain(ids.companyDocument);
    expect(await all('equipment_certificates')).toContain(ids.storeInsurance);
    const one = idsOf((await entries(t.admin, { project: t.projectId })).items);
    expect(one).not.toContain(ids.companyDocument);
    expect(one).not.toContain(ids.storeInsurance);
    const [document] = (await entries(t.admin, { type: 'documents' })).items.filter(
      (item) => item.id === ids.companyDocument,
    );
    expect(document).toMatchObject({
      project: null,
      href: `/documents/${ids.companyDocument ?? ''}`,
      reference: expect.stringMatching(/^DOC-\d{4}$/) as string,
    });
    expect((await entries(t.admin, { project: second })).items).toEqual([]);
  });

  it('checks the period', async () => {
    const call = (path: string, from: string, to: string) =>
      t.admin.client.call('GET', `/calendar/${path}?from=${from}&to=${to}`);
    must(await call('days', day(0), day(41)));
    refused(await call('days', day(0), day(42)), 422, 'VALIDATION_FAILED');
    refused(await call('days', day(1), day(0)), 422, 'VALIDATION_FAILED');
    refused(await call('entries', day(0), day(7)), 422, 'VALIDATION_FAILED');
    refused(await t.admin.client.call('GET', `/calendar/days?${query({})}&type=meetings`), 422);
  });

  it('answers with the rest when one source fails, and names it', async () => {
    const real = calendarSourceOf('permit');
    if (!real) throw new Error('no source');
    registerCalendarSource({
      ...real,
      rows: (input) => {
        const rows = real.rows(input);
        return rows && { ...rows, where: [...rows.where, rows.id, real.rows as never] };
      },
    });
    try {
      const result = await entries(t.admin);
      expect(result.unavailable).toEqual(['permits']);
      expect(result.items.length).toBeGreaterThan(5);
      expect((await days(t.admin)).unavailable).toEqual(['permits']);
    } finally {
      registerCalendarSource(real);
    }
    expect((await entries(t.admin)).unavailable).toEqual([]);
  });

  it('cuts days in the time zone, also when the clocks change', () => {
    const hours = (from: string, zone: string) =>
      calendarDays(from, addIsoDays(from, 2), zone).map((row) => (row.end - row.start) / HOUR);
    expect(hours('2027-03-27', 'Europe/London')).toEqual([24, 23, 24]);
    expect(hours('2027-10-30', 'Europe/London')).toEqual([24, 25, 24]);
    expect(hours('2027-03-27', ZONE)).toEqual([24, 24, 24]);
    expect(calendarDays('2027-03-01', '2027-03-01', ZONE)[0]?.start).toBe(Date.parse('2027-02-28T21:00:00Z'));
    expect(today()).toHaveLength(10);
  });
});
