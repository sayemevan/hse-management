import {
  type InspectionDto,
  inspectionHasReport,
  localized,
  RECORD_REPORT_PERMISSIONS,
  RECORD_REPORTS,
  REPORT_LIMITS,
  type ReportBlock,
  type ReportDocument,
  reportLabel,
  type ReportValue,
} from '@hse/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';

import { NotFoundError } from '../../core/errors/app-error';
import {
  PhotoLimit,
  type RecordReport,
  REPORT_META,
  type ReportContext,
  ReportRecordDraftError,
  reportWords,
} from '../../platform/reporting';
import { file } from '../../platform/file-storage';
import { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { InspectionContext } from './inspection-context';
import { inspection, inspectionFile } from './inspection.schema';
import { InspectionService } from './inspection.service';

async function open(context: ReportContext, id: string) {
  const { db, bucket, clock, company, userId } = context;
  const row = await db
    .select({ projectId: inspection.projectId })
    .from(inspection)
    .where(and(eq(inspection.id, id), eq(inspection.companyId, company.id)))
    .get();
  const project = row && (await new ProjectDirectory(db).get(company.id, row.projectId));
  if (!project) throw new NotFoundError();
  const service = new InspectionService(
    new InspectionContext({
      db,
      bucket,
      clock,
      meta: REPORT_META,
      resolver: new PermissionResolver(db, clock),
    }),
  );
  // The same door as the page: someone who can't open the inspection gets 404.
  const dto = await service.detail(company, project, { userId, sessionId: '' }, id);
  if (!inspectionHasReport(dto)) throw new ReportRecordDraftError();
  return { dto, project, service };
}

/** Photos by item, oldest first. The page's own file ids are links, not files. */
async function photosOf(context: ReportContext, id: string): Promise<Map<string | null, string[]>> {
  const rows = await context.db
    .select({ itemKey: inspectionFile.itemKey, fileId: inspectionFile.fileId, type: file.contentType })
    .from(inspectionFile)
    .innerJoin(file, eq(file.id, inspectionFile.fileId))
    .where(and(eq(inspectionFile.inspectionId, id), isNull(inspectionFile.removedAt)))
    .orderBy(asc(inspectionFile.capturedAt), asc(inspectionFile.id))
    .all();
  const photos = new Map<string | null, string[]>();
  for (const row of rows)
    if (row.type.startsWith('image/'))
      photos.set(row.itemKey, [...(photos.get(row.itemKey) ?? []), row.fileId]);
  return photos;
}

function headerBlock(dto: InspectionDto, context: ReportContext): ReportBlock {
  const { language } = context;
  const { say, detail } = reportWords(context);
  const name = localized({ en: dto.templateNameEn, ar: dto.templateNameAr }, language);
  return {
    kind: 'details',
    items: [
      ...detail('templateVersion', say('versionValue', { name, version: dto.versionNo })),
      ...detail('subject', dto.subject?.label),
      ...detail(
        'verdict',
        dto.subject?.verdict && reportLabel('verdict', dto.subject.verdict, language),
      ),
      ...detail('place', dto.placeName),
      ...detail('inspector', dto.inspector.name),
      ...detail('planner', dto.planner?.name),
      ...detail('plannedOn', dto.plannedOn, 'date'),
      ...detail('inspectedOn', dto.inspectedOn, 'date'),
      ...detail('weather', dto.weather && reportLabel('weather', dto.weather, language)),
      ...detail('submittedAt', dto.submittedAt, 'datetime'),
      ...detail('followUpOf', dto.followUpOf?.reference, 'reference'),
      ...detail('cancelReason', dto.cancelReason),
      ...detail('note', dto.notes),
    ],
  };
}

function findingRows(dto: InspectionDto, context: ReportContext): ReportValue[][] {
  const { language } = context;
  const { say, list } = reportWords(context);
  return dto.findings.map((finding) => [
    finding.seq,
    finding.description,
    reportLabel('severity', finding.severity, language),
    finding.responsible?.name ?? null,
    finding.dueOn,
    [reportLabel('findingStatus', finding.status, language), finding.noActionReason]
      .filter(Boolean)
      .join(': '),
    finding.actions
      .map((action) =>
        list([
          action.reference,
          action.voided ? say('voided') : reportLabel('actionStatus', action.status, language),
          ...(action.ownerName ? [action.ownerName] : []),
        ]),
      )
      .join('\n') || null,
  ]);
}

function approvalBlock(dto: InspectionDto, context: ReportContext): ReportBlock {
  const { say, detail } = reportWords(context);
  if (dto.approvedAt === null) return { kind: 'text', text: say('notApproved') };
  if (dto.approvedOnSubmit) return { kind: 'text', text: say('approvedOnSubmit') };
  return {
    kind: 'details',
    items: [
      ...detail('approvedBy', dto.approvedBy?.name),
      ...detail('approvedAt', dto.approvedAt, 'datetime'),
      ...detail('closedAt', dto.closedAt, 'datetime'),
    ],
  };
}

async function build(context: ReportContext, id: string): Promise<ReportDocument> {
  const { language } = context;
  const { say } = reportWords(context);
  const { dto, project } = await open(context, id);
  const photos = await photosOf(context, id);
  const limit = new PhotoLimit(REPORT_LIMITS.photosPerItem);
  const items = new Map(dto.items.map((item) => [item.itemKey, item]));
  const blocks: ReportBlock[] = [headerBlock(dto, context)];
  if (dto.scorePercent !== null)
    blocks.push({
      kind: 'figures',
      items: [
        { label: say('score'), type: 'percent', value: dto.scorePercent },
        ...(dto.scoreOutcome
          ? [
              {
                label: say('result'),
                type: 'status' as const,
                value: say(dto.scoreOutcome === 'pass' ? 'scorePass' : 'scoreFail'),
              },
            ]
          : []),
        { label: say('findings'), type: 'number', value: dto.findings.length },
      ],
    });
  for (const section of dto.content.sections) {
    blocks.push(
      {
        kind: 'table',
        title: localized(section.title, language),
        columns: [
          { key: 'item', label: say('item'), type: 'text', weight: 5 },
          { key: 'result', label: say('result'), type: 'status', weight: 2 },
          { key: 'comment', label: say('comment'), type: 'text', weight: 4 },
        ],
        rows: section.items.map((item) => {
          const answer = items.get(item.key);
          return [
            localized(item.question, language),
            answer?.result
              ? reportLabel('inspectionResult', answer.result, language)
              : say('notAnswered'),
            answer?.comment ?? null,
          ];
        }),
        empty: say('noItems'),
      },
      ...limit.block(
        section.items.map((item) => ({
          caption: localized(item.question, language),
          fileIds: photos.get(item.key) ?? [],
        })),
      ),
    );
  }
  const general = limit.block([{ caption: say('inspection'), fileIds: photos.get(null) ?? [] }]);
  if (general.length > 0) blocks.push({ kind: 'heading', text: say('photos') }, ...general);
  blocks.push(
    {
      kind: 'table',
      title: say('findings'),
      columns: [
        { key: 'seq', label: say('number'), type: 'number', weight: 1 },
        { key: 'finding', label: say('finding'), type: 'text', weight: 4 },
        { key: 'severity', label: say('severity'), type: 'status', weight: 1.6 },
        { key: 'responsible', label: say('responsible'), type: 'text', weight: 2.2 },
        { key: 'due', label: say('due'), type: 'date', weight: 1.8 },
        { key: 'status', label: say('status'), type: 'status', weight: 2.2 },
        { key: 'actions', label: say('actions'), type: 'text', weight: 3.4 },
      ],
      rows: findingRows(dto, context),
      empty: say('noFindings'),
    },
    { kind: 'heading', text: say('approval') },
    approvalBlock(dto, context),
  );
  return {
    title: say('inspection'),
    reference: dto.reference,
    status: reportLabel('inspectionStatus', dto.cancelled ? 'cancelled' : dto.status, language),
    everyPage: dto.cancelled ? [say('cancelledPage')] : [],
    projects: [{ code: project.code, name: project.name }],
    period: null,
    filters: null,
    blocks,
  };
}

/** US-066: the PDF of one inspection. */
export const inspectionRecordReport: RecordReport = {
  key: RECORD_REPORTS.inspection,
  scope: 'record',
  formats: ['pdf'],
  permission: RECORD_REPORT_PERMISSIONS['inspections.record'],
  async locate(context, id) {
    const { dto } = await open(context, id);
    return { projectId: dto.projectId, reference: dto.reference ?? '' };
  },
  build,
  async history(context, id) {
    const { dto, service } = await open(context, id);
    return [
      service.ctx.activity.entry({
        action: 'inspection.pdf_made',
        companyId: context.company.id,
        // The inspection's own History only, not the project timeline.
        projectId: null,
        entityType: 'inspection',
        entityId: id,
        actorUserId: context.userId,
        snapshot: { projectCode: dto.projectCode, inspectionReference: dto.reference },
      }),
    ];
  },
};
