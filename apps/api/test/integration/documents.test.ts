import {
  type DeletedDocumentPageDto,
  type DocumentCategoryDto,
  type DocumentDownloadDto,
  type DocumentDto,
  type DocumentFolderDto,
  type DocumentOptionsDto,
  type DocumentPageDto,
  generateId,
  type NotificationOpenDto,
  type NotificationPageDto,
  type RestoredDocumentDto,
  type TimelinePageDto,
} from '@hse/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '../../src/database/client';
import { documentAccess, documentReach, visibleCondition } from '../../src/modules/document';
import { document } from '../../src/modules/document/document.schema';
import { documentExpiryJob } from '../../src/modules/document/expiry.job';
import { documentPurgeJob } from '../../src/modules/document/purge.job';
import { accessOverview, PermissionResolver, type RoleCode } from '../../src/modules/identity';
import { DOCM, DOCX, PDF, PNG, XLSX, zip } from '../support/files';
import type { ApiResult, TestBody } from '../support/http';
import { day, must, type Person, refused, type Team, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const helpers = teamHelpers(() => harness);
const { team, makeReadOnly, createProject, giveProjectRole, sql, jobContext, company, signedIn } =
  helpers;

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const DAY_MS = 86_400_000;
const inProject = (t: Team, rest = '') => `/projects/${t.projectId}/documents${rest}`;

async function send(
  who: Person,
  path: string,
  data: Record<string, unknown>,
  bytes: Uint8Array = PDF(),
  name = 'Method statement.pdf',
): Promise<ApiResult<DocumentDto>> {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  form.append('data', JSON.stringify(data));
  const response = await who.client.raw('POST', path, { body: form });
  return {
    status: response.status,
    body: await response.json<TestBody<DocumentDto>>(),
    headers: response.headers,
    setCookie: null,
  };
}

async function categoryId(who: Person, base: string): Promise<string> {
  const options = must(await who.client.call<DocumentOptionsDto>('GET', `${base}/options`));
  const [first] = options.categories;
  if (!first) throw new Error('no category');
  return first.id;
}

async function add(
  who: Person,
  base: string,
  extra: Record<string, unknown> = {},
  bytes?: Uint8Array,
  name?: string,
): Promise<DocumentDto> {
  return must(
    await send(
      who,
      base,
      { title: 'Method statement', categoryId: await categoryId(who, base), ...extra },
      bytes,
      name,
    ),
    201,
  );
}
const get = (who: Person, path: string) => who.client.call<DocumentDto>('GET', path);
const list = async (who: Person, path: string) =>
  must(await who.client.call<DocumentPageDto>('GET', path));

describe('US-075 upload documents', () => {
  it('stores a file with its facts and shows it in the list', async () => {
    const t = await team();
    const created = await add(t.officer, inProject(t), {
      title: 'Method statement — tower crane',
      ownNumber: 'MS-014',
      description: 'Erection on tower 2',
      tags: ['Crane', 'crane', 'lifting'],
    });
    expect(created).toMatchObject({
      reference: `${t.projectCode}-DOC-0001`,
      ownNumber: 'MS-014',
      tags: ['Crane', 'lifting'],
      versionNumber: 1,
      fileType: 'pdf',
      access: 'open',
      following: false,
      can: { update: true, manage: true },
    });
    const page = await list(t.worker, inProject(t));
    expect(page.items.map((d) => d.id)).toEqual([created.id]);
    expect(page.access).toEqual({ upload: false, manage: false, restore: false });
  });

  it('accepts Word, Excel and images, and refuses macros and unknown packages', async () => {
    const t = await team();
    const data = { title: 'A file', categoryId: await categoryId(t.officer, inProject(t)) };
    const type = async (bytes: Uint8Array, name: string) =>
      (await send(t.officer, inProject(t), data, bytes, name)).body.data.fileType;
    expect(await type(DOCX(), 'a.docx')).toBe('word');
    expect(await type(XLSX(), 'a.xlsx')).toBe('excel');
    expect(await type(PNG, 'a.png')).toBe('image');
    for (const bytes of [DOCM(), zip(['a.txt']), new TextEncoder().encode('hello')])
      refused(await send(t.officer, inProject(t), data, bytes, 'a.docx'), 415);
    refused(await send(t.officer, inProject(t), data, new Uint8Array(), 'a.pdf'), 400);
  });

  it('keeps own numbers unique in one library, ignoring case, not across libraries', async () => {
    const t = await team();
    const first = await add(t.officer, inProject(t), { ownNumber: 'MS-1' });
    refused(
      await send(t.officer, inProject(t), {
        title: 'Another',
        categoryId: first.category.id,
        ownNumber: 'ms-1',
      }),
      409,
      'DOCUMENT_NUMBER_TAKEN',
    );
    const own = await add(t.manager, '/documents', { ownNumber: 'MS-1' });
    expect(own.reference).toBe('DOC-0001');
  });

  it('finds the same file by checksum for the duplicate warning', async () => {
    const t = await team();
    const created = await add(t.officer, inProject(t));
    const digest = await crypto.subtle.digest('SHA-256', PDF());
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const same = await list(t.officer, inProject(t, `?checksum=${hex}`));
    expect(same.items.map((d) => d.id)).toEqual([created.id]);
  });

  it('asks for the upload permission, an accepting company and a visible library', async () => {
    const t = await team();
    const data = { title: 'A file', categoryId: await categoryId(t.officer, inProject(t)) };
    refused(await send(t.worker, inProject(t), data), 403);
    refused(await send(t.officer, '/documents', data), 403);
    const other = await team();
    refused(await send(other.officer, inProject(t), data), 404);
    await makeReadOnly(t.target);
    refused(await send(t.officer, inProject(t), data), 403);
  });
});

describe('US-076 folders and categories', () => {
  it('nests folders three deep, refuses loops and only deletes empty ones', async () => {
    const t = await team();
    const path = inProject(t, '/folders');
    const folder = async (name: string, parentId: string | null = null) =>
      t.officer.client.call<DocumentFolderDto>('POST', path, { body: { name, parentId } });
    const a = must(await folder('Method statements'), 201);
    const b = must(await folder('Lifting', a.id), 201);
    const c = must(await folder('Tower cranes', b.id), 201);
    refused(await folder('Too deep', c.id), 422);
    refused(await folder('lifting', a.id), 409);
    expect((await folder('Lifting')).status).toBe(201);
    refused(
      await t.officer.client.call('PATCH', `${path}/${a.id}`, { body: { parentId: c.id } }),
      422,
    );
    const doc = await add(t.officer, inProject(t), { folderId: c.id });
    expect(doc.folder?.name).toBe('Tower cranes');
    refused(await t.officer.client.call('DELETE', `${path}/${c.id}`), 409);
    const inside = await list(t.worker, inProject(t, `?folder=${b.id}`));
    expect(inside.folders.map((f) => [f.name, f.documents])).toEqual([['Tower cranes', 1]]);
    expect(inside.path.map((f) => f.name)).toEqual(['Method statements', 'Lifting']);
    must(
      await t.officer.client.call('POST', inProject(t, '/move'), {
        body: { documentIds: [doc.id], folderId: null },
      }),
      204,
    );
    expect((await t.officer.client.call('DELETE', `${path}/${c.id}`)).status).toBe(204);
    refused(await t.worker.client.call('POST', path, { body: { name: 'x' } }), 403);
  });

  it('retires a category: old documents keep it, new ones can’t use it', async () => {
    const t = await team();
    const made = must(
      await t.manager.client.call<DocumentCategoryDto>('POST', '/document-settings/categories', {
        body: { nameEn: 'Lift plans', nameAr: 'خطط الرفع' },
      }),
      201,
    );
    const doc = await add(t.officer, inProject(t), { categoryId: made.id });
    must(
      await t.manager.client.call('POST', `/document-settings/categories/${made.id}/retire`),
    );
    refused(
      await send(t.officer, inProject(t), { title: 'Another', categoryId: made.id }),
      409,
    );
    expect(must(await get(t.worker, inProject(t, `/${doc.id}`))).category.nameEn).toBe(
      'Lift plans',
    );
    refused(
      await t.manager.client.call('POST', '/document-settings/categories', {
        body: { nameEn: 'LIFT PLANS' },
      }),
      409,
    );
    refused(await t.officer.client.call('GET', '/document-settings/categories'), 403);
  });
});

describe('US-077, US-078 preview and download', () => {
  it('opens a version inline, and logs only downloads', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t), { title: 'خطة الرفع / Crane' });
    const path = inProject(t, `/${doc.id}/versions/${doc.versionId}/content`);
    const inline = await t.worker.client.raw('GET', path);
    expect(inline.status).toBe(200);
    expect(inline.headers.get('content-disposition')).toMatch(/^inline; /);
    expect(inline.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await inline.arrayBuffer())).toEqual(PDF());
    const saved = await t.worker.client.raw('GET', `${path}?download=true`);
    await saved.arrayBuffer();
    const name = decodeURIComponent(
      /filename\*=UTF-8''(.+)$/.exec(saved.headers.get('content-disposition') ?? '')?.[1] ?? '',
    );
    expect(name).toBe(`${t.projectCode}-DOC-0001 خطة الرفع Crane v1.pdf`);
    const log = must(
      await t.officer.client.call<{ downloads: DocumentDownloadDto[] }>(
        'GET',
        inProject(t, `/${doc.id}/downloads`),
      ),
    );
    expect(log.downloads.map((d) => [d.person?.id, d.versionNumber])).toEqual([[t.worker.id, 1]]);
    refused(await t.worker.client.call('GET', inProject(t, `/${doc.id}/downloads`)), 403);
  });
});

