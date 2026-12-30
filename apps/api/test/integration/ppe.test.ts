import {
  addIsoDays,
  type MyPpeDto,
  type PpeCategoryDto,
  type PpeIssueDto,
  type PpeIssuePageDto,
  type PpeIssueResultDto,
  type PpeItemDto,
  type PpeMovementDto,
  type PpeStockDto,
  type PpeWorkerPageDto,
  type PpeWorkerRowDto,
  type WorkforceListDto,
  type WorkforceMemberDto,
  zonedIsoDate,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config/config';
import { Logger } from '../../src/core/logging/logger';
import { createDatabase } from '../../src/database/client';
import { ppeExpiryJob } from '../../src/modules/ppe';
import type { JobContext } from '../../src/platform/jobs';
import type { TestClient } from '../support/http';
import { signatureForm } from '../support/png';
import { projectHelpers } from '../support/projects';
import type { SeededCompany } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { company, signedIn, createProject, giveProjectRole } = projectHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const DAY = 86_400_000;
const today = () => zonedIsoDate(Date.now(), 'Asia/Riyadh');

interface Person {
  id: string;
  client: TestClient;
}

interface Team {
  target: SeededCompany;
  projectId: string;
  admin: Person;
  officer: Person;
  supervisor: Person;
  engineer: Person;
}

async function team(): Promise<Team> {
  const target = await company();
  const { account: ca, client: admin } = await signedIn(target, 'company_administrator');
  const project = await createProject(admin);
  const member = async (role: 'safety_officer' | 'supervisor' | 'site_engineer') => {
    const { account, client } = await signedIn(target, role);
    await giveProjectRole(account.id, target, project.id, role);
    return { id: account.id, client };
  };
  return {
    target,
    projectId: project.id,
    admin: { id: ca.id, client: admin },
    officer: await member('safety_officer'),
    supervisor: await member('supervisor'),
    engineer: await member('site_engineer'),
  };
}

const base = (t: Team) => `/projects/${t.projectId}/ppe`;

async function worker(t: Team, fullName: string, assign = true): Promise<WorkforceMemberDto> {
  const positions = await t.admin.client.call<WorkforceListDto>('GET', '/workforce/lists/job_position');
  const welder = positions.body.data.items.find((i) => i.seedKey === 'welder');
  const result = await t.admin.client.call<WorkforceMemberDto>('POST', '/workforce', {
    body: { category: 'contractor', fullName, nationality: 'EG', employer: 'Al-Bina Co.', jobPositionId: welder?.id },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  if (assign) {
    const assigned = await t.admin.client.call('POST', `/projects/${t.projectId}/workforce`, {
      body: { memberIds: [result.body.data.id], positionId: 'own', startDate: addIsoDays(today(), -20) },
    });
    expect(assigned.status, JSON.stringify(assigned.body.error)).toBe(201);
  }
  return result.body.data;
}

async function item(t: Team, nameEn: string): Promise<PpeItemDto> {
  const catalogue = await t.officer.client.call<{ items: PpeItemDto[] }>('GET', `${base(t)}/catalogue`);
  expect(catalogue.status, JSON.stringify(catalogue.body.error)).toBe(200);
  const found = catalogue.body.data.items.find((i) => i.nameEn === nameEn);
  if (!found) throw new Error(`no ${nameEn}`);
  return found;
}

async function receive(t: Team, itemId: string, quantity: number, size?: string): Promise<PpeStockDto> {
  const result = await t.officer.client.call<PpeStockDto>('POST', `${base(t)}/stock/receipts`, {
    body: { itemId, size, quantity, receivedOn: today(), reference: 'DN-55821' },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

async function stockOf(t: Team, itemId: string, size = ''): Promise<PpeStockDto | undefined> {
  const list = await t.engineer.client.call<PpeStockDto[]>('GET', `${base(t)}/stock`);
  return list.body.data.find((s) => s.itemId === itemId && s.size === size);
}

async function count(sql: string, ...values: unknown[]): Promise<number> {
  const row = await harness.env.DB.prepare(sql)
    .bind(...values)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

function jobContext(clock: () => number = Date.now): JobContext {
  return {
    db: createDatabase(harness.env.DB),
    env: harness.env,
    config: loadConfig(harness.env),
    logger: new Logger('error'),
    clock,
    runId: 'test-run',
  };
}

describe('US-091 catalogue and project store', () => {
  it('seeds the catalogue, manages it and keeps a ledger that never goes below zero', async () => {
    const t = await team();
    const categories = await t.admin.client.call<PpeCategoryDto[]>('GET', '/ppe-settings/categories');
    expect(categories.status).toBe(200);
    expect(categories.body.data).toHaveLength(9);
    const items = await t.admin.client.call<PpeItemDto[]>('GET', '/ppe-settings/items');
    expect(items.body.data).toHaveLength(20);
    expect((await t.supervisor.client.call('GET', '/ppe-settings/items')).status).toBe(403);

    const head = categories.body.data[0];
    const added = await t.admin.client.call<PpeItemDto>('POST', '/ppe-settings/items', {
      body: { categoryId: head?.id, nameEn: 'Chin strap', nameAr: 'حزام الذقن', sizes: ['S', 'L'] },
    });
    expect(added.status, JSON.stringify(added.body.error)).toBe(201);
    const duplicate = await t.admin.client.call('POST', '/ppe-settings/items', {
      body: { categoryId: head?.id, nameEn: 'chin strap', nameAr: 'آخر' },
    });
    expect(duplicate.status).toBe(409);

    // Sized items need a size; the supervisor can't receive stock.
    const noSize = await t.officer.client.call('POST', `${base(t)}/stock/receipts`, {
      body: { itemId: added.body.data.id, quantity: 5, receivedOn: today() },
    });
    expect(noSize.status).toBe(422);
    expect(noSize.body.error?.code).toBe('PPE_SIZE_REQUIRED');
    expect(
      (await t.supervisor.client.call('POST', `${base(t)}/stock/receipts`, { body: { itemId: added.body.data.id, size: 'S', quantity: 5, receivedOn: today() } })).status,
    ).toBe(403);
    const stock = await receive(t, added.body.data.id, 5, 'S');
    expect(stock.onHand).toBe(5);

    // A size in stock can't be removed; one can be added.
    const removeSize = await t.admin.client.call('PATCH', `/ppe-settings/items/${added.body.data.id}`, {
      body: { sizes: ['L'] },
    });
    expect(removeSize.status).toBe(409);
    expect(removeSize.body.error?.code).toBe('PPE_IN_USE');
    const addSize = await t.admin.client.call<PpeItemDto>('PATCH', `/ppe-settings/items/${added.body.data.id}`, {
      body: { sizes: ['S', 'L', 'XL'] },
    });
    expect(addSize.body.data.sizes).toEqual(['S', 'L', 'XL']);

    // Adjust and write off; never below zero.
    const below = await t.officer.client.call('POST', `${base(t)}/stock/write-offs`, {
      body: { stockId: stock.id, quantity: 6, reason: 'damaged' },
    });
    expect(below.status).toBe(409);
    expect(below.body.error).toMatchObject({ code: 'PPE_OUT_OF_STOCK', params: { onHand: 5 } });
    const adjusted = await t.officer.client.call<PpeStockDto>('POST', `${base(t)}/stock/adjustments`, {
      body: { stockId: stock.id, quantity: -2, reason: 'Counted 3 on the shelf' },
    });
    expect(adjusted.body.data.onHand).toBe(3);
    const movements = await t.engineer.client.call<PpeMovementDto[]>('GET', `${base(t)}/stock/${stock.id}/movements`);
    expect(movements.body.data.map((m) => m.kind)).toEqual(['adjusted', 'received']);
    // T-123: on-hand can always be rebuilt from the ledger.
    const ledger = await harness.env.DB.prepare('select sum(quantity) as total from ppe_stock_movement where stock_id = ?')
      .bind(stock.id)
      .first<{ total: number }>();
    expect(ledger?.total).toBe(3);
    await expect(
      harness.env.DB.prepare('delete from ppe_stock_movement where stock_id = ?').bind(stock.id).run(),
    ).rejects.toThrow(/never deleted/);
    await expect(
      harness.env.DB.prepare('update ppe_stock set on_hand = -1 where id = ?').bind(stock.id).run(),
    ).rejects.toThrow(/CHECK/);

    // Retired items can't be received.
    await t.admin.client.call('POST', `/ppe-settings/items/${added.body.data.id}/retire`);
    const retired = await t.officer.client.call('POST', `${base(t)}/stock/receipts`, {
      body: { itemId: added.body.data.id, size: 'S', quantity: 1, receivedOn: today() },
    });
    expect(retired.status).toBe(409);
  });
});

describe('US-092 – US-094 issue, return, replace and void', () => {
  it('issues to active assigned workers and keeps the history', async () => {
    const t = await team();
    const ahmed = await worker(t, 'Ahmed Ali');
    const away = await worker(t, 'Bilal Saeed', false);
    const helmet = await item(t, 'Safety helmet');
    const boots = await item(t, 'Safety boots (pair)');
    await receive(t, helmet.id, 2);
    await receive(t, boots.id, 3, '42');
    const threshold = await stockOf(t, helmet.id);
    await t.officer.client.call('PATCH', `${base(t)}/stock/${threshold?.id}`, { body: { threshold: 1 } });

    // Not assigned, out of stock, back-dated too far.
    const notHere = await t.supervisor.client.call('POST', `${base(t)}/issues`, {
      body: { workforceMemberId: away.id, issuedOn: today(), items: [{ itemId: helmet.id, quantity: 1 }] },
    });
    expect(notHere.status).toBe(409);
    expect(notHere.body.error?.code).toBe('PPE_WORKER_NOT_ON_PROJECT');
    const tooMany = await t.supervisor.client.call('POST', `${base(t)}/issues`, {
      body: { workforceMemberId: ahmed.id, issuedOn: today(), items: [{ itemId: helmet.id, quantity: 3 }] },
    });
    expect(tooMany.body.error).toMatchObject({ code: 'PPE_OUT_OF_STOCK', params: { onHand: 2 } });
    const old = await t.supervisor.client.call('POST', `${base(t)}/issues`, {
      body: { workforceMemberId: ahmed.id, issuedOn: addIsoDays(today(), -31), items: [{ itemId: helmet.id, quantity: 1 }] },
    });
    expect(old.body.error?.code).toBe('PPE_DATE_OUT_OF_RANGE');

    // A sheet of two items, all or nothing, with a verbal receipt.
    const sheet = await t.supervisor.client.call<PpeIssueResultDto>('POST', `${base(t)}/issues`, {
      body: {
        workforceMemberId: ahmed.id,
        issuedOn: today(),
        receipt: 'verbal',
        items: [
          { itemId: helmet.id, quantity: 1, serial: 'HLM-001' },
          { itemId: boots.id, size: '42', quantity: 2 },
        ],
      },
    });
    expect(sheet.status, JSON.stringify(sheet.body.error)).toBe(201);
    const [hat, shoes] = sheet.body.data.issues;
    expect(hat?.expiresOn).toBe(addIsoDays(today(), 1095));
    expect(hat?.state).toBe('in_use');
    expect(hat?.receiptMethod).toBe('verbal');
    expect((await stockOf(t, helmet.id))?.onHand).toBe(1);
    expect((await stockOf(t, boots.id, '42'))?.onHand).toBe(1);

    // On hand reached the threshold: one low-stock notice to stock holders.
    expect(
      await count("select count(*) as n from notification where type = 'ppe.low_stock' and recipient_user_id = ?", t.officer.id),
    ).toBe(1);

    // A drawn receipt signature.
    const receipt = await t.supervisor.client.raw('POST', `${base(t)}/issues/${shoes?.id}/receipt`, {
      body: await signatureForm({}),
    });
    expect(receipt.status).toBe(200);

    // Identity never changes; history is never deleted.
    await expect(
      harness.env.DB.prepare("update ppe_issue set size = '43' where id = ?").bind(shoes?.id).run(),
    ).rejects.toThrow(/identity/);
    await expect(harness.env.DB.prepare('delete from ppe_issue where id = ?').bind(shoes?.id).run()).rejects.toThrow();

    // Partial return of the boots: one pair back... boots aren't reusable.
    const notReusable = await t.supervisor.client.call('POST', `${base(t)}/issues/${shoes?.id}/return`, {
      body: { version: 2, condition: 'reusable', returnedOn: today(), quantity: 1 },
    });
    expect(notReusable.status).toBe(409);
    expect(notReusable.body.error?.code).toBe('PPE_NOT_REUSABLE');
    const page = await t.engineer.client.call<PpeWorkerPageDto>('GET', `${base(t)}/workers/${ahmed.id}`);
    const shoesNow = page.body.data.chains.find((c) => c.current.id === shoes?.id)?.current;
    const split = await t.supervisor.client.call<PpeIssueDto>('POST', `${base(t)}/issues/${shoes?.id}/return`, {
      body: { version: shoesNow?.version, condition: 'damaged', returnedOn: today(), quantity: 1, note: 'Sole split' },
    });
    expect(split.status, JSON.stringify(split.body.error)).toBe(200);
    expect(split.body.data).toMatchObject({ status: 'returned', quantity: 1, splitFromId: shoes?.id });
    const rest = await t.engineer.client.call<PpeIssuePageDto>('GET', `${base(t)}/issues?worker=${ahmed.id}&status=issued`);
    expect(rest.body.data.items.find((i) => i.id === shoes?.id)?.quantity).toBe(1);

    // Replace the helmet (damaged): the old one is Replaced, the new one Issued, one chain.
    const replaced = await t.supervisor.client.call<PpeIssueResultDto>('POST', `${base(t)}/issues/${hat?.id}/replace`, {
      body: { version: hat?.version, reason: 'damaged' },
    });
    expect(replaced.status, JSON.stringify(replaced.body.error)).toBe(201);
    const [oldHat, newHat] = replaced.body.data.issues;
    expect(oldHat?.status).toBe('replaced');
    expect(newHat?.replacesId).toBe(hat?.id);
    expect((await stockOf(t, helmet.id))?.onHand).toBe(0);
    const again = await t.supervisor.client.call('POST', `${base(t)}/issues/${hat?.id}/replace`, {
      body: { version: hat?.version, reason: 'damaged' },
    });
    expect(again.status).toBe(409);
    await expect(
      harness.env.DB.prepare("update ppe_issue set note = 'x' where id = ?").bind(hat?.id).run(),
    ).rejects.toThrow(/read-only/);
    const chain = await t.engineer.client.call<PpeWorkerPageDto>('GET', `${base(t)}/workers/${ahmed.id}`);
    const helmetChain = chain.body.data.chains.find((c) => c.current.id === newHat?.id);
    expect(helmetChain?.history.map((h) => h.id)).toEqual([hat?.id]);
    expect(helmetChain?.recentReplacements).toBe(1);

    // Void (store keepers only) puts the stock back.
    expect(
      (await t.supervisor.client.call('POST', `${base(t)}/issues/${newHat?.id}/void`, { body: { version: newHat?.version, reason: 'Wrong worker picked' } })).status,
    ).toBe(403);
    const voided = await t.officer.client.call<PpeIssueDto>('POST', `${base(t)}/issues/${newHat?.id}/void`, {
      body: { version: newHat?.version, reason: 'Wrong worker picked' },
    });
    expect(voided.body.data.status).toBe('voided');
    expect((await stockOf(t, helmet.id))?.onHand).toBe(1);

    // By worker and the register counts.
    const workers = await t.engineer.client.call<PpeWorkerRowDto[]>('GET', `${base(t)}/workers`);
    expect(workers.body.data.find((w) => w.workforceMemberId === ahmed.id)?.current).toBe(1);
    const register = await t.engineer.client.call<PpeIssuePageDto>('GET', `${base(t)}/issues`);
    expect(register.body.data.counts.inUse).toBe(1);
    expect(register.body.data.total).toBe(4);
  });

  it('bulk issues all or nothing, shows My PPE and reminds expiry once', async () => {
    const t = await team();
    const [a, b] = [await worker(t, 'Ahmed Ali'), await worker(t, 'Chandra Rao')];
    const suspended = await worker(t, 'Mohammed Saleh');
    await t.admin.client.call('POST', `/workforce/${suspended.id}/status`, { body: { status: 'suspended', since: today() } });
    const vest = await item(t, 'Hi-vis vest');
    await receive(t, vest.id, 5, 'L');

    const refused = await t.supervisor.client.call('POST', `${base(t)}/issues`, {
      body: { bulk: { itemId: vest.id, size: 'L', issuedOn: today(), workforceMemberIds: [a.id, b.id, suspended.id] } },
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'PPE_WORKER_NOT_ACTIVE', details: [{ path: suspended.id }] });
    expect((await stockOf(t, vest.id, 'L'))?.onHand).toBe(5);
    const bulk = await t.supervisor.client.call<PpeIssueResultDto>('POST', `${base(t)}/issues`, {
      body: {
        bulk: { itemId: vest.id, size: 'L', issuedOn: today(), expiresOn: addIsoDays(today(), 5), workforceMemberIds: [a.id, b.id] },
      },
    });
    expect(bulk.status, JSON.stringify(bulk.body.error)).toBe(201);
    expect(bulk.body.data.issues.map((i) => i.state)).toEqual(['expiring', 'expiring']);

    // A user linked to Ahmed sees their own PPE.
    const { account, client } = await signedIn(t.target, 'worker');
    const link = await t.admin.client.call('PUT', `/workforce/${a.id}/user-link`, { body: { userId: account.id } });
    expect(link.status, JSON.stringify(link.body.error)).toBe(200);
    const mine = await client.call<MyPpeDto>('GET', '/me/ppe');
    expect(mine.body.data.linked).toBe(true);
    expect(mine.body.data.items.map((i) => i.itemNameEn)).toEqual(['Hi-vis vest']);

    // The job: one digest per project for issuers, one for the worker; not sent twice.
    const first = await ppeExpiryJob.run(jobContext());
    expect(first.changed).toBe(2);
    expect(
      await count("select count(*) as n from notification where type = 'ppe.expiring' and recipient_user_id = ?", t.supervisor.id),
    ).toBe(1);
    expect(
      await count("select count(*) as n from notification where type = 'ppe.expiring' and recipient_user_id = ?", account.id),
    ).toBe(1);
    const second = await ppeExpiryJob.run(jobContext());
    expect(second.changed).toBe(0);
    const later = await ppeExpiryJob.run(jobContext(() => Date.now() + 6 * DAY));
    expect(later.changed).toBe(2);
    expect(
      await count("select count(*) as n from notification where type = 'ppe.expired' and recipient_user_id = ?", t.supervisor.id),
    ).toBe(1);
  });
});
