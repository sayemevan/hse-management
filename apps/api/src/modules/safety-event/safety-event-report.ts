import {
  localized,
  RECORD_REPORT_PERMISSIONS,
  RECORD_REPORTS,
  REPORT_LIMITS,
  type ReportBlock,
  type ReportDetail,
  type ReportDocument,
  reportLabel,
  safetyEventHasReport,
  safetyEventReference,
} from '@hse/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { NotFoundError } from '../../core/errors/app-error';
import { file } from '../../platform/file-storage';
import {
  PhotoLimit,
  type RecordReport,
  REPORT_META,
  type ReportContext,
  ReportRecordDraftError,
  reportWords,
} from '../../platform/reporting';
import { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { SafetyEventContext } from './safety-event-context';
import {
  safetyEvent,
  safetyEventFile,
  safetyEventPerson,
  safetyEventWitness,
  safetyListItem,
} from './safety-event.schema';
import { type Loaded, SafetyEventService, spillDetailsOf } from './safety-event.service';

async function open(context: ReportContext, id: string) {
  const { db, bucket, clock, company, userId } = context;
  const row = await db
    .select({ projectId: safetyEvent.projectId })
    .from(safetyEvent)
    .where(and(eq(safetyEvent.id, id), eq(safetyEvent.companyId, company.id)))
    .get();
  const project = row && (await new ProjectDirectory(db).get(company.id, row.projectId));
  if (!project) throw new NotFoundError();
  const service = new SafetyEventService(
    new SafetyEventContext({
      db,
      bucket,
      clock,
      meta: REPORT_META,
      resolver: new PermissionResolver(db, clock),
    }),
  );
  const loaded = await service.load(company, project, { userId, sessionId: '' }, id);
  if (!safetyEventHasReport(loaded.row)) throw new ReportRecordDraftError();
  return { loaded, project, service };
}

/**
 * O-339: whether the event has people, witnesses or sensitive files. This file reads nothing else
 * of them: not a name, not a text, not a number.
 */
async function hasPeople(context: ReportContext, id: string): Promise<boolean> {
  const found = await context.db.get<{ found: number }>(sql`select
    exists (select 1 from ${safetyEventPerson} where ${eq(safetyEventPerson.eventId, id)})
    or exists (select 1 from ${safetyEventWitness} where ${eq(safetyEventWitness.eventId, id)})
    or exists (select 1 from ${safetyEventFile}
      where ${and(eq(safetyEventFile.eventId, id), eq(safetyEventFile.sensitive, true))})
    as "found"`);
  return found.found === 1;
}

async function photoIds(context: ReportContext, id: string): Promise<string[]> {
  const rows = await context.db
    .select({ fileId: safetyEventFile.fileId, type: file.contentType })
    .from(safetyEventFile)
    .innerJoin(file, eq(file.id, safetyEventFile.fileId))
    .where(
      and(
        eq(safetyEventFile.eventId, id),
        eq(safetyEventFile.sensitive, false),
        isNull(safetyEventFile.witnessId),
        isNull(safetyEventFile.removedAt),
      ),
    )
    .orderBy(asc(safetyEventFile.capturedAt), asc(safetyEventFile.id))
    .all();
  return rows.filter((row) => row.type.startsWith('image/')).map((row) => row.fileId);
}

/** Names of categories and cause categories, in the reader's language. */
async function listNames(
  context: ReportContext,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await context.db
    .select({ id: safetyListItem.id, en: safetyListItem.nameEn, ar: safetyListItem.nameAr })
    .from(safetyListItem)
    .where(inArray(safetyListItem.id, [...new Set(ids)]))
    .all();
  return new Map(rows.map((row) => [row.id, localized(row, context.language)]));
}

function spillBlocks(loaded: Loaded, context: ReportContext): ReportBlock[] {
  const spill = loaded.row.environmentKind === 'spill' ? spillDetailsOf(loaded.spill) : null;
  if (!spill) return [];
  const { language } = context;
  const { say, detail } = reportWords(context);
  const amount = (value: number | null) =>
    value === null ? null : `${String(value)} ${reportLabel('spillUnit', spill.unit ?? '', language)}`;
  return [
    { kind: 'heading', text: say('spill') },
    {
      kind: 'details',
      items: [
        ...detail(
          'substance',
          [reportLabel('spillSubstance', spill.substance, language), spill.productName]
            .filter(Boolean)
            .join(': '),
        ),
        ...detail('quantity', amount(spill.quantity) ?? say('notKnown')),
        ...detail(
          'reached',
          spill.reached
            .map((place) => reportLabel('spillPlace', place, language))
            .join(say('listSeparator')),
        ),
        ...detail('contained', reportLabel('spillContained', spill.contained, language)),
        ...detail('cleanUp', spill.cleanUp),
        ...detail('recovered', amount(spill.recovered)),
      ],
    },
  ];
}

async function investigationBlocks(
  { loaded, project, service }: Awaited<ReturnType<typeof open>>,
  context: ReportContext,
): Promise<ReportBlock[]> {
  const { language } = context;
  const { say, detail, list } = reportWords(context);
  const { row, investigation } = loaded;
  const causes = investigation ? await service.causeRows(row.id) : [];
  const recommendations = await service.recommendationDtos(
    row.companyId,
    project.code,
    await service.recommendationRows(row.id),
  );
  const names = await listNames(
    context,
    causes.flatMap((cause) => (cause.categoryId ? [cause.categoryId] : [])),
  );
  const story = detail('sequence', investigation?.sequenceOfEvents);
  return [
    ...(story.length > 0
      ? ([
          { kind: 'heading', text: say('investigation') },
          { kind: 'details', items: story },
        ] satisfies ReportBlock[])
      : []),
    {
      kind: 'table',
      title: say('causes'),
      columns: [
        { key: 'kind', label: say('kind'), type: 'status', weight: 2 },
        { key: 'category', label: say('category'), type: 'text', weight: 2 },
        { key: 'cause', label: say('cause'), type: 'text', weight: 4 },
        { key: 'whys', label: say('whys'), type: 'text', weight: 4 },
      ],
      rows: causes.map((cause) => [
        reportLabel('causeKind', cause.kind, language),
        cause.categoryId ? (names.get(cause.categoryId) ?? null) : null,
        cause.description,
        cause.whys.map((why, index) => `${String(index + 1)}. ${why}`).join('\n') || null,
      ]),
      empty: say('noCauses'),
    },
    {
      kind: 'table',
      title: say('recommendations'),
      columns: [
        { key: 'seq', label: say('number'), type: 'number', weight: 1 },
        { key: 'recommendation', label: say('recommendation'), type: 'text', weight: 4 },
        { key: 'kind', label: say('kind'), type: 'status', weight: 2 },
        { key: 'status', label: say('status'), type: 'text', weight: 3 },
        { key: 'actions', label: say('actions'), type: 'text', weight: 4 },
      ],
      rows: recommendations.map((item) => [
        item.seq,
        item.description,
        reportLabel('recommendationKind', item.kind, language),
        [reportLabel('recommendationStatus', item.status, language), item.noActionReason]
          .filter(Boolean)
          .join(': '),
        item.actions
          .map((action) =>
            list([
              action.reference,
              action.voided ? say('voided') : reportLabel('actionStatus', action.status, language),
              ...(action.ownerName ? [action.ownerName] : []),
            ]),
          )
          .join('\n') || null,
      ]),
      empty: say('noRecommendations'),
    },
    ...(investigation?.lessonsLearned
      ? ([
          { kind: 'heading', text: say('lessons') },
          { kind: 'text', text: investigation.lessonsLearned },
        ] satisfies ReportBlock[])
      : []),
  ];
}

async function build(context: ReportContext, id: string): Promise<ReportDocument> {
  const { language } = context;
  const { say, detail, list, byAt } = reportWords(context);
  const opened = await open(context, id);
  const { loaded, project, service } = opened;
  const { row, type } = loaded;
  const [summary] = await service.summaries(context.company, [row], new Map([[project.id, project]]));
  if (!summary) throw new NotFoundError();
  const categoryIds = await service.categoryIds(row.id);
  const categories = await listNames(context, categoryIds);
  const closer = row.closedBy ? (await service.people([row.closedBy])).get(row.closedBy) : undefined;
  const risk: ReportDetail[] =
    row.riskScore !== null && row.riskBand !== null
      ? detail(
          'risk',
          say('riskValue', {
            band: row.riskBandLabel ? localized(row.riskBandLabel, language) : row.riskBand,
            score: row.riskScore,
          }),
        )
      : [];
  const photos = new PhotoLimit(REPORT_LIMITS.photosPerEvent).block([
    { caption: summary.reference ?? row.title, fileIds: await photoIds(context, row.id) },
  ]);
  return {
    title: say('safetyEvent'),
    reference: summary.reference,
    status: row.voidedAt ? say('voided') : reportLabel('eventStatus', row.status, language),
    everyPage: row.voidedAt ? [say('voided')] : [],
    projects: [{ code: project.code, name: project.name }],
    period: null,
    filters: null,
    blocks: [
      {
        kind: 'details',
        items: [
          ...detail('title', row.title),
          ...detail('eventType', localized({ en: type.nameEn, ar: type.nameAr }, language)),
          ...detail('family', reportLabel('eventFamily', row.family, language)),
          ...detail('occurred', row.occurredAt.getTime(), 'datetime'),
          ...detail('place', summary.placeName),
          ...detail(
            'severity',
            reportLabel('severity', row.severity ?? row.reportedSeverity, language),
          ),
          ...risk,
          ...detail(
            'categories',
            list(categoryIds.flatMap((c) => categories.get(c) ?? [])),
          ),
          ...detail('description', row.description),
          ...detail('immediateAction', row.immediateAction),
          ...detail('potentialOutcome', row.potentialOutcome),
          ...detail('damage', row.damageDetails),
          ...detail('environment', row.environmentDetails),
        ],
      },
      ...((await hasPeople(context, row.id))
        ? ([{ kind: 'text', tone: 'note', text: say('peopleLeftOut') }] satisfies ReportBlock[])
        : []),
      ...spillBlocks(loaded, context),
      ...(photos.length > 0
        ? [{ kind: 'heading', text: say('photos') } satisfies ReportBlock, ...photos]
        : []),
      ...(await investigationBlocks(opened, context)),
      ...(row.closedAt
        ? ([
            { kind: 'heading', text: say('closure') },
            {
              kind: 'details',
              items: [
                ...detail('closedBy', byAt(closer?.name, row.closedAt.getTime())),
                ...detail('closureSummary', row.closureSummary),
              ],
            },
          ] satisfies ReportBlock[])
        : []),
    ],
  };
}

/** US-068: the PDF of one safety event, never with people or medical details (O-339). */
export const safetyEventRecordReport: RecordReport = {
  key: RECORD_REPORTS.safety_event,
  scope: 'record',
  formats: ['pdf'],
  permission: RECORD_REPORT_PERMISSIONS['safety_events.record'],
  async locate(context, id) {
    const { loaded, project } = await open(context, id);
    return {
      projectId: project.id,
      reference: safetyEventReference(project.code, loaded.row.number) ?? '',
    };
  },
  build,
  async history(context, id) {
    const { loaded, project, service } = await open(context, id);
    return [
      service.ctx.activity.entry({
        action: 'safety_event.pdf_made',
        companyId: context.company.id,
        // The event's own History only, not the project timeline.
        projectId: null,
        entityType: 'safety_event',
        entityId: id,
        actorUserId: context.userId,
        snapshot: {
          projectCode: project.code,
          eventReference: safetyEventReference(project.code, loaded.row.number),
        },
      }),
    ];
  },
};
