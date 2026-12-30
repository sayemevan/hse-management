import type { WorkforceListDto, WorkforceMemberDto } from '@hse/shared';
import { addIsoDays, zonedIsoDate } from '@hse/shared';
import { expect } from 'vitest';

import { loadConfig } from '../../src/config/config';
import { Logger } from '../../src/core/logging/logger';
import { createDatabase } from '../../src/database/client';
import type { RoleCode } from '../../src/modules/identity';
import type { JobContext } from '../../src/platform/jobs';
import type { ApiResult, TestClient } from './http';
import { projectHelpers } from './projects';
import type { SeededCompany } from './seed';
import type { IntegrationEnv } from './test-env';

export interface Person {
  id: string;
  client: TestClient;
}

const ROLES = {
  pm: 'project_manager',
  officer: 'safety_officer',
  supervisor: 'supervisor',
  inspector: 'inspector',
  worker: 'worker',
  client: 'client',
} as const satisfies Record<string, RoleCode>;

export type Team = Record<'admin' | 'manager' | keyof typeof ROLES, Person> & {
  target: SeededCompany;
  projectId: string;
  projectCode: string;
};

export const today = () => zonedIsoDate(Date.now(), 'Asia/Riyadh');
export const day = (offset: number) => addIsoDays(today(), offset);

/** One company, one active project and a person in each role (Sprint 16 tests). */
export function teamHelpers(harness: () => IntegrationEnv) {
  const helpers = projectHelpers(harness);

  async function team(): Promise<Team> {
    const target = await helpers.company();
    const { account: ca, client: admin } = await helpers.signedIn(target, 'company_administrator');
    const { account: hm, client: manager } = await helpers.signedIn(target, 'hse_manager');
    const project = await helpers.createProject(admin);
    const people = {} as Record<keyof typeof ROLES, Person>;
    for (const [name, role] of Object.entries(ROLES) as [keyof typeof ROLES, RoleCode][]) {
      const { account, client } = await helpers.signedIn(target, role);
      await helpers.giveProjectRole(account.id, target, project.id, role);
      people[name] = { id: account.id, client };
    }
    return {
      target,
      projectId: project.id,
      projectCode: project.code,
      admin: { id: ca.id, client: admin },
      manager: { id: hm.id, client: manager },
      ...people,
    };
  }

  async function crew(t: Team, names: string[]): Promise<WorkforceMemberDto[]> {
    const positions = await t.admin.client.call<WorkforceListDto>(
      'GET',
      '/workforce/lists/job_position',
    );
    const jobPositionId = positions.body.data.items.find((i) => i.seedKey === 'welder')?.id;
    const people: WorkforceMemberDto[] = [];
    for (const fullName of names)
      people.push(
        must(
          await t.admin.client.call<WorkforceMemberDto>('POST', '/workforce', {
            body: {
              category: 'contractor',
              fullName,
              nationality: 'EG',
              employer: 'Al-Bina Co.',
              jobPositionId,
            },
          }),
          201,
        ),
      );
    must(
      await t.admin.client.call('POST', `/projects/${t.projectId}/workforce`, {
        body: { memberIds: people.map((p) => p.id), positionId: 'own', startDate: day(-20) },
      }),
      201,
    );
    return people;
  }

  function jobContext(clock: () => number = Date.now): JobContext {
    return {
      db: createDatabase(harness().env.DB),
      env: harness().env,
      config: loadConfig(harness().env),
      logger: new Logger('error'),
      clock,
      runId: 'test-run',
    };
  }

  async function sql(statement: string, ...values: unknown[]): Promise<void> {
    await harness()
      .env.DB.prepare(statement)
      .bind(...values)
      .run();
  }

  return { ...helpers, team, crew, jobContext, sql };
}

/** The data of a call that has to succeed. */
export function must<T>(result: ApiResult<T>, status = 200): T {
  expect(result.status, JSON.stringify(result.body.error)).toBe(status);
  return result.body.data;
}
export function refused(result: ApiResult, status: number, code?: string): void {
  expect(result.status, JSON.stringify(result.body.data)).toBe(status);
  if (code) expect(result.body.error.code).toBe(code);
}