describe('US-111 versions', () => {
  it('adds a version, tells followers once and can use an old one again', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t));
    const base = inProject(t, `/${doc.id}`);
    expect((await t.worker.client.call('PUT', `${base}/follow`)).status).toBe(204);
    const v2 = must(
      await send(
        t.manager,
        `${base}/versions`,
        { version: doc.version, note: 'Updated radius' },
        PDF('v2'),
        'Crane r2.pdf',
      ),
      201,
    );
    expect(v2).toMatchObject({ versionNumber: 2, versionBy: { id: t.manager.id } });
    refused(
      await send(t.manager, `${base}/versions`, { version: doc.version, note: 'Late' }, PDF('v3')),
      409,
    );
    const notices = must(
      await t.worker.client.call<NotificationPageDto>('GET', '/notifications'),
    ).items.filter((n) => n.type === 'document.version_added');
    expect(notices).toHaveLength(1);
    const open = must(
      await t.worker.client.call<NotificationOpenDto>('GET', `/notifications/${notices[0]?.id ?? ''}/open`),
    );
    expect(open).toEqual({
      route: `/projects/${t.projectId}/documents/${doc.id}`,
      access: true,
    });

    const v1 = v2.versions.find((v) => v.number === 1);
    const v3 = must(
      await t.officer.client.call<DocumentDto>('POST', `${base}/versions`, {
        body: { version: v2.version, reuse: v1?.id },
      }),
      201,
    );
    expect(v3.versions.map((v) => [v.number, v.reusedFrom])).toEqual([
      [3, 1],
      [2, null],
      [1, null],
    ]);
    // Replaced versions stay for the people who may change the document… and for readers.
    const old = await t.worker.client.raw('GET', `${base}/versions/${v1?.id ?? ''}/content`);
    expect(old.status).toBe(200);
    await old.arrayBuffer();
  });

  it('never changes a stored version, whoever writes', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t));
    for (const statement of [
      `UPDATE document_version SET checksum = 'x' WHERE document_id = '${doc.id}'`,
      `UPDATE document_version SET file_id = 'x' WHERE document_id = '${doc.id}'`,
      `DELETE FROM document_version WHERE document_id = '${doc.id}'`,
      `DELETE FROM document WHERE id = '${doc.id}'`,
    ])
      await expect(sql(statement)).rejects.toThrow();
  });

  it('counts a file used by two versions once', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t));
    const versions = inProject(t, `/${doc.id}/versions`);
    refused(
      await t.officer.client.call('POST', versions, {
        body: { version: doc.version, reuse: doc.versionId },
      }),
      409,
      'DOCUMENT_SAME_FILE',
    );
    const v2 = must(
      await send(t.officer, versions, { version: doc.version, note: 'Second' }, PDF('v2')),
      201,
    );
    must(
      await t.officer.client.call('POST', versions, {
        body: { version: v2.version, reuse: doc.versionId },
      }),
      201,
    );
    const row = await harness.env.DB.prepare(
      `SELECT count(*) n FROM file WHERE company_id = ? AND category = 'document_file'`,
    )
      .bind(t.target.id)
      .first<{ n: number }>();
    expect(row?.n).toBe(2);
  });
});

