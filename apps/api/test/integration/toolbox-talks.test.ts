import {
  addIsoDays,
  addIsoMonths,
  type HazardTypeListDto,
  type MyToolboxTalksPageDto,
  type RiskAssessmentDto,
  type TimelinePageDto,
  type ToolboxTalkDto,
  type ToolboxTalkPageDto,
  type ToolboxTalkTopicDto,
  type WorkforceListDto,
  type WorkforceMemberDto,
  zonedIsoDate,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TestClient } from '../support/http';
import { signatureForm, signaturePng } from '../support/png';
import { projectHelpers } from '../support/projects';
import type { SeededCompany } from '../support/seed';
import { createDatabase } from '../../src/database/client';
import { loadConfig } from '../../src/config/config';
import { Logger } from '../../src/core/logging/logger';
import { remindTalksTomorrow } from '../../src/modules/toolbox-talk';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { company, signedIn, createProject, giveProjectRole } = projectHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const uuid = () => crypto.randomUUID();
const today = () => zonedIsoDate(Date.now(), 'Asia/Riyadh');

interface Person {
  id: string;
  client: TestClient;
}

interface Team {
  target: SeededCompany;
  projectId: string;
  projectCode: string;
  admin: Person;
  pm: Person;
  officer: Person;
  supervisor: Person;
  engineer: Person;
  worker: Person;
  client: Person;
}

async function team(): Promise<Team> {
  const target = await company();
  const { account: ca, client: admin } = await signedIn(target, 'company_administrator');
  const project = await createProject(admin);
  const member = async (role: 'project_manager' | 'safety_officer' | 'supervisor' | 'site_engineer' | 'worker' | 'client') => {
    const { account, client } = await signedIn(target, role);
    await giveProjectRole(account.id, target, project.id, role);
    return { id: account.id, client };
  };
  return {
    target,
    projectId: project.id,
    projectCode: project.code,
    admin: { id: ca.id, client: admin },
    pm: await member('project_manager'),
    officer: await member('safety_officer'),
    supervisor: await member('supervisor'),
    engineer: await member('site_engineer'),
    worker: await member('worker'),
    client: await member('client'),
  };
}

const base = (t: Team) => `/projects/${t.projectId}/toolbox-talks`;

