import { addIsoDays, type NotificationPageDto } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { remindEndDatesPassed } from '../../src/modules/project';
import { endDateReminder } from '../../src/modules/project/due.job';
import { day, must, type Person, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, jobContext, sql } = teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const told = async (who: Person) =>
  must(await who.client.call<NotificationPageDto>('GET', '/notifications')).items.filter(
    (item) => item.type === 'project.end_date_passed',
  );
const at = (days: number) =>
  remindEndDatesPassed(jobContext(() => Date.now() + days * 86_400_000));

describe('US-073 a project after its expected completion date', () => {
  it('is due after one day and after thirty, a week late at most', () => {
    expect([0, 1, 7, 8, 29, 30, 36, 37].map(endDateReminder)).toEqual([
      null, 1, 1, null, null, 30, 30, null,
    ]);
  });

  it('reminds the people who may edit it, not everybody', async () => {
    const t = await team();
    await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', day(0), t.projectId);
    await at(0);
    expect(await told(t.pm)).toEqual([]);
    await at(1);
    await at(1);
    expect(await told(t.pm)).toMatchObject([{ params: { dueOn: day(0) } }]);
    expect(await told(t.worker)).toEqual([]);
    expect(await told(t.admin)).toEqual([]);
    await at(30);
    expect(await told(t.pm)).toHaveLength(2);
  });

  it('a changed date stops the second one; without a manager the company hears it', async () => {
    const t = await team();
    await sql('DELETE FROM user_role WHERE project_id = ? AND user_id = ?', t.projectId, t.pm.id);
    await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', day(-1), t.projectId);
    await at(0);
    expect(await told(t.admin)).toHaveLength(1);
    await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', addIsoDays(day(0), 90), t.projectId);
    await at(29);
    expect(await told(t.admin)).toHaveLength(1);
  });

  it("counts days in the company's time zone", async () => {
    // 03:00 UTC on the 5th is still the 4th in New York, and already the 5th in Riyadh.
    const now = Date.UTC(2027, 0, 5, 3, 0);
    for (const [zone, expected] of [
      ['America/New_York', 0],
      ['Asia/Riyadh', 1],
    ] as const) {
      const t = await team();
      await sql('UPDATE company SET time_zone = ? WHERE id = ?', zone, t.target.id);
      await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', '2027-01-04', t.projectId);
      await remindEndDatesPassed(jobContext(() => now));
      expect(await told(t.pm)).toHaveLength(expected);
    }
  });

  it('is quiet for completed projects and suspended companies', async () => {
    const t = await team();
    await sql(`UPDATE project SET expected_end_date = ?, status = 'completed' WHERE id = ?`, day(-1), t.projectId);
    await at(0);
    expect(await told(t.pm)).toEqual([]);
    const s = await team();
    await sql('UPDATE project SET expected_end_date = ? WHERE id = ?', day(-1), s.projectId);
    await sql(`UPDATE company SET status = 'suspended' WHERE id = ?`, s.target.id);
    await at(0);
    await sql(`UPDATE company SET status = 'active' WHERE id = ?`, s.target.id);
    expect(await told(s.pm)).toEqual([]);
  });
});