describe('US-112 restriction', () => {
  it('hides a restricted document from everyone who isn’t named, everywhere', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t), { title: 'Disciplinary letter' });
    const path = inProject(t, `/${doc.id}`);
    must(await t.worker.client.call('PUT', `${path}/follow`), 204);
    refused(
      await t.officer.client.call('PUT', `${path}/access`, {
        body: { version: doc.version, access: 'restricted' },
      }),
      422,
    );
    const limited = must(
      await t.officer.client.call<DocumentDto>('PUT', `${path}/access`, {
        body: {
          version: doc.version,
          access: 'restricted',
          roles: ['supervisor'],
          userIds: [t.client.id],
        },
      }),
    );
    expect(limited.restriction?.people.map((p) => p.id)).toEqual([t.client.id]);
    for (const who of [t.supervisor, t.client, t.officer, t.manager, t.pm])
      expect((await get(who, path)).status).toBe(200);
    for (const who of [t.worker, t.inspector]) {
      refused(await get(who, path), 404);
      expect((await list(who, inProject(t))).items).toEqual([]);
      const content = await who.client.raw('GET', `${path}/versions/${doc.versionId}/content`);
      expect(content.status).toBe(404);
      await content.arrayBuffer();
    }
    // Not on the timeline, entries from before included.
    const timeline = must(
      await t.officer.client.call<TimelinePageDto>('GET', `/projects/${t.projectId}/timeline`),
    );
    expect(timeline.items.filter((entry) => entry.group === 'documents')).toEqual([]);
    // A follower who lost access gets nothing.
    must(
      await send(t.officer, `${path}/versions`, { version: limited.version, note: 'New' }, PDF('2')),
      201,
    );
    const notices = must(
      await t.worker.client.call<NotificationPageDto>('GET', '/notifications'),
    ).items.filter((n) => n.type === 'document.version_added');
    expect(notices).toEqual([]);
  });

  it('gives the same answer in code and in SQL for every role', async () => {
    const target = await company();
    const { account: adminAccount, client } = await signedIn(target, 'company_administrator');
    const admin = { id: adminAccount.id, client };
    const [one, two] = [await createProject(client), await createProject(client)];
    const wide: RoleCode[] = [
      'company_administrator',
      'hse_director',
      'hse_manager',
    ];
    const local: RoleCode[] = [
      'project_manager',
      'safety_officer',
      'site_engineer',
      'supervisor',
      'foreman',
      'inspector',
      'worker',
      'client',
      'consultant',
      'auditor',
    ];
    const people: { id: string; role: RoleCode }[] = [{ id: admin.id, role: 'company_administrator' }];
    for (const role of wide.slice(1))
      people.push({ id: (await signedIn(target, role)).account.id, role });
    for (const role of local) {
      const { account } = await signedIn(target, role);
      await giveProjectRole(account.id, target, one.id, role);
      people.push({ id: account.id, role });
    }
    const named = people.find((p) => p.role === 'worker');
    const documents: DocumentDto[] = [];
    for (const base of ['/documents', `/projects/${one.id}/documents`, `/projects/${two.id}/documents`])
      for (const rule of [
        { access: 'open' },
        { access: 'restricted', managersOnly: true },
        { access: 'restricted', roles: [base === '/documents' ? 'hse_director' : 'supervisor'] },
        {
          access: 'restricted',
          userIds: base.includes(one.id) ? [named?.id] : [],
          managersOnly: true,
        },
      ])
        documents.push(await add(admin, base, rule));
    const [gone] = documents;
    must(
      await client.call('DELETE', `/documents/${gone?.id ?? ''}`, {
        body: { version: gone?.version, reason: 'A mistake' },
      }),
      204,
    );
    const db = createDatabase(harness.env.DB);
    let compared = 0;
    for (const person of people) {
      const resolver = new PermissionResolver(db, Date.now);
      const reach = documentReach(await accessOverview(resolver, person.id, target.id));
      const rows = await db
        .select({ id: document.id })
        .from(document)
        .where(and(eq(document.companyId, target.id), visibleCondition(reach)))
        .all();
      const visible = new Set(rows.map((row) => row.id));
      for (const doc of documents) {
        const scopes = reach.scopes.filter(
          (s) => s.projectId === (doc.projectId ?? '') || (s.projectId === '*' && doc.projectId),
        );
        const facts = {
          access: doc.access,
          createdBy: admin.id,
          deletedAt: doc.id === gone?.id ? new Date() : null,
          roles: doc.restriction?.roles ?? [],
          userIds: doc.restriction?.people.map((p) => p.id) ?? [],
        };
        const expected = scopes.some(
          (scope) =>
            documentAccess(
              {
                userId: person.id,
                view: true,
                upload: false,
                manage: scope.manage,
                restore: false,
                roles: scope.roles,
              },
              facts,
            ).view,
        );
        expect(visible.has(doc.id), `${person.role} ${doc.reference} ${doc.access}`).toBe(expected);
        compared += 1;
      }
    }
    expect(compared).toBe(13 * 12);
  });
});

