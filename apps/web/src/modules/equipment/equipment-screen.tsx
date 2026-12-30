'use client';

import {
  addIsoDays,
  EQUIPMENT_CERTIFICATE_TYPES,
  EQUIPMENT_FILE_RULES,
  EQUIPMENT_HISTORY_GROUPS,
  EQUIPMENT_LIMITS,
  EQUIPMENT_MAINTENANCE_KINDS,
  EQUIPMENT_RETIRE_REASONS,
  type EquipmentCertificateDto,
  type EquipmentCertificateType,
  type EquipmentDto,
  type EquipmentEvidenceDto,
  type EquipmentHistoryGroup,
  type EquipmentHoldDto,
  type EquipmentInspectionDto,
  type EquipmentMaintenanceKind,
  equipmentNextDue,
  type EquipmentOptionsDto,
  type EquipmentRetireReason,
  type EquipmentScheduleDto,
  type PlaceSelection,
  type ReleaseHoldRequest,
  type TimelinePageDto,
} from '@hse/shared';
import { AlertTriangle, CheckCircle2, Clock, OctagonX, Play } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PersonSelect } from '@/modules/actions/person-select';
import { useAuth } from '@/modules/auth/auth-provider';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { InspectionStatusChip, useLocalized } from '@/modules/inspections/inspection-ui';
import { PlacePicker } from '@/modules/projects/place-picker';
import { useCurrentProject } from '@/modules/projects/project-context';
import { TimelineDays } from '@/modules/projects/timeline-screen';
import { ExpiryBadge, FormDialog, RowMenu, todayIso } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { equipmentService } from './equipment.service';
import {
  EditEquipmentDialog,
  IntervalFields,
  type IntervalValue,
  intervalValid,
  NO_PLACE,
  ReportUnsafeDialog,
} from './equipment-forms';
import {
  AvailabilityBadge,
  EquipmentCode,
  FileButton,
  FileList,
  useIntervalText,
  VerdictText,
  Warnings,
} from './equipment-ui';

const FILES = EQUIPMENT_FILE_RULES.contentTypes.join(',');
const PHOTOS = EQUIPMENT_FILE_RULES.photoTypes.join(',');

type Dialog =
  | { kind: 'edit' }
  | { kind: 'report' }
  | { kind: 'place' }
  | { kind: 'end' }
  | { kind: 'retire' }
  | { kind: 'schedule'; schedule: EquipmentScheduleDto | null }
  | { kind: 'stop'; schedule: EquipmentScheduleDto }
  | { kind: 'certificate'; replaces: EquipmentCertificateDto | null }
  | { kind: 'maintenance' }
  | { kind: 'void'; record: 'certificate' | 'maintenance'; id: string }
  | { kind: 'release'; hold: EquipmentHoldDto }
  | { kind: 'action'; hold: EquipmentHoldDto };

const TABS = ['overview', 'maintenance', 'inspections', 'history'] as const;
type Tab = (typeof TABS)[number];

interface Page {
  item: EquipmentDto;
  projectId: string | null;
  open: (dialog: Dialog) => void;
  /** Runs a change that answers with the whole item. */
  act: (call: () => Promise<EquipmentDto>) => void;
}

/** On a project: `/projects/{id}/equipment/{equipmentId}`. */
export function ProjectEquipmentItemScreen() {
  const { project } = useCurrentProject();
  return <EquipmentScreen projectId={project.id} />;
}