async function person(t: Team, fullName: string): Promise<WorkforceMemberDto> {
  const positions = await t.admin.client.call<WorkforceListDto>('GET', '/workforce/lists/job_position');
  const welder = positions.body.data.items.find((i) => i.seedKey === 'welder');
  const result = await t.admin.client.call<WorkforceMemberDto>('POST', '/workforce', {
    body: { category: 'contractor', fullName, nationality: 'EG', employer: 'Al-Bina Co.', jobPositionId: welder?.id },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

async function crew(t: Team, names: string[]): Promise<WorkforceMemberDto[]> {
  const people: WorkforceMemberDto[] = [];
  for (const name of names) people.push(await person(t, name));
  const assigned = await t.admin.client.call('POST', `/projects/${t.projectId}/workforce`, {
    body: { memberIds: people.map((p) => p.id), positionId: 'own', startDate: addIsoDays(today(), -1) },
  });
  expect(assigned.status, JSON.stringify(assigned.body.error)).toBe(201);
  return people;
}

async function topics(t: Team): Promise<ToolboxTalkTopicDto[]> {
  const list = await t.supervisor.client.call<ToolboxTalkTopicDto[]>('GET', `/projects/${t.projectId}/toolbox-talk-topics`);
  expect(list.status, JSON.stringify(list.body.error)).toBe(200);
  return list.body.data;
}

async function newTalk(t: Team, by: Person = t.supervisor, extra: Record<string, unknown> = {}): Promise<ToolboxTalkDto> {
  const [topic] = await topics(t);
  const result = await by.client.call<ToolboxTalkDto>('POST', base(t), {
    body: { topicId: topic?.id, date: today(), startTime: '07:00', durationMinutes: 15, ...extra },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

async function step(by: Person, t: Team, talk: ToolboxTalkDto, body: Record<string, unknown>): Promise<ToolboxTalkDto> {
  const result = await by.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/transitions`, {
    body: { version: talk.version, ...body },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(200);
  return result.body.data;
}

async function sign(by: Person, t: Team, talk: ToolboxTalkDto, fields: Record<string, string>, png?: Uint8Array) {
  return by.client.raw('POST', `${base(t)}/${talk.id}/signatures`, { body: await signatureForm(fields, png) });
}

async function latest(by: Person, t: Team, id: string): Promise<ToolboxTalkDto> {
  const found = await by.client.call<ToolboxTalkDto>('GET', `${base(t)}/${id}`);
  expect(found.status, JSON.stringify(found.body.error)).toBe(200);
  return found.body.data;
}

async function count(sql: string, ...values: unknown[]): Promise<number> {
  const row = await harness.env.DB.prepare(sql)
    .bind(...values)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

describe('US-086 topics and toolbox talk creation', () => {
  it('seeds twelve topics, manages them in settings and creates, copies and edits talks', async () => {
    const t = await team();
    const library = await topics(t);
    expect(library).toHaveLength(12);
    expect(library.every((x) => x.seeded && x.title.en && x.title.ar)).toBe(true);

    // Settings: admin may manage, a supervisor may not.
    const refused = await t.supervisor.client.call('GET', '/toolbox-talk-settings/topics');
    expect(refused.status).toBe(403);
    const added = await t.admin.client.call<ToolboxTalkTopicDto>('POST', '/toolbox-talk-settings/topics', {
      body: {
        title: { en: 'Heat stress', ar: 'الإجهاد الحراري' },
        keyPoints: [{ en: 'Drink water every 15 minutes' }, { en: 'Rest in the shade' }],
        category: 'general',
        durationMinutes: 10,
      },
    });
    expect(added.status, JSON.stringify(added.body.error)).toBe(201);
    const retired = await t.admin.client.call<ToolboxTalkTopicDto>(
      'POST',
      `/toolbox-talk-settings/topics/${added.body.data.id}/retire`,
    );
    expect(retired.body.data.status).toBe('retired');
    expect((await topics(t)).map((x) => x.id)).not.toContain(added.body.data.id);
    const onRetired = await t.supervisor.client.call('POST', base(t), {
      body: { topicId: added.body.data.id, date: today(), startTime: '07:00' },
    });
    expect(onRetired.status).toBe(409);
    expect(onRetired.body.error?.code).toBe('TOOLBOX_TALK_TOPIC_INACTIVE');

    // The client role can't conduct; a date beyond seven days is refused.
    const clientRefused = await t.client.client.call('POST', base(t), {
      body: { freeTopic: { title: { en: 'Housekeeping' }, keyPoints: [{ en: 'Clear walkways' }] }, date: today(), startTime: '07:00' },
    });
    expect(clientRefused.status).toBe(403);
    const far = await t.supervisor.client.call('POST', base(t), {
      body: { freeTopic: { title: { en: 'Housekeeping' }, keyPoints: [{ en: 'Clear walkways' }] }, date: addIsoDays(today(), 9), startTime: '07:00' },
    });
    expect(far.status).toBe(422);
    expect(far.body.error?.code).toBe('TOOLBOX_TALK_DATE_OUT_OF_RANGE');

    const talk = await newTalk(t);
    expect(talk.reference).toBe(`${t.projectCode}-TBT-0001`);
    expect(talk.status).toBe('draft');
    expect(talk.topicPoints.length).toBeGreaterThan(0);
    expect(talk.access.editor).toBe(true);

    // Drafts are private to their conductor, creator and `.manage`.
    expect((await t.worker.client.call('GET', `${base(t)}/${talk.id}`)).status).toBe(404);
    expect((await t.pm.client.call('GET', `${base(t)}/${talk.id}`)).status).toBe(200);
    expect((await t.engineer.client.call('PATCH', `${base(t)}/${talk.id}`, { body: { version: talk.version, crewText: 'x' } })).status).toBe(404);

    const edited = await t.supervisor.client.call<ToolboxTalkDto>('PATCH', `${base(t)}/${talk.id}`, {
      body: { version: talk.version, crewText: 'Steel fixers, level 3', startTime: '06:45', shift: 'day' },
    });
    expect(edited.status, JSON.stringify(edited.body.error)).toBe(200);
    expect(edited.body.data.crewText).toBe('Steel fixers, level 3');
    const stale = await t.supervisor.client.call('PATCH', `${base(t)}/${talk.id}`, {
      body: { version: talk.version, crewText: 'Again' },
    });
    expect(stale.status).toBe(409);

    // Copy keeps topic and crew text, starts a new Draft with a new number.
    const copy = await t.supervisor.client.call<ToolboxTalkDto>('POST', base(t), {
      body: { copyFrom: talk.id, date: today(), startTime: '13:00' },
    });
    expect(copy.status, JSON.stringify(copy.body.error)).toBe(201);
    expect(copy.body.data.number).toBe(2);
    expect(copy.body.data.crewText).toBe('Steel fixers, level 3');
    expect(copy.body.data.topicTitle).toEqual(talk.topicTitle);
  });

  it('links approved risk assessments only', async () => {
    const t = await team();
    const types = await t.admin.client.call<HazardTypeListDto>('GET', '/risk-assessment-settings/hazard-types');
    const ra = `/projects/${t.projectId}/risk-assessments`;
    const draft = await t.engineer.client.call<RiskAssessmentDto>('POST', ra, {
      body: { kind: 'jsa', title: 'Rebar fixing at height', scope: 'Fixing rebar on the level 3 slab edge.' },
    });
    expect(draft.status, JSON.stringify(draft.body.error)).toBe(201);
    const talk = await newTalk(t);
    const notApproved = await t.supervisor.client.call('PUT', `${base(t)}/${talk.id}/risk-assessments`, {
      body: { revisionIds: [draft.body.data.id] },
    });
    expect(notApproved.status).toBe(422);
    const saved = await t.engineer.client.call<RiskAssessmentDto>('PUT', `${ra}/${draft.body.data.id}/worksheet`, {
      body: {
        version: draft.body.data.version,
        steps: [
          {
            id: uuid(),
            title: 'Fix rebar',
            hazards: [
              {
                id: uuid(),
                hazardTypeId: types.body.data.items[0]?.id,
                description: 'Fall from the slab edge',
                personsAtRisk: ['workers'],
                initial: { likelihood: 3, consequence: 4 },
                residual: { likelihood: 1, consequence: 3 },
                controls: [{ id: uuid(), level: 'engineering', description: 'Edge protection', status: 'existing' }],
              },
            ],
          },
        ],
      },
    });
    expect(saved.status, JSON.stringify(saved.body.error)).toBe(200);
    const sent = await t.engineer.client.call<RiskAssessmentDto>('POST', `${ra}/${draft.body.data.id}/transitions`, {
      body: { to: 'submit', version: saved.body.data.version },
    });
    const approved = await t.pm.client.call<RiskAssessmentDto>('POST', `${ra}/${draft.body.data.id}/transitions`, {
      body: { to: 'approve', version: sent.body.data.version, reviewDueOn: addIsoMonths(today(), 12) },
    });
    expect(approved.status, JSON.stringify(approved.body.error)).toBe(200);
    const options = await t.supervisor.client.call<{ revisionId: string }[]>(
      'GET',
      `/projects/${t.projectId}/toolbox-talk-risk-assessments`,
    );
    expect(options.body.data.map((o) => o.revisionId)).toContain(draft.body.data.id);
    const linked = await t.supervisor.client.call<ToolboxTalkDto>('PUT', `${base(t)}/${talk.id}/risk-assessments`, {
      body: { revisionIds: [draft.body.data.id] },
    });
    expect(linked.status, JSON.stringify(linked.body.error)).toBe(200);
    expect(linked.body.data.riskAssessments).toHaveLength(1);
  });
});

describe('US-087 – US-090 attendance, signatures and closing', () => {
  it('runs a talk from crew to completed with every signature method', async () => {
    const t = await team();
    const [ahmed, bilal, chandra] = await crew(t, ['Ahmed Ali', 'Bilal Saeed', 'Chandra Rao']);
    let talk = await newTalk(t);

    // Load the project crew: everyone Expected, no duplicates on a second load.
    let result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { loadCrew: {} },
    });
    expect(result.status, JSON.stringify(result.body.error)).toBe(200);
    expect(result.body.data.attendees.map((a) => a.attendance)).toEqual(['expected', 'expected', 'expected']);
    result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { loadCrew: {} },
    });
    expect(result.body.data.attendees).toHaveLength(3);
    const again = await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { workforceMemberId: ahmed?.id },
    });
    expect(again.status).toBe(409);

    // A person not assigned to the project carries a warning but can attend.
    const visitorWorker = await person(t, 'Dawood Khan');
    result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { workforceMemberId: visitorWorker.id },
    });
    expect(result.status, JSON.stringify(result.body.error)).toBe(200);
    const dawood = result.body.data.attendees.find((a) => a.workforceMemberId === visitorWorker.id);
    expect(dawood?.warnings).toContainEqual({ kind: 'not_assigned' });
    expect(dawood?.attendance).toBe('present');

    // A visitor and a user with an account.
    result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { visitor: { name: 'Inspector Omar', company: 'Client QA' } },
    });
    result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees`, {
      body: { userId: t.worker.id },
    });
    expect(result.status, JSON.stringify(result.body.error)).toBe(200);
    talk = result.body.data;

    // Bilal is absent; the rest of the Expected become Present.
    const bilalRow = talk.attendees.find((a) => a.workforceMemberId === bilal?.id);
    await t.supervisor.client.call('PATCH', `${base(t)}/${talk.id}/attendees/${bilalRow?.id}`, {
      body: { attendance: 'absent', note: 'On leave' },
    });
    result = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/attendees/mark`, {
      body: { markExpected: 'present' },
    });
    talk = result.body.data;
    expect(talk.present).toBe(5);
    expect(talk.absent).toBe(1);

    // Signatures need an In progress talk.
    const ahmedRow = talk.attendees.find((a) => a.workforceMemberId === ahmed?.id);
    const early = await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' });
    expect(early.status).toBe(409);

    // Completing needs signatures: the start sends the worker a confirmation request.
    talk = await step(t.supervisor, t, talk, { to: 'start' });
    expect(talk.status).toBe('in_progress');
    expect(
      await count(
        "select count(*) as n from notification where recipient_user_id = ? and type = 'toolbox_talk.confirmation_requested'",
        t.worker.id,
      ),
    ).toBe(1);
    const incomplete = await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/transitions`, {
      body: { to: 'complete', version: talk.version },
    });
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error?.code).toBe('TOOLBOX_TALK_INCOMPLETE');

    // Drawn: a blank or oversized image is refused; a real one is stored.
    const blank = await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' }, await signaturePng(300, 120, 0));
    expect(blank.status).toBe(422);
    const huge = await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' }, await signaturePng(900, 120, 0.2));
    expect(huge.status).toBe(422);
    const drawn = await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' });
    expect(drawn.status).toBe(200);
    const twice = await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' });
    expect(twice.status).toBe(409);
    talk = await latest(t.supervisor, t, talk.id);
    const signature = talk.attendees.find((a) => a.id === ahmedRow?.id)?.signature;
    expect(signature?.method).toBe('drawn');
    const image = await t.worker.client.raw('GET', `${base(t)}/${talk.id}/signatures/${signature?.id}/image`);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');

    // An absent person can't sign or be marked unable.
    const absentSign = await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/signatures/unable`, {
      body: { attendeeId: bilalRow?.id, reason: 'Hand injury, verbal confirmation' },
    });
    expect(absentSign.status).toBe(409);

    // Clear and recapture; a signed attendee can't be marked absent or removed.
    const signedAbsent = await t.supervisor.client.call('PATCH', `${base(t)}/${talk.id}/attendees/${ahmedRow?.id}`, {
      body: { attendance: 'absent' },
    });
    expect(signedAbsent.status).toBe(409);
    const cleared = await t.supervisor.client.call<ToolboxTalkDto>(
      'DELETE',
      `${base(t)}/${talk.id}/signatures/${signature?.id}`,
    );
    expect(cleared.status).toBe(200);
    expect((await sign(t.supervisor, t, talk, { attendeeId: ahmedRow?.id ?? '' })).status).toBe(200);

    // Unable to sign for Chandra and the visitor; Dawood signs.
    const chandraRow = talk.attendees.find((a) => a.workforceMemberId === chandra?.id);
    const visitorRow = talk.attendees.find((a) => a.kind === 'visitor');
    const dawoodRow = talk.attendees.find((a) => a.workforceMemberId === visitorWorker.id);
    for (const row of [chandraRow, visitorRow]) {
      const unable = await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/signatures/unable`, {
        body: { attendeeId: row?.id, reason: 'Gloves on, confirmed verbally' },
      });
      expect(unable.status, JSON.stringify(unable.body.error)).toBe(200);
    }
    expect((await sign(t.supervisor, t, talk, { attendeeId: dawoodRow?.id ?? '' })).status).toBe(200);

    // The worker confirms their own attendance and sees it under My toolbox talks.
    let mine = await t.worker.client.call<MyToolboxTalksPageDto>('GET', '/me/toolbox-talks?tab=to_confirm');
    expect(mine.body.data.items.map((x) => x.id)).toContain(talk.id);
    const notMine = await t.engineer.client.call('POST', `${base(t)}/${talk.id}/confirm`);
    expect(notMine.status).toBe(403);
    const confirmed = await t.worker.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/confirm`);
    expect(confirmed.status, JSON.stringify(confirmed.body.error)).toBe(200);
    mine = await t.worker.client.call<MyToolboxTalksPageDto>('GET', '/me/toolbox-talks?tab=to_confirm');
    expect(mine.body.data.items.map((x) => x.id)).not.toContain(talk.id);

    // Still missing: the conductor's signature. Only the conductor signs it.
    talk = await latest(t.supervisor, t, talk.id);
    expect(talk.readiness.map((i) => i.part)).toEqual(['conductor']);
    const notConductor = await sign(t.pm, t, talk, { role: 'conductor' });
    expect(notConductor.status).toBe(403);
    expect((await sign(t.supervisor, t, talk, { role: 'conductor' })).status).toBe(200);
    talk = await latest(t.supervisor, t, talk.id);
    expect(talk.readiness).toEqual([]);

    talk = await step(t.supervisor, t, talk, { to: 'complete' });
    expect(talk.status).toBe('completed');
    expect(talk.transitions).toEqual([]);

    // Completed is read-only, in the service and in the database.
    const locked = await t.supervisor.client.call('PATCH', `${base(t)}/${talk.id}`, {
      body: { version: talk.version, discussionNotes: 'Late note' },
    });
    expect(locked.status).toBe(409);
    expect(locked.body.error?.code).toBe('TOOLBOX_TALK_LOCKED');
    await expect(
      harness.env.DB.prepare("update toolbox_talk set crew_text = 'x' where id = ?").bind(talk.id).run(),
    ).rejects.toThrow(/read-only/);
    await expect(
      harness.env.DB.prepare('delete from toolbox_talk_attendee where talk_id = ?').bind(talk.id).run(),
    ).rejects.toThrow(/read-only/);

    // `.manage` adds an addendum; a supervisor can't.
    expect(
      (await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/addenda`, { body: { text: 'Bilal briefed on return.' } })).status,
    ).toBe(403);
    const addendum = await t.pm.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/addenda`, {
      body: { text: 'Bilal briefed separately on his return.' },
    });
    expect(addendum.status, JSON.stringify(addendum.body.error)).toBe(200);
    expect(addendum.body.data.addenda).toHaveLength(1);

    // Visible to every role; the worker sees it under Attended.
    expect((await t.client.client.call('GET', `${base(t)}/${talk.id}`)).status).toBe(200);
    mine = await t.worker.client.call<MyToolboxTalksPageDto>('GET', '/me/toolbox-talks?tab=attended');
    expect(mine.body.data.items.map((x) => x.id)).toContain(talk.id);

    // The register filters and the workforce profile query.
    const list = await t.engineer.client.call<ToolboxTalkPageDto>('GET', `${base(t)}?attendee=${ahmed?.id}`);
    expect(list.body.data.items.map((x) => x.id)).toEqual([talk.id]);
    const absentList = await t.engineer.client.call<ToolboxTalkPageDto>('GET', `${base(t)}?attendee=${bilal?.id}`);
    expect(absentList.body.data.items).toEqual([]);
    const history = await t.supervisor.client.call<TimelinePageDto>('GET', `${base(t)}/${talk.id}/history`);
    expect(history.body.data.items.map((i) => i.action)).toContain('toolbox_talk.completed');
  });

  it('accepts a paper register, cancels, raises actions and keeps signatures', async () => {
    const t = await team();
    await crew(t, ['Ahmed Ali']);
    let talk = await newTalk(t);
    await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/attendees`, { body: { loadCrew: {} } });
    await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/attendees/mark`, { body: { markExpected: 'present' } });
    talk = await latest(t.supervisor, t, talk.id);
    talk = await step(t.supervisor, t, talk, { to: 'start' });

    // A paper register replaces the attendee signatures; the conductor still confirms.
    const form = new FormData();
    form.append('file', new File([await signaturePng()], 'register.png', { type: 'image/png' }));
    form.append('kind', 'paper_register');
    const uploaded = await t.supervisor.client.raw('POST', `${base(t)}/${talk.id}/files`, { body: form });
    expect(uploaded.status).toBe(201);
    talk = await latest(t.supervisor, t, talk.id);
    expect(talk.paperRegister).toBe(true);
    expect(talk.readiness.map((i) => i.part)).toEqual(['conductor']);
    const conductor = await t.supervisor.client.call('POST', `${base(t)}/${talk.id}/signatures/conductor-confirm`);
    expect(conductor.status, JSON.stringify(conductor.body.error)).toBe(200);

    // An action from a question.
    talk = await latest(t.supervisor, t, talk.id);
    const noted = await t.supervisor.client.call<ToolboxTalkDto>('PATCH', `${base(t)}/${talk.id}`, {
      body: {
        version: talk.version,
        discussionNotes: 'Discussed the new scaffold tags.',
        questions: [{ key: 'q1', text: 'Who inspects the scaffold on Fridays?', state: 'follow_up' }],
      },
    });
    expect(noted.status, JSON.stringify(noted.body.error)).toBe(200);
    const action = await t.supervisor.client.call<ToolboxTalkDto>('POST', `${base(t)}/${talk.id}/actions`, {
      body: { title: 'Assign Friday scaffold inspector', ownerId: t.engineer.id, dueOn: addIsoDays(today(), 3), questionKey: 'q1' },
    });
    expect(action.status, JSON.stringify(action.body.error)).toBe(201);
    expect(action.body.data.actions).toHaveLength(1);
    expect(action.body.data.questions[0]?.action?.reference).toBe(action.body.data.actions[0]?.reference);
    talk = await step(t.supervisor, t, action.body.data, { to: 'complete' });
    expect(talk.status).toBe('completed');

    // Cancel: a draft only by its editor; a cancelled talk drops off the register.
    const other = await newTalk(t);
    const cancelled = await step(t.supervisor, t, other, { to: 'cancel', reason: 'Rain stopped work today.' });
    expect(cancelled.cancelled).toBe(true);
    const register = await t.pm.client.call<ToolboxTalkPageDto>('GET', base(t));
    expect(register.body.data.items.map((x) => x.id)).not.toContain(other.id);
    const all = await t.pm.client.call<ToolboxTalkPageDto>('GET', `${base(t)}?all=true`);
    expect(all.body.data.items.map((x) => x.id)).toContain(other.id);

    // Signatures are never deleted.
    await expect(
      harness.env.DB.prepare('delete from toolbox_talk_signature where talk_id = ?').bind(talk.id).run(),
    ).rejects.toThrow();
    await expect(harness.env.DB.prepare('delete from toolbox_talk where id = ?').bind(talk.id).run()).rejects.toThrow();
  });
});

describe('US-073 the day before a talk', () => {
  it('reminds the conductor once, and nobody about a cancelled talk', async () => {
    const t = await team();
    const talk = await newTalk(t, t.supervisor, { date: addIsoDays(today(), 3) });
    const gone = await newTalk(t, t.supervisor, { date: addIsoDays(today(), 3) });
    await harness.env.DB.prepare('UPDATE toolbox_talk SET cancelled_at = 1 WHERE id = ?').bind(gone.id).run();
    const at = (days: number) =>
      remindTalksTomorrow({
        db: createDatabase(harness.env.DB),
        env: harness.env,
        config: loadConfig(harness.env),
        logger: new Logger('error'),
        clock: () => Date.now() + days * 86_400_000,
        runId: 'test-run',
      });
    await at(1);
    expect(await count("SELECT count(*) AS n FROM notification WHERE type = 'toolbox_talk.tomorrow' AND entity_id = ?", talk.id)).toBe(0);
    await at(2);
    await at(2);
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE type = 'toolbox_talk.tomorrow' AND entity_id = ? AND recipient_user_id = ?",
        talk.id,
        t.supervisor.id,
      ),
    ).toBe(1);
    expect(await count("SELECT count(*) AS n FROM notification WHERE type = 'toolbox_talk.tomorrow' AND entity_id = ?", gone.id)).toBe(0);
  });
});