describe('US-112 delete and recover', () => {
  it('hides, lists and restores with what changed in between', async () => {
    const t = await team();
    const folder = must(
      await t.officer.client.call<DocumentFolderDto>('POST', inProject(t, '/folders'), {
        body: { name: 'Old' },
      }),
      201,
    );
    const doc = await add(t.officer, inProject(t), { ownNumber: 'P-1', folderId: folder.id });
    const path = inProject(t, `/${doc.id}`);
    refused(
      await t.officer.client.call('DELETE', path, { body: { version: doc.version, reason: '' } }),
      422,
    );
    must(
      await t.officer.client.call('DELETE', path, {
        body: { version: doc.version, reason: 'Wrong project' },
      }),
      204,
    );
    refused(await get(t.officer, path), 404);
    refused(
      await t.officer.client.call('PATCH', path, { body: { version: 2, title: 'Changed' } }),
      409,
      'DOCUMENT_LOCKED',
    );
    refused(
      await t.worker.client.call('PATCH', path, { body: { version: 2, title: 'Changed' } }),
      404,
    );
    must(await t.officer.client.call('DELETE', inProject(t, `/folders/${folder.id}`)), 204);
    await add(t.officer, inProject(t), { title: 'New one', ownNumber: 'P-1' });
    refused(await t.officer.client.call('GET', '/documents/deleted'), 403);
    const bin = must(await t.admin.client.call<DeletedDocumentPageDto>('GET', '/documents/deleted'));
    expect(bin.items).toMatchObject([
      { id: doc.id, reason: 'Wrong project', daysLeft: 90, canRestore: true, filesRemoved: false },
    ]);
    const back = must(
      await t.admin.client.call<RestoredDocumentDto>('POST', `/documents/${doc.id}/restore`),
    );
    expect(back).toMatchObject({ droppedOwnNumber: 'P-1', movedToTop: true });
    expect(must(await get(t.worker, path)).ownNumber).toBeNull();
  });

  it('hands files to the purge after 90 days, keeps the record and refuses a restore', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t));
    must(
      await t.officer.client.call('DELETE', inProject(t, `/${doc.id}`), {
        body: { version: doc.version, reason: 'Not needed' },
      }),
      204,
    );
    const early = await documentPurgeJob.run(jobContext(() => Date.now() + 89 * DAY_MS));
    expect(early.changed).toBe(0);
    const late = await documentPurgeJob.run(jobContext(() => Date.now() + 91 * DAY_MS));
    expect(late.changed).toBeGreaterThan(0);
    expect((await documentPurgeJob.run(jobContext(() => Date.now() + 92 * DAY_MS))).changed).toBe(0);
    const row = await harness.env.DB.prepare(
      `SELECT d.files_removed_at removed, v.checksum, f.deleted_at gone FROM document d
       JOIN document_version v ON v.document_id = d.id JOIN file f ON f.id = v.file_id
       WHERE d.id = ?`,
    )
      .bind(doc.id)
      .first<{ removed: number; checksum: string; gone: number }>();
    expect(row?.removed).toBeGreaterThan(0);
    expect(row?.gone).toBeGreaterThan(0);
    expect(row?.checksum).toHaveLength(64);
    expect((await t.admin.client.call('POST', `/documents/${doc.id}/restore`)).status).not.toBe(200);
  });

  it('keeps an archived project readable and locked', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t));
    await sql(`UPDATE project SET status = 'archived', archived_at = 1 WHERE id = ?`, t.projectId);
    const seen = must(await get(t.officer, inProject(t, `/${doc.id}`)));
    expect(seen.locked).toBe(true);
    expect(
      (
        await t.officer.client.call('PATCH', inProject(t, `/${doc.id}`), {
          body: { version: doc.version, title: 'Changed' },
        })
      ).status,
    ).toBe(409);
    refused(await get(t.officer, `/documents/${generateId()}`), 404);
  });
});