/** US-095 – US-100: one item. The same page from a project and from the company register. */
export function EquipmentScreen({ projectId }: { projectId: string | null }) {
  const t = useTranslations('equipment.page');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const readOnly = useReadOnly();
  const { equipmentId } = useParams<{ equipmentId: string }>();
  const [loaded, setLoaded] = useState<EquipmentDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const load = useCallback(() => {
    equipmentService
      .get(projectId, equipmentId)
      .then(setLoaded, (failure: unknown) => setError(errorMessage(failure)));
  }, [projectId, equipmentId, errorMessage]);
  useEffect(load, [load]);

  const back = projectId ? `/projects/${projectId}/equipment` : '/equipment';
  const backLink = (
    <Link href={back} className="w-fit text-sm text-primary hover:underline">
      {t('back')}
    </Link>
  );
  if (!loaded) {
    return error ? (
      <div className="flex flex-col gap-3">
        {backLink}
        <Alert tone="danger">{error}</Alert>
      </div>
    ) : (
      <Spinner />
    );
  }
  // Read-only company (T-24): nothing is offered that the API would refuse.
  const item: EquipmentDto = readOnly
    ? {
        ...loaded,
        access: {
          ...loaded.access,
          report: false,
          manage: false,
          release: false,
          companyManage: false,
        },
        canInspect: false,
        canPlan: false,
        canRaiseActions: false,
      }
    : loaded;
  const saved = (next: EquipmentDto) => {
    setLoaded(next);
    setError(null);
    setDialog(null);
  };
  const page: Page = {
    item,
    projectId,
    open: setDialog,
    act: (call) => {
      call().then(saved, (failure: unknown) => setError(errorMessage(failure)));
    },
  };
  const reload = () => {
    setDialog(null);
    load();
  };
  const { access } = item;
  const menu = [
    ...(access.manage ? [{ label: t('edit'), onSelect: () => setDialog({ kind: 'edit' }) }] : []),
    ...(access.manage && item.assignment
      ? [
          { label: t('changePlace'), onSelect: () => setDialog({ kind: 'place' }) },
          { label: t('endAssignment'), onSelect: () => setDialog({ kind: 'end' }) },
        ]
      : []),
    ...(access.companyManage && !item.retired
      ? [{ label: t('retire'), danger: true, onSelect: () => setDialog({ kind: 'retire' }) }]
      : []),
    ...(access.companyManage && item.retired
      ? [
          {
            label: t('reactivate'),
            onSelect: () => page.act(() => equipmentService.reactivate(item.id, item.version)),
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      {backLink}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <EquipmentCode>{item.code}</EquipmentCode>
          <h1 className="text-2xl font-semibold">
            <bdi>{item.name}</bdi>
          </h1>
          <AvailabilityBadge value={item.availability} large />
          <Warnings warnings={item.warnings} />
        </div>
        <RowMenu label={t('menu')} items={menu} />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Holds page={page} />
      {item.canInspect || (access.report && projectId) ? (
        <div className="flex flex-wrap gap-2">
          {item.canInspect && projectId ? (
            <Link href={startHref(projectId, item.id)} className={buttonVariants({})}>
              <Play aria-hidden className="size-5" />
              {t('inspect')}
            </Link>
          ) : null}
          {item.canPlan && projectId ? (
            <Link
              href={`/projects/${projectId}/inspections?plan=${item.id}`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              {t('plan')}
            </Link>
          ) : null}
          {access.report && projectId ? (
            <Button variant="danger" onClick={() => setDialog({ kind: 'report' })}>
              <OctagonX aria-hidden className="size-5" />
              {t('report')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="-mx-4 overflow-x-auto px-4">
        <div
          className="flex min-w-max border-b border-border"
          role="tablist"
          aria-label={t('sections')}
        >
          {TABS.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              aria-selected={tab === x}
              onClick={() => setTab(x)}
              className={cn(
                'min-h-12 border-b-2 px-4 font-medium',
                tab === x
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground',
              )}
            >
              {t(`tabs.${x}`)}
            </button>
          ))}
        </div>
      </div>
      {tab === 'overview' ? (
        <>
          <Schedules page={page} />
          <Certificates page={page} />
          <Details page={page} />
        </>
      ) : tab === 'maintenance' ? (
        <Maintenance page={page} />
      ) : tab === 'inspections' ? (
        <Inspections projectId={projectId} id={item.id} />
      ) : (
        <History projectId={projectId} id={item.id} />
      )}
      {dialog?.kind === 'edit' ? (
        <EditEquipmentDialog
          projectId={projectId}
          item={item}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'report' && projectId ? (
        <ReportUnsafeDialog
          projectId={projectId}
          item={item}
          onClose={() => setDialog(null)}
          onReported={reload}
        />
      ) : dialog?.kind === 'place' && projectId ? (
        <PlaceDialog
          page={page}
          projectId={projectId}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'end' && projectId ? (
        <EndDialog
          item={item}
          projectId={projectId}
          onClose={() => setDialog(null)}
          onEnded={() => router.push(back)}
        />
      ) : dialog?.kind === 'retire' ? (
        <RetireDialog item={item} onClose={() => setDialog(null)} onSaved={saved} />
      ) : dialog?.kind === 'schedule' ? (
        <ScheduleDialog
          page={page}
          schedule={dialog.schedule}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'stop' ? (
        <StopDialog
          page={page}
          schedule={dialog.schedule}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'certificate' ? (
        <CertificateDialog
          page={page}
          replaces={dialog.replaces}
          onClose={() => setDialog(null)}
          onSaved={reload}
        />
      ) : dialog?.kind === 'maintenance' ? (
        <MaintenanceDialog page={page} onClose={() => setDialog(null)} onSaved={reload} />
      ) : dialog?.kind === 'void' ? (
        <VoidDialog
          page={page}
          record={dialog.record}
          id={dialog.id}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'release' ? (
        <ReleaseDialog
          page={page}
          hold={dialog.hold}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : dialog?.kind === 'action' && projectId ? (
        <ActionDialog
          item={item}
          projectId={projectId}
          hold={dialog.hold}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : null}
    </div>
  );
}

function startHref(projectId: string, equipmentId: string, templateId?: string): string {
  return `/inspections/start?project=${projectId}&equipment=${equipmentId}${templateId ? `&template=${templateId}` : ''}`;
}

// ---- Holds (US-100) --------------------------------------------------------------------------

function HoldText({ hold }: { hold: EquipmentHoldDto }) {
  const t = useTranslations('equipment.holds');
  const { dateTime } = useDateFormat();
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-semibold">
        {t(`kind.${hold.kind}`)}
        {hold.inspection ? (
          <>
            {' · '}
            <Link href={hold.inspection.href} className="underline">
              <bdi dir="ltr">{hold.inspection.reference}</bdi>
            </Link>
          </>
        ) : null}
      </span>
      {hold.description ? <bdi>{hold.description}</bdi> : null}
      <span className="text-sm">
        {dateTime(hold.openedAt)}
        {hold.openedBy ? (
          <>
            {' · '}
            <bdi>{hold.openedBy.name}</bdi>
          </>
        ) : null}
      </span>
    </div>
  );
}

function Holds({ page: { item, projectId, open, act } }: { page: Page }) {
  const t = useTranslations('equipment.holds');
  const { user } = useAuth();
  const ta = useTranslations('actions.status');
  const holds = item.holds.filter((h) => h.closedAt === null);
  const closed = item.holds.filter((h) => h.closedAt !== null);
  const { dateTime } = useDateFormat();
  if (item.holds.length === 0) return null;
  return (
    <>
      {holds.length > 0 ? (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border-2 border-danger bg-danger-surface p-4 text-danger-foreground"
        >
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <OctagonX aria-hidden className="size-7 shrink-0" />
            {t('banner')}
          </h2>
          <ul className="flex flex-col gap-4">
            {holds.map((hold) => (
              <li key={hold.id} className="flex flex-col gap-2 border-t border-danger/30 pt-3">
                <HoldText hold={hold} />
                <FileList files={hold.files} projectId={projectId} equipmentId={item.id} />
                {hold.actions.length > 0 ? (
                  <ul className="flex flex-wrap gap-3 text-sm">
                    {hold.actions.map((a) => (
                      <li key={a.id}>
                        <Link href={a.href} className="underline">
                          <bdi dir="ltr">{a.reference}</bdi>
                        </Link>
                        {' · '}
                        {ta(a.status as 'open')}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap gap-2 text-foreground">
                  {item.access.release ? (
                    <Button size="sm" onClick={() => open({ kind: 'release', hold })}>
                      {t('release')}
                    </Button>
                  ) : null}
                  {item.canRaiseActions ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => open({ kind: 'action', hold })}
                    >
                      {t('raiseAction')}
                    </Button>
                  ) : null}
                  {hold.kind === 'reported_unsafe' &&
                  item.access.report &&
                  (item.access.manage || hold.openedBy?.id === user?.id) &&
                  projectId &&
                  hold.files.length < EQUIPMENT_LIMITS.filesMax ? (
                    <FileButton
                      label={t('addPhoto')}
                      accept={PHOTOS}
                      onFile={(f) =>
                        act(() => equipmentService.holdFile(projectId, item.id, hold.id, f))
                      }
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {closed.length > 0 ? (
        <details className="rounded-xl border border-border p-4">
          <summary className="cursor-pointer font-medium">
            {t('previous', { count: closed.length })}
          </summary>
          <ul className="mt-3 flex flex-col gap-4">
            {closed.map((hold) => (
              <li key={hold.id} className="flex flex-col gap-1">
                <HoldText hold={hold} />
                <span className="inline-flex items-center gap-1 text-sm text-success-foreground">
                  <CheckCircle2 aria-hidden className="size-4" />
                  {t(`closed.${hold.closeKind ?? 'released'}`)}
                  {hold.closedAt ? ` · ${dateTime(hold.closedAt)}` : ''}
                  {hold.closedBy ? (
                    <>
                      {' · '}
                      <bdi>{hold.closedBy.name}</bdi>
                    </>
                  ) : null}
                </span>
                {hold.evidenceKind ? (
                  <span className="text-sm">{t(`evidence.${hold.evidenceKind}`)}</span>
                ) : null}
                {hold.closeNote ? <bdi className="text-sm">{hold.closeNote}</bdi> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

interface DialogProps {
  page: Page;
  onClose: () => void;
  onSaved: (item: EquipmentDto) => void;
}

/** Saving, errors and the two buttons, the same in every dialog here. */
function useSave() {
  const errorMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const run = <T,>(call: Promise<T>, done: (value: T) => void) => {
    setSaving(true);
    setError(null);
    call
      .then(done, (failure: unknown) => setError(errorMessage(failure)))
      .finally(() => setSaving(false));
  };
  return { error, saving, setError, run };
}

function ReleaseDialog({
  page: { item, projectId },
  hold,
  onClose,
  onSaved,
}: DialogProps & { hold: EquipmentHoldDto }) {
  const t = useTranslations('equipment.release');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const { calendarDate } = useDateFormat();
  const noteId = useId();
  const { error, saving, setError, run } = useSave();
  const [evidence, setEvidence] = useState<EquipmentEvidenceDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    equipmentService
      .evidence(projectId, item.id, hold.id)
      .then(setEvidence, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [projectId, item.id, hold.id, errorMessage]);

  const options: { value: string; label: string; own: boolean }[] = evidence
    ? [
        ...evidence.inspections.map((i) => ({
          value: `inspection:${i.id}`,
          label: `${t('inspection')} · ${pick({ en: i.templateNameEn, ar: i.templateNameAr })} · ${calendarDate(i.date)}`,
          own: i.own,
        })),
        ...evidence.maintenance.map((m) => ({
          value: `maintenance:${m.id}`,
          label: `${t('maintenance')} · ${m.description.slice(0, 80)} · ${calendarDate(m.doneOn)}`,
          own: m.own,
        })),
        ...(evidence.mistake ? [{ value: 'mistake', label: t('mistake'), own: false }] : []),
      ]
    : [];
  const usable = options.filter((o) => !o.own);
  const needs = evidence?.needsTemplate;
  return (
    <FormDialog
      open
      title={t('title')}
      error={failed ?? error}
      saving={saving}
      submitLabel={t('submit')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const [kind = '', id = ''] = choice.split(':');
        if (!choice || note.trim().length < EQUIPMENT_LIMITS.reportMin) {
          setError(t('missing'));
          return;
        }
        const body: ReleaseHoldRequest = {
          version: hold.version,
          note: note.trim(),
          evidence:
            kind === 'mistake'
              ? { kind: 'mistake' }
              : { kind: kind as 'inspection' | 'maintenance', id },
        };
        run(equipmentService.release(projectId, item.id, hold.id, body), onSaved);
      }}
    >
      {!evidence ? (
        failed ? null : (
          <Spinner />
        )
      ) : (
        <>
          {evidence.openFindings > 0 ? (
            <Alert tone="warning">{t('openFindings', { count: evidence.openFindings })}</Alert>
          ) : null}
          {options.length > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('why')}</legend>
              {options.map((o) => (
                <label
                  key={o.value}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 py-2',
                    o.own ? 'opacity-70' : 'cursor-pointer',
                  )}
                >
                  <input
                    type="radio"
                    name="evidence"
                    className="size-5"
                    disabled={o.own}
                    checked={choice === o.value}
                    onChange={() => setChoice(o.value)}
                  />
                  <span className="flex flex-col">
                    <bdi>{o.label}</bdi>
                    {o.own ? (
                      <span className="text-sm text-muted-foreground">{t('own')}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {usable.length === 0 ? (
            <Alert tone="info">
              {options.length > 0
                ? t('someoneElse')
                : !needs
                  ? t('needsEither')
                  : needs.anyTemplate
                    ? t('needsAny')
                    : t('needsTemplate', {
                        template: pick({ en: needs.nameEn, ar: needs.nameAr }),
                      })}
              {options.length === 0 && item.canInspect && projectId ? (
                <Link
                  href={startHref(
                    projectId,
                    item.id,
                    needs && !needs.anyTemplate ? needs.id : undefined,
                  )}
                  className="ms-2 font-medium underline"
                >
                  {t('inspect')}
                </Link>
              ) : null}
            </Alert>
          ) : (
            <FormField id={noteId} label={t('note')} required>
              <Textarea
                id={noteId}
                value={note}
                maxLength={EQUIPMENT_LIMITS.reportMax}
                onChange={(e) => setNote(e.target.value)}
              />
            </FormField>
          )}
        </>
      )}
    </FormDialog>
  );
}

function ActionDialog({
  item,
  projectId,
  hold,
  onClose,
  onSaved,
}: {
  item: EquipmentDto;
  projectId: string;
  hold: EquipmentHoldDto;
  onClose: () => void;
  onSaved: (item: EquipmentDto) => void;
}) {
  const t = useTranslations('equipment.action');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [title, setTitle] = useState((hold.description ?? '').slice(0, 150));
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(() => addIsoDays(todayIso(), 3));
  return (
    <FormDialog
      open
      title={t('title')}
      error={error}
      saving={saving}
      submitLabel={t('title')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim().length < 5 || !owner || !due) {
          setError(t('missing'));
          return;
        }
        run(
          equipmentService.raiseAction(projectId, item.id, hold.id, {
            title: title.trim(),
            ownerId: owner,
            dueOn: due,
          }),
          onSaved,
        );
      }}
    >
      <FormField id={`${ids}-title`} label={t('what')} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={150}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-owner`} label={t('owner')} required>
        <PersonSelect
          id={`${ids}-owner`}
          projectId={projectId}
          value={owner}
          onChange={(id) => setOwner(id)}
        />
      </FormField>
      <FormField id={`${ids}-due`} label={t('due')} required>
        <Input
          id={`${ids}-due`}
          type="date"
          dir="ltr"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

// ---- Overview --------------------------------------------------------------------------------

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

const DUE = {
  ok: { Icon: CheckCircle2, tone: 'text-muted-foreground' },
  due_soon: { Icon: Clock, tone: 'text-warning-foreground font-medium' },
  overdue: { Icon: AlertTriangle, tone: 'text-danger font-medium' },
} as const;

function Schedules({ page: { item, projectId, open } }: { page: Page }) {
  const t = useTranslations('equipment.schedules');
  const interval = useIntervalText();
  const pick = useLocalized();
  const { calendarDate } = useDateFormat();
  const { manage } = item.access;
  return (
    <Section
      title={t('title')}
      action={
        manage && item.schedules.length < EQUIPMENT_LIMITS.schedulesMax ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => open({ kind: 'schedule', schedule: null })}
          >
            {t('add')}
          </Button>
        ) : null
      }
    >
      {item.schedules.length === 0 ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {item.schedules.map((s) => {
            const { Icon, tone } = DUE[s.state];
            return (
              <li key={s.id} className="flex items-start justify-between gap-2 py-3">
                <div className="flex flex-col gap-1">
                  <span className="font-medium">
                    {pick({ en: s.templateNameEn, ar: s.templateNameAr })}
                  </span>
                  <span className={cn('inline-flex items-center gap-1 text-sm', tone)}>
                    <Icon aria-hidden className="size-4" />
                    {s.daysLeft < 0
                      ? t('overdue', { count: -s.daysLeft })
                      : s.daysLeft === 0
                        ? t('dueToday')
                        : t('dueIn', { count: s.daysLeft, date: calendarDate(s.nextDueOn) })}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {interval(s.unit, s.count)}
                    {' · '}
                    {s.lastDoneOn
                      ? t('lastDone', { date: calendarDate(s.lastDoneOn) })
                      : t('never')}
                  </span>
                  {s.templateRetired ? (
                    <span className="text-sm text-warning-foreground">{t('templateRetired')}</span>
                  ) : null}
                  {s.open ? (
                    <span className="inline-flex items-center gap-2 text-sm">
                      <InspectionStatusChip status={s.open.status} />
                      {s.open.href ? (
                        <Link href={s.open.href} className="text-primary underline">
                          {t('openInspection')}
                        </Link>
                      ) : null}
                    </span>
                  ) : item.canInspect && projectId && !s.templateRetired && s.state !== 'ok' ? (
                    <Link
                      href={startHref(projectId, item.id, s.templateId)}
                      className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }), 'w-fit')}
                    >
                      {t('start')}
                    </Link>
                  ) : null}
                </div>
                {manage ? (
                  <RowMenu
                    label={t('menu')}
                    items={[
                      {
                        label: t('change'),
                        onSelect: () => open({ kind: 'schedule', schedule: s }),
                      },
                      {
                        label: t('stop'),
                        danger: true,
                        onSelect: () => open({ kind: 'stop', schedule: s }),
                      },
                    ]}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function ScheduleDialog({
  page: { item, projectId },
  schedule,
  onClose,
  onSaved,
}: DialogProps & { schedule: EquipmentScheduleDto | null }) {
  const t = useTranslations('equipment.schedules');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [today] = useState(todayIso);
  const [options, setOptions] = useState<EquipmentOptionsDto | null>(null);
  const [template, setTemplate] = useState('');
  const [value, setValue] = useState<IntervalValue>(
    schedule
      ? { unit: schedule.unit, count: schedule.count, noticeDays: schedule.noticeDays }
      : { unit: 'month', count: 1, noticeDays: 7 },
  );
  const [first, setFirst] = useState(today);
  useEffect(() => {
    if (!schedule)
      equipmentService
        .options(projectId)
        .then(setOptions, (failure: unknown) => setError(errorMessage(failure)));
  }, [schedule, projectId, errorMessage, setError]);
  const used = item.schedules.map((s) => s.templateId);
  return (
    <FormDialog
      open
      title={schedule ? t('change') : t('add')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!intervalValid(value) || (!schedule && (!template || !first))) {
          setError(t('missing'));
          return;
        }
        run(
          schedule
            ? equipmentService.changeSchedule(projectId, item.id, schedule.id, {
                ...value,
                version: schedule.version,
              })
            : equipmentService.addSchedule(projectId, item.id, {
                ...value,
                templateId: template,
                firstDueOn: first,
              }),
          onSaved,
        );
      }}
    >
      {schedule ? (
        <p className="font-medium">
          {pick({ en: schedule.templateNameEn, ar: schedule.templateNameAr })}
        </p>
      ) : (
        <FormField id={`${ids}-template`} label={t('template')} required>
          <Select
            id={`${ids}-template`}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          >
            <option value="">{t('chooseTemplate')}</option>
            {(options?.templates ?? [])
              .filter((x) => !used.includes(x.id))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {pick({ en: x.nameEn, ar: x.nameAr })}
                </option>
              ))}
          </Select>
        </FormField>
      )}
      <IntervalFields value={value} onChange={setValue} />
      {!schedule ? (
        <FormField id={`${ids}-first`} label={t('firstDue')} required>
          <Input
            id={`${ids}-first`}
            type="date"
            dir="ltr"
            min={today}
            {...(value.count >= 1 ? { max: equipmentNextDue(today, value.unit, value.count) } : {})}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </FormField>
      ) : null}
    </FormDialog>
  );
}

function StopDialog({
  page: { item, projectId },
  schedule,
  onClose,
  onSaved,
}: DialogProps & { schedule: EquipmentScheduleDto }) {
  const t = useTranslations('equipment.schedules');
  const tc = useTranslations('common');
  const { error, saving, run } = useSave();
  return (
    <FormDialog
      open
      tone="danger"
      title={t('stopTitle')}
      error={error}
      saving={saving}
      submitLabel={t('stop')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => run(equipmentService.stopSchedule(projectId, item.id, schedule.id), onSaved)}
    >
      <p>{t('stopMeaning')}</p>
    </FormDialog>
  );
}

function useCertificateName(): (
  type: EquipmentCertificateType,
  typeName?: string | null,
) => string {
  const t = useTranslations('equipment.certificates.type');
  return (type, typeName) => (type === 'other' && typeName ? typeName : t(type));
}

function Certificates({ page: { item, projectId, open, act } }: { page: Page }) {
  const t = useTranslations('equipment.certificates');
  const name = useCertificateName();
  const { calendarDate } = useDateFormat();
  const { manage } = item.access;
  const current = item.certificates.filter((c) => c.current);
  const previous = item.certificates.filter((c) => !c.current);
  const row = (c: EquipmentCertificateDto) => (
    <li key={c.id} className="flex items-start justify-between gap-2 py-3">
      <div className="flex flex-col gap-1">
        <span className="font-medium">
          <bdi>{name(c.type, c.typeName)}</bdi>
          {c.number ? (
            <bdi dir="ltr" className="ms-2 font-mono text-sm text-muted-foreground">
              {c.number}
            </bdi>
          ) : null}
        </span>
        {c.current ? <ExpiryBadge state={c.state} expiresOn={c.expiresOn} /> : null}
        <span className="text-sm text-muted-foreground">
          <bdi>{c.issuer}</bdi>
          {' · '}
          {t('issued', { date: calendarDate(c.issuedOn) })}
          {!c.current ? ` · ${c.voidReason ? t('voided') : t('replaced')}` : ''}
        </span>
        {c.voidReason ? <bdi className="text-sm">{c.voidReason}</bdi> : null}
        {c.file ? (
          <FileList files={[c.file]} projectId={projectId} equipmentId={item.id} />
        ) : manage && c.current ? (
          <FileButton
            label={t('addFile')}
            accept={FILES}
            onFile={(f) => act(() => equipmentService.certificateFile(projectId, item.id, c.id, f))}
          />
        ) : null}
      </div>
      {manage && c.current ? (
        <RowMenu
          label={t('menu')}
          items={[
            { label: t('renew'), onSelect: () => open({ kind: 'certificate', replaces: c }) },
            {
              label: t('void'),
              danger: true,
              onSelect: () => open({ kind: 'void', record: 'certificate', id: c.id }),
            },
          ]}
        />
      ) : null}
    </li>
  );
  return (
    <Section
      title={t('title')}
      action={
        manage ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => open({ kind: 'certificate', replaces: null })}
          >
            {t('add')}
          </Button>
        ) : null
      }
    >
      {item.missingCertificates.map((type) => (
        <p key={type} className="inline-flex items-center gap-1 text-sm font-medium text-danger">
          <AlertTriangle aria-hidden className="size-4" />
          {t('missing', { type: name(type) })}
        </p>
      ))}
      {current.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">{current.map(row)}</ul>
      ) : item.missingCertificates.length === 0 ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : null}
      {previous.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            {t('previous', { count: previous.length })}
          </summary>
          <ul className="flex flex-col divide-y divide-border">{previous.map(row)}</ul>
        </details>
      ) : null}
    </Section>
  );
}

function CertificateDialog({
  page: { item, projectId },
  replaces,
  onClose,
  onSaved,
}: Omit<DialogProps, 'onSaved'> & {
  replaces: EquipmentCertificateDto | null;
  onSaved: () => void;
}) {
  const t = useTranslations('equipment.certificates');
  const tc = useTranslations('common');
  const ids = useId();
  const name = useCertificateName();
  const { error, saving, setError, run } = useSave();
  const [today] = useState(todayIso);
  const [type, setType] = useState<EquipmentCertificateType>(
    replaces?.type ?? item.missingCertificates[0] ?? 'third_party',
  );
  const [typeName, setTypeName] = useState(replaces?.typeName ?? '');
  const [number, setNumber] = useState('');
  const [issuer, setIssuer] = useState(replaces?.issuer ?? '');
  const [issuedOn, setIssuedOn] = useState(today);
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const save = async () => {
    const id =
      savedId ??
      (
        await equipmentService.addCertificate(
          projectId,
          item.id,
          {
            type,
            typeName: type === 'other' ? typeName : null,
            number,
            issuer: issuer.trim(),
            issuedOn,
            expiresOn: expiresOn || null,
          },
          replaces?.id,
        )
      ).id;
    // Saved already: a second try sends only the file.
    setSavedId(id);
    if (file) await equipmentService.certificateFile(projectId, item.id, id, file);
  };
  return (
    <FormDialog
      open
      title={replaces ? t('renew') : t('add')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={() => (savedId ? onSaved() : onClose())}
      onSubmit={() => {
        if (
          issuer.trim().length < 2 ||
          !issuedOn ||
          (type === 'other' && typeName.trim().length < 2)
        ) {
          setError(t('incomplete'));
          return;
        }
        if (expiresOn && expiresOn <= issuedOn) {
          setError(t('expiryBeforeIssue'));
          return;
        }
        run(save(), onSaved);
      }}
    >
      <FormField id={`${ids}-type`} label={t('typeLabel')}>
        <Select
          id={`${ids}-type`}
          value={type}
          onChange={(e) => setType(e.target.value as EquipmentCertificateType)}
        >
          {EQUIPMENT_CERTIFICATE_TYPES.map((x) => (
            <option key={x} value={x}>
              {name(x)}
            </option>
          ))}
        </Select>
      </FormField>
      {type === 'other' ? (
        <FormField id={`${ids}-name`} label={t('typeName')} required>
          <Input
            id={`${ids}-name`}
            value={typeName}
            maxLength={EQUIPMENT_LIMITS.categoryNameMax}
            onChange={(e) => setTypeName(e.target.value)}
          />
        </FormField>
      ) : null}
      <FormField id={`${ids}-issuer`} label={t('issuer')} required>
        <Input
          id={`${ids}-issuer`}
          value={issuer}
          maxLength={EQUIPMENT_LIMITS.ownerMax}
          onChange={(e) => setIssuer(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-number`} label={t('number')}>
        <Input
          id={`${ids}-number`}
          dir="ltr"
          value={number}
          maxLength={EQUIPMENT_LIMITS.certificateNumberMax}
          onChange={(e) => setNumber(e.target.value)}
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-issued`} label={t('issuedOn')} required>
          <Input
            id={`${ids}-issued`}
            type="date"
            dir="ltr"
            max={today}
            value={issuedOn}
            onChange={(e) => setIssuedOn(e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-expires`} label={t('expiresOn')} hint={t('expiresHint')}>
          <Input
            id={`${ids}-expires`}
            type="date"
            dir="ltr"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </FormField>
      </div>
      <PickedFile label={t('addFile')} file={file} onFile={setFile} />
    </FormDialog>
  );
}

function PickedFile({
  label,
  file,
  onFile,
}: {
  label: string;
  file: File | null;
  onFile: (file: File) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <FileButton label={label} accept={FILES} onFile={onFile} />
      {file ? <bdi className="text-sm">{file.name}</bdi> : null}
    </div>
  );
}

function Details({ page: { item, projectId, act } }: { page: Page }) {
  const t = useTranslations('equipment.page');
  const tf = useTranslations('equipment.form');
  const pick = useLocalized();
  const { calendarDate, date } = useDateFormat();
  const rows: [string, React.ReactNode][] = [
    [tf('category'), pick({ en: item.category.nameEn, ar: item.category.nameAr })],
    [
      t('projects'),
      item.projects.length > 0 ? (
        <bdi dir="ltr">{item.projects.map((p) => p.code).join(', ')}</bdi>
      ) : null,
    ],
    [t('since'), item.assignment ? calendarDate(item.assignment.fromOn) : null],
    [t('place'), item.placeName ? <bdi>{item.placeName}</bdi> : null],
    [tf('ownership'), tf(`ownerships.${item.ownership}`)],
    [tf('ownerName'), item.ownerName ? <bdi>{item.ownerName}</bdi> : null],
    [tf('manufacturer'), item.manufacturer ? <bdi>{item.manufacturer}</bdi> : null],
    [tf('model'), item.model ? <bdi>{item.model}</bdi> : null],
    [
      tf('serial'),
      item.serial ? (
        <>
          <bdi dir="ltr" className="font-mono">
            {item.serial}
          </bdi>
          {item.serialAlsoOn ? (
            <span className="block text-sm text-warning-foreground">
              {t('serialAlsoOn', { code: item.serialAlsoOn })}
            </span>
          ) : null}
        </>
      ) : null,
    ],
    [tf('year'), item.year ? <bdi dir="ltr">{item.year}</bdi> : null],
    [tf('capacity'), item.capacity ? <bdi>{item.capacity}</bdi> : null],
    [
      tf('description'),
      item.description ? <bdi className="whitespace-pre-wrap">{item.description}</bdi> : null,
    ],
    [
      t('retiredOn'),
      item.retired ? (
        <>
          {date(item.retired.at)}
          {' · '}
          {t(`retireReasons.${item.retired.reason}`)}
          {item.retired.note ? <bdi className="block">{item.retired.note}</bdi> : null}
        </>
      ) : null,
    ],
  ];
  const { manage } = item.access;
  return (
    <Section
      title={t('details')}
      action={
        manage && item.photos.length < EQUIPMENT_LIMITS.photosMax ? (
          <FileButton
            label={t('addPhoto')}
            accept={PHOTOS}
            onFile={(f) => act(() => equipmentService.addPhoto(projectId, item.id, f))}
          />
        ) : null
      }
    >
      <FileList
        files={item.photos}
        projectId={projectId}
        equipmentId={item.id}
        onRemove={
          manage
            ? (id) => act(() => equipmentService.removePhoto(projectId, item.id, id))
            : undefined
        }
      />
      <dl className="grid gap-3 sm:grid-cols-2">
        {rows
          .filter(([, value]) => value !== null)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </Section>
  );
}

function PlaceDialog({
  page: { item },
  projectId,
  onClose,
  onSaved,
}: DialogProps & { projectId: string }) {
  const t = useTranslations('equipment.page');
  const tc = useTranslations('common');
  const { error, saving, run } = useSave();
  const [place, setPlace] = useState<PlaceSelection>(item.assignment?.place ?? NO_PLACE);
  return (
    <FormDialog
      open
      title={t('changePlace')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => run(equipmentService.changePlace(projectId, item.id, place), onSaved)}
    >
      <PlacePicker
        projectId={projectId}
        value={place}
        onChange={setPlace}
        {...(item.placeName ? { inactiveLabel: item.placeName } : {})}
      />
    </FormDialog>
  );
}

function EndDialog({
  item,
  projectId,
  onClose,
  onEnded,
}: {
  item: EquipmentDto;
  projectId: string;
  onClose: () => void;
  onEnded: () => void;
}) {
  const t = useTranslations('equipment.page');
  const tc = useTranslations('common');
  const id = useId();
  const { error, saving, run } = useSave();
  const [today] = useState(todayIso);
  const [toOn, setToOn] = useState(today);
  const earliest = addIsoDays(today, -EQUIPMENT_LIMITS.backDateDays);
  const from = item.assignment?.fromOn ?? earliest;
  return (
    <FormDialog
      open
      title={t('endAssignment')}
      error={error}
      saving={saving}
      submitLabel={t('endAssignment')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => run(equipmentService.endAssignment(projectId, item.id, toOn), onEnded)}
    >
      <p>{t('endMeaning')}</p>
      <FormField id={id} label={t('lastDay')} required>
        <Input
          id={id}
          type="date"
          dir="ltr"
          min={from > earliest ? from : earliest}
          max={today}
          value={toOn}
          onChange={(e) => setToOn(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function RetireDialog({
  item,
  onClose,
  onSaved,
}: {
  item: EquipmentDto;
  onClose: () => void;
  onSaved: (item: EquipmentDto) => void;
}) {
  const t = useTranslations('equipment.page');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [reason, setReason] = useState<EquipmentRetireReason>('sold');
  const [note, setNote] = useState('');
  return (
    <FormDialog
      open
      tone="danger"
      title={t('retire')}
      error={error}
      saving={saving}
      submitLabel={t('retire')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (reason === 'other' && note.trim().length < EQUIPMENT_LIMITS.reasonMin) {
          setError(t('noteMissing'));
          return;
        }
        run(equipmentService.retire(item.id, { version: item.version, reason, note }), onSaved);
      }}
    >
      <p>{t('retireMeaning')}</p>
      <FormField id={`${ids}-reason`} label={t('reason')}>
        <Select
          id={`${ids}-reason`}
          value={reason}
          onChange={(e) => setReason(e.target.value as EquipmentRetireReason)}
        >
          {EQUIPMENT_RETIRE_REASONS.map((r) => (
            <option key={r} value={r}>
              {t(`retireReasons.${r}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-note`} label={t('note')} required={reason === 'other'}>
        <Textarea
          id={`${ids}-note`}
          value={note}
          maxLength={EQUIPMENT_LIMITS.reasonMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

// ---- Maintenance, inspections, history (US-098) ----------------------------------------------

function Maintenance({ page: { item, projectId, open, act } }: { page: Page }) {
  const t = useTranslations('equipment.maintenance');
  const { calendarDate } = useDateFormat();
  const { manage } = item.access;
  return (
    <Section
      title={t('title')}
      action={
        manage ? (
          <Button size="sm" variant="secondary" onClick={() => open({ kind: 'maintenance' })}>
            {t('add')}
          </Button>
        ) : null
      }
    >
      {item.maintenance.length === 0 ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {item.maintenance.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-2 py-3">
              <div
                className={cn('flex flex-col gap-1', m.voidReason ? 'text-muted-foreground' : '')}
              >
                <span className="font-medium">
                  {t(`kind.${m.kind}`)}
                  {' · '}
                  {calendarDate(m.doneOn)}
                  {m.voidReason ? ` · ${t('voided')}` : ''}
                </span>
                <bdi className="whitespace-pre-wrap">{m.description}</bdi>
                <span className="text-sm text-muted-foreground">
                  <bdi>{m.doneBy}</bdi>
                  {m.reference ? (
                    <>
                      {' · '}
                      <bdi dir="ltr">{m.reference}</bdi>
                    </>
                  ) : null}
                  {m.recordedBy ? ` · ${t('recordedBy', { name: m.recordedBy.name })}` : ''}
                </span>
                {m.voidReason ? <bdi className="text-sm">{m.voidReason}</bdi> : null}
                <FileList files={m.files} projectId={projectId} equipmentId={item.id} />
                {manage && !m.voidReason && m.files.length < EQUIPMENT_LIMITS.filesMax ? (
                  <FileButton
                    label={t('addFile')}
                    accept={FILES}
                    onFile={(f) =>
                      act(() => equipmentService.maintenanceFile(projectId, item.id, m.id, f))
                    }
                  />
                ) : null}
              </div>
              {manage && !m.voidReason ? (
                <RowMenu
                  label={t('menu')}
                  items={[
                    {
                      label: t('void'),
                      danger: true,
                      onSelect: () => open({ kind: 'void', record: 'maintenance', id: m.id }),
                    },
                  ]}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function MaintenanceDialog({
  page: { item, projectId },
  onClose,
  onSaved,
}: Omit<DialogProps, 'onSaved'> & { onSaved: () => void }) {
  const t = useTranslations('equipment.maintenance');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [today] = useState(todayIso);
  const [kind, setKind] = useState<EquipmentMaintenanceKind>('repair');
  const [doneOn, setDoneOn] = useState(today);
  const [description, setDescription] = useState('');
  const [doneBy, setDoneBy] = useState('');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const save = async () => {
    const id =
      savedId ??
      (
        await equipmentService.addMaintenance(projectId, item.id, {
          kind,
          doneOn,
          description: description.trim(),
          doneBy: doneBy.trim(),
          reference,
        })
      ).id;
    setSavedId(id);
    if (file) await equipmentService.maintenanceFile(projectId, item.id, id, file);
  };
  return (
    <FormDialog
      open
      title={t('add')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={() => (savedId ? onSaved() : onClose())}
      onSubmit={() => {
        if (
          description.trim().length < EQUIPMENT_LIMITS.maintenanceTextMin ||
          doneBy.trim().length < EQUIPMENT_LIMITS.ownerMin ||
          !doneOn
        ) {
          setError(t('incomplete'));
          return;
        }
        run(save(), onSaved);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-kind`} label={t('kindLabel')}>
          <Select
            id={`${ids}-kind`}
            value={kind}
            onChange={(e) => setKind(e.target.value as EquipmentMaintenanceKind)}
          >
            {EQUIPMENT_MAINTENANCE_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kind.${k}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={`${ids}-date`} label={t('doneOn')} required>
          <Input
            id={`${ids}-date`}
            type="date"
            dir="ltr"
            min={addIsoDays(today, -EQUIPMENT_LIMITS.maintenanceBackDays)}
            max={today}
            value={doneOn}
            onChange={(e) => setDoneOn(e.target.value)}
          />
        </FormField>
      </div>
      <FormField id={`${ids}-text`} label={t('description')} required>
        <Textarea
          id={`${ids}-text`}
          value={description}
          maxLength={EQUIPMENT_LIMITS.maintenanceTextMax}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-by`} label={t('doneBy')} required>
        <Input
          id={`${ids}-by`}
          value={doneBy}
          maxLength={EQUIPMENT_LIMITS.ownerMax}
          onChange={(e) => setDoneBy(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-ref`} label={t('reference')}>
        <Input
          id={`${ids}-ref`}
          dir="ltr"
          value={reference}
          maxLength={EQUIPMENT_LIMITS.referenceMax}
          onChange={(e) => setReference(e.target.value)}
        />
      </FormField>
      <PickedFile label={t('addFile')} file={file} onFile={setFile} />
    </FormDialog>
  );
}

function VoidDialog({
  page: { item, projectId },
  record,
  id,
  onClose,
  onSaved,
}: DialogProps & { record: 'certificate' | 'maintenance'; id: string }) {
  const t = useTranslations('equipment.void');
  const tc = useTranslations('common');
  const fieldId = useId();
  const { error, saving, setError, run } = useSave();
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      open
      tone="danger"
      title={t(record)}
      error={error}
      saving={saving}
      submitLabel={t('submit')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim().length < EQUIPMENT_LIMITS.reasonMin) {
          setError(t('missing'));
          return;
        }
        run(
          record === 'certificate'
            ? equipmentService.voidCertificate(projectId, item.id, id, reason.trim())
            : equipmentService.voidMaintenance(projectId, item.id, id, reason.trim()),
          onSaved,
        );
      }}
    >
      <p>{t('meaning')}</p>
      <FormField id={fieldId} label={t('reason')} required>
        <Textarea
          id={fieldId}
          value={reason}
          maxLength={EQUIPMENT_LIMITS.reasonMax}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function Inspections({ projectId, id }: { projectId: string | null; id: string }) {
  const t = useTranslations('equipment.inspections');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const { calendarDate } = useDateFormat();
  const [rows, setRows] = useState<EquipmentInspectionDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    equipmentService
      .inspections(projectId, id)
      .then(setRows, (failure: unknown) => setError(errorMessage(failure)));
  }, [projectId, id, errorMessage]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <p className="text-muted-foreground">{t('none')}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-1 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            {row.href ? (
              <Link href={row.href} className="font-semibold text-primary underline">
                {row.reference ? <bdi dir="ltr">{row.reference}</bdi> : t('open')}
              </Link>
            ) : (
              <bdi dir="ltr" className="font-semibold">
                {row.projectCode}
              </bdi>
            )}
            {row.status ? <InspectionStatusChip status={row.status} /> : null}
            {row.verdict ? <VerdictText verdict={row.verdict} /> : null}
          </div>
          <span>{pick({ en: row.templateNameEn, ar: row.templateNameAr })}</span>
          <span className="text-sm text-muted-foreground">
            {row.date ? calendarDate(row.date) : null}
            {row.inspectorName ? (
              <>
                {' · '}
                <bdi>{row.inspectorName}</bdi>
              </>
            ) : null}
            {row.findingCount ? ` · ${t('findings', { count: row.findingCount })}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

function History({ projectId, id }: { projectId: string | null; id: string }) {
  const t = useTranslations('equipment.history');
  const errorMessage = useErrorMessage();
  const [group, setGroup] = useState<EquipmentHistoryGroup | ''>('');
  const [page, setPage] = useState<TimelinePageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const state = { gone: false };
    equipmentService.history(projectId, id, group, null).then(
      (next) => {
        if (!state.gone) setPage(next);
      },
      (failure: unknown) => {
        if (!state.gone) setError(errorMessage(failure));
      },
    );
    return () => {
      state.gone = true;
    };
  }, [projectId, id, group, errorMessage]);
  return (
    <div className="flex flex-col gap-4">
      <Select
        aria-label={t('show')}
        value={group}
        onChange={(e) => {
          setPage(null);
          setGroup(e.target.value as EquipmentHistoryGroup | '');
        }}
      >
        <option value="">{t('all')}</option>
        {EQUIPMENT_HISTORY_GROUPS.map((g) => (
          <option key={g} value={g}>
            {t(`groups.${g}`)}
          </option>
        ))}
      </Select>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        error ? null : (
          <Spinner />
        )
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t('none')}</p>
      ) : (
        <>
          <TimelineDays items={page.items} />
          {page.nextBefore ? (
            <Button
              variant="secondary"
              onClick={() => {
                equipmentService.history(projectId, id, group, page.nextBefore).then(
                  (next) => setPage({ ...next, items: [...page.items, ...next.items] }),
                  (failure: unknown) => setError(errorMessage(failure)),
                );
              }}
            >
              {t('more')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
