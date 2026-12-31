import {
  PERMIT_STAGES,
  type PermitCheckItemDef,
  type PermitDto,
  type PermitFieldDef,
  permitDisplayStatus,
  permitHasReport,
  permitText,
  RECORD_REPORT_PERMISSIONS,
  RECORD_REPORTS,
  type ReportBlock,
  type ReportColumn,
  type ReportDetail,
  type ReportDocument,
  reportLabel,
  reportTime,
  stageItems,
} from '@hse/shared';
import { and, eq } from 'drizzle-orm';

import { NotFoundError } from '../../core/errors/app-error';
import {
  type RecordReport,
  REPORT_META,
  type ReportContext,
  ReportRecordDraftError,
  reportWords,
} from '../../platform/reporting';
import { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { PermitContext } from './permit-context';
import { permit } from './permit.schema';
import { PermitService } from './permit.service';

async function open(context: ReportContext, id: string) {
  const { db, bucket, clock, company, userId } = context;
  const row = await db
    .select({ projectId: permit.projectId })
    .from(permit)
    .where(and(eq(permit.id, id), eq(permit.companyId, company.id)))
    .get();
  const project = row && (await new ProjectDirectory(db).get(company.id, row.projectId));
  if (!project) throw new NotFoundError();
  const dto = await new PermitService(
    new PermitContext({
      db,
      bucket,
      clock,
      meta: REPORT_META,
      resolver: new PermissionResolver(db, clock),
    }),
  ).detail(company, project, { userId, sessionId: '' }, id);
  if (!permitHasReport({ status: dto.effectiveStatus, approvedAt: dto.approvedAt }))
    throw new ReportRecordDraftError();
  return { dto, project };
}

function fieldDetail(
  field: PermitFieldDef,
  value: PermitDto['fieldValues'][string] | undefined,
  context: ReportContext,
): ReportDetail {
  const { language } = context;
  const { say } = reportWords(context);
  const label = permitText(field.label, language);
  if (value === undefined || value === null || value === '') return { label, type: 'text', value: null };
  switch (field.kind) {
    case 'yes_no':
      return { label, type: 'text', value: say(value === true ? 'yes' : 'no') };
    case 'choice': {
      const option = field.options?.find((o) => o.key === value);
      return { label, type: 'text', value: option ? permitText(option.label, language) : String(value) };
    }
    case 'datetime': {
      const at = typeof value === 'number' ? value : Date.parse(String(value));
      return {
        label,
        type: 'text',
        value: Number.isNaN(at) ? String(value) : reportTime(at, language, context.company.timeZone),
      };
    }
    case 'number':
      return { label, type: 'text', value: [String(value), field.unit].filter(Boolean).join(' ') };
    default:
      return { label, type: 'text', value: String(value) };
  }
}

const TITLES = {
  request: 'checksRequest',
  activation: 'checksActivation',
  resume: 'checksResume',
  extension: 'checksExtension',
  closure: 'checksClosure',
} as const;

function checkBlocks(dto: PermitDto, context: ReportContext): ReportBlock[] {
  const { language } = context;
  const { say, byAt } = reportWords(context);
  const items = new Map<string, PermitCheckItemDef>(
    PERMIT_STAGES.flatMap((stage) => stageItems(dto.content, stage)).map((item) => [item.key, item]),
  );
  // As they happened: the request, the start, each resume and extension, the hand-back.
  return [...new Set(dto.checks.map((check) => check.occasion))].map((occasion) => {
    const [kind, n] = occasion.split('-');
    const title = TITLES[(kind ?? 'request') as keyof typeof TITLES];
    return {
      kind: 'table',
      title: say(title, { n: n ?? '' }),
      columns: [
        { key: 'check', label: say('check'), type: 'text', weight: 5 },
        { key: 'answer', label: say('answer'), type: 'text', weight: 2 },
        { key: 'comment', label: say('comment'), type: 'text', weight: 3 },
        { key: 'by', label: say('answeredBy'), type: 'text', weight: 3 },
      ],
      rows: dto.checks
        .filter((check) => check.occasion === occasion)
        .map((check) => {
          const item = items.get(check.key);
          const answer =
            check.reading !== null
              ? [String(check.reading), item?.unit].filter(Boolean).join(' ')
              : check.answer
                ? reportLabel('permitAnswer', check.answer, language)
                : null;
          return [
            item ? permitText(item.text, language) : check.key,
            check.passed ? answer : say('failedCheck', { answer: answer ?? '—' }),
            check.note,
            byAt(check.by?.name, check.at),
          ];
        }),
      empty: say('noItems'),
    } satisfies ReportBlock;
  });
}

function detailBlock(dto: PermitDto, context: ReportContext): ReportBlock {
  const { language } = context;
  const { detail } = reportWords(context);
  return {
    kind: 'details',
    items: [
      ...detail('permitType', permitText(dto.templateName, language)),
      ...detail('category', reportLabel('permitCategory', dto.category, language)),
      ...detail('workDescription', dto.description),
      ...detail('place', dto.placeName),
      ...detail('starts', dto.startsAt, 'datetime'),
      ...detail('ends', dto.endsAt, 'datetime'),
      ...(dto.originalEndsAt !== dto.endsAt
        ? detail('originalEnd', dto.originalEndsAt, 'datetime')
        : []),
      ...detail('requester', dto.requester?.name),
      ...detail('personInCharge', dto.personInCharge?.name),
      ...detail('contractor', dto.contractor),
      ...detail('equipment', dto.equipment),
      ...dto.content.fields.map((field) => fieldDetail(field, dto.fieldValues[field.key], context)),
    ],
  };
}

function eventBlocks(dto: PermitDto, context: ReportContext): ReportBlock[] {
  const { say, byAt, time } = reportWords(context);
  const text = (key: Parameters<typeof say>[0], weight: number): ReportColumn => ({
    key,
    label: say(key),
    type: 'text',
    weight,
  });
  const blocks: ReportBlock[] = [];
  if (dto.extensions.length > 0)
    blocks.push({
      kind: 'table',
      title: say('extensions'),
      columns: [text('from', 2), text('to', 2), text('reason', 4), text('by', 3)],
      rows: dto.extensions.map((e) => [
        time(e.fromEndsAt),
        time(e.toEndsAt),
        e.reason,
        byAt(e.by?.name, e.at),
      ]),
      empty: '',
    });
  if (dto.suspensions.length > 0)
    blocks.push({
      kind: 'table',
      title: say('suspensions'),
      columns: [text('suspended', 3), text('reason', 4), text('resumed', 3), text('note', 3)],
      rows: dto.suspensions.map((s) => [
        byAt(s.suspendedBy?.name, s.suspendedAt),
        s.reason,
        s.resumedAt === null ? null : byAt(s.resumedBy?.name, s.resumedAt),
        s.resumeNote,
      ]),
      empty: '',
    });
  return blocks;
}

async function build(context: ReportContext, id: string): Promise<ReportDocument> {
  const { language } = context;
  const { say, detail, byAt, time } = reportWords(context);
  const { dto, project } = await open(context, id);
  const steps = new Map(dto.content.steps.map((step) => [step.key, step.name]));
  const closure = [
    ...detail(
      'activatedAt',
      dto.activatedAt === null ? null : byAt(dto.activatedBy?.name, dto.activatedAt),
    ),
    ...detail(
      'closedBy',
      dto.closedAt === null ? null : byAt(dto.closedBy?.name, dto.closedAt),
    ),
    ...detail('closingNote', dto.closingNote),
    ...detail('cancelReason', dto.cancelReason),
  ];
  return {
    title: say('permit'),
    reference: dto.reference,
    status: reportLabel(
      'permitStatus',
      permitDisplayStatus(dto),
      language,
    ),
    everyPage: [
      ...(dto.cancelled ? [say('cancelledPage')] : []),
      ...(dto.suspended ? [say('suspendedPage')] : []),
      say('copyMade', { at: time(context.clock()) }),
    ],
    projects: [{ code: project.code, name: project.name }],
    period: null,
    filters: null,
    blocks: [
      detailBlock(dto, context),
      {
        kind: 'table',
        title: say('crew'),
        // Warnings about papers stay in the app: they can hint at medical details (O-339).
        columns: [
          { key: 'name', label: say('name'), type: 'text' },
          { key: 'company', label: say('company'), type: 'text' },
        ],
        rows: dto.crew.map((person) => [person.name, person.company]),
        empty: say('noCrew'),
      },
      {
        kind: 'table',
        title: say('riskAssessments'),
        columns: [
          { key: 'reference', label: say('reference'), type: 'reference', weight: 2 },
          { key: 'title', label: say('title'), type: 'text', weight: 4 },
        ],
        rows: dto.riskAssessments.map((ra) => [ra.reference, ra.title]),
        empty: say('noRiskAssessments'),
      },
      ...checkBlocks(dto, context),
      {
        kind: 'table',
        title: say('approvals'),
        columns: [
          { key: 'step', label: say('step'), type: 'text', weight: 3 },
          { key: 'by', label: say('approvedBy'), type: 'text', weight: 3 },
          { key: 'comment', label: say('comment'), type: 'text', weight: 3 },
          { key: 'conditions', label: say('conditions'), type: 'text', weight: 4 },
        ],
        // The signatures that count: earlier rounds were sent back or voided.
        rows: dto.approvals
          .filter((a) => a.decision === 'approved' && !a.voided && a.round === dto.round)
          .map((a) => [
            permitText(steps.get(a.stepKey), language) || String(a.stepIndex + 1),
            byAt(a.by?.name, a.at),
            a.comment,
            a.conditions.map((c) => c.text).join('\n') || null,
          ]),
        empty: say('noApprovals'),
      },
      ...eventBlocks(dto, context),
      ...(closure.length > 0
        ? ([
            { kind: 'heading', text: say('closure') },
            { kind: 'details', items: closure },
          ] satisfies ReportBlock[])
        : []),
    ],
  };
}

/** US-067: the PDF of one permit. */
export const permitRecordReport: RecordReport = {
  key: RECORD_REPORTS.permit,
  scope: 'record',
  formats: ['pdf'],
  permission: RECORD_REPORT_PERMISSIONS['permits.record'],
  async locate(context, id) {
    const { dto } = await open(context, id);
    return { projectId: dto.projectId, reference: dto.reference };
  },
  build,
};