describe('US-074 expiry', () => {
  const told = async (who: Person, type: string) =>
    must(await who.client.call<NotificationPageDto>('GET', '/notifications?limit=50')).items.filter(
      (item) => item.type === type,
    );
  const at = async (days: number) => {
    const result = await documentExpiryJob.run(jobContext(() => Date.now() + days * DAY_MS));
    expect(result.failed).toBe(0);
  };

  it('keeps a date, shows its state, filters by it and records changes', async () => {
    const t = await team();
    const soon = await add(t.officer, inProject(t), { title: 'Crane licence', expiresOn: day(20) });
    expect(soon).toMatchObject({ expiresOn: day(20), expiryState: 'expiring' });
    const past = await add(t.officer, inProject(t), { title: 'Old permit', expiresOn: day(-1) }, PNG, 'a.png');
    expect(past.expiryState).toBe('expired');
    const last = await add(t.officer, inProject(t), { title: 'Last day', expiresOn: day(0) }, DOCX(), 'a.docx');
    expect(last.expiryState).toBe('expiring');
    await add(t.officer, inProject(t), { title: 'No date' }, XLSX(), 'a.xlsx');
    const titles = async (expiry: string) =>
      (await list(t.worker, inProject(t, `?expiry=${expiry}`))).items.map((d) => d.title).sort();
    expect(await titles('expiring')).toEqual(['Crane licence', 'Last day']);
    expect(await titles('expired')).toEqual(['Old permit']);
    for (const expiresOn of ['1999-12-31', '2126-01-01', '2027-02-30'])
      refused(
        await t.officer.client.call('PATCH', inProject(t, `/${soon.id}`), {
          body: { version: soon.version, expiresOn },
        }),
        422,
      );

    const cleared = must(
      await t.officer.client.call<DocumentDto>('PATCH', inProject(t, `/${soon.id}`), {
        body: { version: soon.version, expiresOn: null },
      }),
    );
    expect(cleared).toMatchObject({ expiresOn: null, expiryState: 'none' });
  });

  it('a new version sets, keeps or removes the date; an older app keeps it', async () => {
    const t = await team();
    let doc = await add(t.officer, inProject(t), { expiresOn: day(20) });
    const next = async (n: number, expiry?: Record<string, unknown>) => {
      const bytes = new Uint8Array([...PDF(), n]);
      doc = must(
        await send(t.officer, inProject(t, `/${doc.id}/versions`), {
          version: doc.version,
          note: 'Renewed',
          ...(expiry ? { expiry } : {}),
        }, bytes),
        201,
      );
      return doc.expiresOn;
    };
    expect(await next(1)).toBe(day(20));
    expect(await next(2, { mode: 'keep' })).toBe(day(20));
    expect(await next(3, { mode: 'set', on: day(400) })).toBe(day(400));
    expect(await next(4, { mode: 'none' })).toBeNull();
    refused(
      await send(t.officer, inProject(t, `/${doc.id}/versions`), {
        version: doc.version, note: 'Renewed', expiry: { mode: 'set' },
      }, new Uint8Array([...PDF(), 9])),
      422,
    );
  });

  it('reminds the uploader, followers and managers at 30 and 7 days and on the day, once', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t), { title: 'Crane licence', expiresOn: day(30) });
    must(await t.worker.client.call('PUT', inProject(t, `/${doc.id}/follow`)), 204);
    await at(0);
    await at(0);
    await at(3);
    expect(await told(t.officer, 'document.expiring')).toMatchObject([
      { params: { documentTitle: 'Crane licence', expiresOn: day(30), daysLeft: 30, count: 1 } },
    ]);
    expect(await told(t.worker, 'document.expiring')).toHaveLength(1);
    expect(await told(t.client, 'document.expiring')).toEqual([]);
    await at(23);
    await at(30);
    expect(await told(t.officer, 'document.expiring')).toHaveLength(3);
    await at(31);
    expect(await told(t.officer, 'document.expiring')).toHaveLength(3);
    // A new date starts again.
    await sql('UPDATE document SET expires_on = ? WHERE id = ?', day(60), doc.id);
    await at(30);
    expect(await told(t.officer, 'document.expiring')).toHaveLength(4);
  });

  it('one notification for several, which opens the filtered library', async () => {
    const t = await team();
    await add(t.officer, inProject(t), { title: 'One', expiresOn: day(5) });
    await add(t.officer, inProject(t), { title: 'Two', expiresOn: day(6) }, PNG, 'b.png');
    await at(0);
    const [item, ...rest] = await told(t.officer, 'document.expiring');
    expect(rest).toEqual([]);
    expect(item?.params.count).toBe(2);
    expect(
      must(
        await t.officer.client.call<NotificationOpenDto>('GET', `/notifications/${item?.id ?? ''}/open`),
      ),
    ).toEqual({ route: `/projects/${t.projectId}/documents?expiry=expiring`, access: true });
  });

  it('says nothing of a restricted document to a follower without access, nor of deleted ones or archived projects', async () => {
    const t = await team();
    const doc = await add(t.officer, inProject(t), {
      title: 'Secret', expiresOn: day(7), access: 'restricted', managersOnly: true,
    });
    await sql('INSERT INTO document_follower (document_id, user_id, created_at) VALUES (?, ?, 0)', doc.id, t.worker.id);
    await at(0);
    expect(await told(t.officer, 'document.expiring')).toHaveLength(1);
    expect(await told(t.worker, 'document.expiring')).toEqual([]);

    const gone = await team();
    const deleted = await add(gone.officer, inProject(gone), { expiresOn: day(7) });
    await sql('UPDATE document SET deleted_at = 1 WHERE id = ?', deleted.id);
    const archived = await team();
    await add(archived.officer, inProject(archived), { expiresOn: day(7) });
    await sql(`UPDATE project SET status = 'archived', archived_at = 1 WHERE id = ?`, archived.projectId);
    await at(0);
    expect(await told(gone.officer, 'document.expiring')).toEqual([]);
    expect(await told(archived.officer, 'document.expiring')).toEqual([]);
  });
});
