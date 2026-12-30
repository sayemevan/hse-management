'use client';

import {
  PPE_LIMITS,
  PPE_WRITE_OFF_REASONS,
  type PpeAccessDto,
  type PpeCountsDto,
  type PpeExpiryState,
  type PpeIssuePageDto,
  type PpeItemDto,
  type PpeMovementDto,
  type PpeStockDto,
  type PpeWorkerRowDto,
  type PpeWriteOffReason,
} from '@hse/shared';
import { AlertTriangle, PackagePlus, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { SignaturePad } from '@/modules/signatures/signature-pad';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { IssueLine, usePpeName } from './ppe-ui';
import { type PpeWorkerOption, ppeService } from './ppe.service';

const VIEWS = ['stock', 'issued', 'workers'] as const;
type View = (typeof VIEWS)[number];

type StockDialog =
  | { kind: 'receive' }
  | { kind: 'adjust'; stock: PpeStockDto }
  | { kind: 'writeOff'; stock: PpeStockDto }
  | { kind: 'threshold'; stock: PpeStockDto }
  | { kind: 'movements'; stock: PpeStockDto }
  | { kind: 'issue' };

/** PLT-38 (O-260): the project's PPE tab — Stock, Issued and By worker. */
export function ProjectPpeScreen() {
  const t = useTranslations('ppe.project');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const params = useSearchParams();
  const router = useRouter();
  const asked = params.get('view');
  const view: View = VIEWS.includes(asked as View) ? (asked as View) : 'issued';
  const [access, setAccess] = useState<PpeAccessDto | null>(null);
  const [counts, setCounts] = useState<PpeCountsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<StockDialog | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => {
    setTick((n) => n + 1);
  }, []);
  const accepting = ['mobilization', 'active'].includes(project.status) && !readOnly;
  const open = ['mobilization', 'active', 'on_hold'].includes(project.status) && !readOnly;

  useEffect(() => {
    ppeService.access(project.id).then(setAccess, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [project.id, errorMessage]);
  useEffect(() => {
    if (!access?.view) return;
    ppeService.counts(project.id).then(setCounts, () => undefined);
  }, [project.id, access, tick]);

  if (!access) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  if (!access.view) return <p className="text-muted-foreground">{t('noAccess')}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        <div className="flex flex-wrap gap-2">
          {access.stock && accepting ? (
            <Button variant="secondary" onClick={() => setDialog({ kind: 'receive' })}>
              <PackagePlus aria-hidden className="size-5" />
              {t('receive')}
            </Button>
          ) : null}
          {access.issue && accepting ? (
            <Button onClick={() => setDialog({ kind: 'issue' })}>
              <Plus aria-hidden className="size-5" />
              {t('issue')}
            </Button>
          ) : null}
        </div>
      </div>
      {counts ? (
        <ul className="flex flex-wrap gap-2 text-sm">
          {(['inUse', 'expiringSoon', 'expired', 'lowStock'] as const).map((key) => (
            <li key={key} className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1">
              {key === 'expired' || key === 'lowStock' ? <AlertTriangle aria-hidden className="size-4" /> : null}
              {t(`counts.${key}`)}
              <span className="font-semibold tabular-nums">{counts[key]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="inline-flex w-fit rounded-lg border border-border" role="tablist">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => {
              router.replace(`/projects/${project.id}/ppe?view=${v}`);
            }}
            className={cn(
              'min-h-10 px-4 text-sm font-medium first:rounded-s-lg last:rounded-e-lg',
              view === v ? 'bg-primary text-white' : 'hover:bg-muted',
            )}
          >
            {t(`views.${v}`)}
          </button>
        ))}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {view === 'stock' ? (
        <StockView key={tick} canStock={access.stock && open} onDialog={setDialog} />
      ) : view === 'issued' ? (
        <IssuedView key={tick} initialFilter={params.get('filter')} />
      ) : (
        <WorkersView key={tick} />
      )}
      {dialog?.kind === 'receive' ? <ReceiveDialog onClose={() => setDialog(null)} onDone={() => { setDialog(null); refresh(); }} /> : null}
      {dialog?.kind === 'adjust' || dialog?.kind === 'writeOff' || dialog?.kind === 'threshold' ? (
        <StockChangeDialog kind={dialog.kind} stock={dialog.stock} onClose={() => setDialog(null)} onDone={() => { setDialog(null); refresh(); }} />
      ) : null}
      {dialog?.kind === 'movements' ? <MovementsDialog stock={dialog.stock} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'issue' ? <IssueDialog onClose={() => setDialog(null)} onDone={() => { setDialog(null); refresh(); }} /> : null}
    </div>
  );
}

function StockView({ canStock, onDialog }: { canStock: boolean; onDialog: (d: StockDialog) => void }) {
  const t = useTranslations('ppe.stock');
  const name = usePpeName();
  const { project } = useCurrentProject();
  const [rows, setRows] = useState<PpeStockDto[] | null>(null);
  useEffect(() => {
    ppeService.stock(project.id).then(setRows, () => {
      setRows([]);
    });
  }, [project.id]);
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <p className="text-muted-foreground">{t('empty')}</p>;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">
              {name(row)}
              {row.size ? (
                <bdi dir="ltr" className="ms-2 text-sm text-muted-foreground">
                  {row.size}
                </bdi>
              ) : null}
            </span>
            <span className="text-sm">
              {t('onHand', { count: row.onHand })}
              {row.threshold > 0 ? ` · ${t('threshold', { count: row.threshold })}` : ''}
            </span>
            {row.low ? (
              <span className="inline-flex items-center gap-1 text-sm text-warning-foreground">
                <AlertTriangle aria-hidden className="size-4" />
                {t('low')}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => onDialog({ kind: 'movements', stock: row })}>
              {t('movements')}
            </Button>
            {canStock ? (
              <>
                <Button variant="secondary" size="sm" onClick={() => onDialog({ kind: 'adjust', stock: row })}>
                  {t('adjust')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onDialog({ kind: 'writeOff', stock: row })}>
                  {t('writeOff')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onDialog({ kind: 'threshold', stock: row })}>
                  {t('setThreshold')}
                </Button>
              </>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function IssuedView({ initialFilter }: { initialFilter: string | null }) {
  const t = useTranslations('ppe.issued');
  const { project } = useCurrentProject();
  const [state, setState] = useState<PpeExpiryState | ''>(
    initialFilter === 'expired' || initialFilter === 'expiring' ? initialFilter : '',
  );
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<PpeIssuePageDto | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      ppeService.issues(project.id, { state, search: search.trim(), status: 'issued', limit: 50 }).then(setPage, () => undefined);
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [project.id, state, search]);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input aria-label={t('search')} placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select aria-label={t('state')} value={state} onChange={(e) => setState(e.target.value as PpeExpiryState | '')}>
          <option value="">{t('anyState')}</option>
          <option value="in_use">{t('states.in_use')}</option>
          <option value="expiring">{t('states.expiring')}</option>
          <option value="expired">{t('states.expired')}</option>
        </Select>
      </div>
      {!page ? (
        <Spinner />
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {page.items.map((issue) => (
            <li key={issue.id} className="flex flex-col gap-1 p-4">
              <Link href={`/projects/${project.id}/ppe/workers/${issue.workforceMemberId}`} className="font-medium text-primary hover:underline">
                <bdi>{issue.workerName}</bdi>
                {issue.employeeId ? (
                  <bdi dir="ltr" className="ms-2 font-mono text-xs text-muted-foreground">
                    {issue.employeeId}
                  </bdi>
                ) : null}
              </Link>
              <IssueLine issue={issue} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WorkersView() {
  const t = useTranslations('ppe.workers');
  const { project } = useCurrentProject();
  const [rows, setRows] = useState<PpeWorkerRowDto[] | null>(null);
  useEffect(() => {
    ppeService.workers(project.id).then(setRows, () => {
      setRows([]);
    });
  }, [project.id]);
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <p className="text-muted-foreground">{t('empty')}</p>;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
      {rows.map((row) => (
        <li key={row.workforceMemberId}>
          <Link href={`/projects/${project.id}/ppe/workers/${row.workforceMemberId}`} className="flex flex-col gap-1 p-4 hover:bg-muted">
            <span className="font-medium">
              <bdi>{row.name}</bdi>
              {row.employeeId ? (
                <bdi dir="ltr" className="ms-2 font-mono text-xs text-muted-foreground">
                  {row.employeeId}
                </bdi>
              ) : null}
            </span>
            <span className="text-sm text-muted-foreground">
              {t('current', { count: row.current })}
              {row.expired > 0 ? ` · ${t('expired', { count: row.expired })}` : ''}
              {row.expiring > 0 ? ` · ${t('expiring', { count: row.expiring })}` : ''}
            </span>
            {row.leaving ? (
              <span className="inline-flex items-center gap-1 text-sm text-warning-foreground">
                <AlertTriangle aria-hidden className="size-4" />
                {t('leaving', { count: row.current })}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function useCatalogue(projectId: string): PpeItemDto[] | null {
  const [items, setItems] = useState<PpeItemDto[] | null>(null);
  useEffect(() => {
    ppeService.catalogue(projectId).then(
      (c) => {
        setItems(c.items);
      },
      () => {
        setItems([]);
      },
    );
  }, [projectId]);
  return items;
}

function ItemSizeFields({
  items,
  itemId,
  size,
  onItem,
  onSize,
}: {
  items: PpeItemDto[];
  itemId: string;
  size: string;
  onItem: (id: string) => void;
  onSize: (size: string) => void;
}) {
  const t = useTranslations('ppe.form');
  const name = usePpeName();
  const ids = useId();
  const item = items.find((i) => i.id === itemId);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField id={`${ids}-item`} label={t('item')} required>
        <Select
          id={`${ids}-item`}
          value={itemId}
          onChange={(e) => {
            onItem(e.target.value);
            onSize('');
          }}
        >
          <option value="">—</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {name(i)}
            </option>
          ))}
        </Select>
      </FormField>
      {item && item.sizes.length > 0 ? (
        <FormField id={`${ids}-size`} label={t('size')} required>
          <Select id={`${ids}-size`} dir="ltr" value={size} onChange={(e) => onSize(e.target.value)}>
            <option value="">—</option>
            {item.sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
    </div>
  );
}

function ReceiveDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const t = useTranslations('ppe.form');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const items = useCatalogue(project.id);
  const ids = useId();
  const [itemId, setItemId] = useState('');
  const [size, setSize] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [date, setDate] = useState(todayIso);
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <FormDialog
      open
      title={t('receiveTitle')}
      error={error}
      saving={saving}
      submitLabel={t('receive')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        ppeService
          .receive(project.id, {
            itemId,
            size: size || undefined,
            quantity: Number(quantity),
            receivedOn: date,
            reference: reference.trim() || null,
          })
          .then(async (result) => {
            if (file) await ppeService.receiptFile(project.id, result.movementId, file);
            onDone();
          })
          .catch((failure: unknown) => {
            setError(errorMessage(failure));
          })
          .finally(() => {
            setSaving(false);
          });
      }}
    >
      {!items ? <Spinner /> : <ItemSizeFields items={items} itemId={itemId} size={size} onItem={setItemId} onSize={setSize} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-q`} label={t('quantity')} required>
          <Input id={`${ids}-q`} type="number" dir="ltr" min={1} max={PPE_LIMITS.receiptQuantityMax} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-d`} label={t('date')} required>
          <Input id={`${ids}-d`} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
      </div>
      <FormField id={`${ids}-r`} label={t('reference')}>
        <Input id={`${ids}-r`} dir="ltr" value={reference} maxLength={PPE_LIMITS.referenceMax} onChange={(e) => setReference(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-f`} label={t('deliveryNote')}>
        <Input id={`${ids}-f`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </FormField>
    </FormDialog>
  );
}

function StockChangeDialog({
  kind,
  stock,
  onClose,
  onDone,
}: {
  kind: 'adjust' | 'writeOff' | 'threshold';
  stock: PpeStockDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('ppe.form');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const name = usePpeName();
  const ids = useId();
  const [quantity, setQuantity] = useState(kind === 'threshold' ? String(stock.threshold) : '');
  const [reason, setReason] = useState('');
  const [writeOffReason, setWriteOffReason] = useState<PpeWriteOffReason>('damaged');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = () => {
    const value = Number(quantity);
    setSaving(true);
    const call =
      kind === 'threshold'
        ? ppeService.threshold(project.id, stock.id, value)
        : kind === 'adjust'
          ? ppeService.adjust(project.id, { stockId: stock.id, quantity: value, reason: reason.trim() })
          : ppeService.writeOff(project.id, { stockId: stock.id, quantity: value, reason: writeOffReason, note: reason.trim() || null });
    call
      .then(onDone, (failure: unknown) => {
        setError(errorMessage(failure));
      })
      .finally(() => {
        setSaving(false);
      });
  };
  return (
    <FormDialog
      open
      title={t(`${kind}Title`, { item: name(stock), size: stock.size })}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      <p className="text-sm text-muted-foreground">{t('onHandNow', { count: stock.onHand })}</p>
      <FormField id={`${ids}-q`} label={kind === 'adjust' ? t('change') : kind === 'threshold' ? t('threshold') : t('quantity')} hint={kind === 'adjust' ? t('changeHint') : undefined} required>
        <Input id={`${ids}-q`} type="number" dir="ltr" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </FormField>
      {kind === 'writeOff' ? (
        <FormField id={`${ids}-wr`} label={t('reason')} required>
          <Select id={`${ids}-wr`} value={writeOffReason} onChange={(e) => setWriteOffReason(e.target.value as PpeWriteOffReason)}>
            {PPE_WRITE_OFF_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`writeOffReason.${r}`)}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      {kind !== 'threshold' ? (
        <FormField id={`${ids}-r`} label={kind === 'adjust' ? t('reason') : t('note')} required={kind === 'adjust'}>
          <Input id={`${ids}-r`} value={reason} maxLength={PPE_LIMITS.reasonMax} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      ) : null}
    </FormDialog>
  );
}

function MovementsDialog({ stock, onClose }: { stock: PpeStockDto; onClose: () => void }) {
  const t = useTranslations('ppe.stock');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const name = usePpeName();
  const { calendarDate } = useDateFormat();
  const [rows, setRows] = useState<PpeMovementDto[] | null>(null);
  useEffect(() => {
    ppeService.movements(project.id, stock.id).then(setRows, () => {
      setRows([]);
    });
  }, [project.id, stock.id]);
  return (
    <FormDialog open title={`${name(stock)} ${stock.size}`} submitLabel={tc('cancel')} cancelLabel={tc('cancel')} onClose={onClose} onSubmit={onClose}>
      {!rows ? (
        <Spinner />
      ) : (
        <ul className="flex flex-col divide-y divide-border text-sm">
          {rows.map((m) => (
            <li key={m.id} className="flex justify-between gap-2 py-2">
              <span>
                {t(`kind.${m.kind}`)}
                {m.workerName ? (
                  <>
                    {' · '}
                    <bdi>{m.workerName}</bdi>
                  </>
                ) : null}
                {m.reason || m.reference ? (
                  <span className="block text-xs text-muted-foreground">
                    <bdi>{[m.reference, m.reason].filter(Boolean).join(' · ')}</bdi>
                  </span>
                ) : null}
              </span>
              <span className="text-end">
                <bdi dir="ltr" className="font-semibold tabular-nums">
                  {m.quantity > 0 ? `+${String(m.quantity)}` : m.quantity}
                </bdi>
                <span className="block text-xs text-muted-foreground">{calendarDate(m.occurredOn)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}

interface Line {
  itemId: string;
  size: string;
  quantity: string;
}

/** US-092: one worker, up to ten items; or one item to many workers (bulk, O-254). */
export function IssueDialog({
  onClose,
  onDone,
  memberId,
}: {
  onClose: () => void;
  onDone: () => void;
  memberId?: string;
}) {
  const t = useTranslations('ppe.form');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { project } = useCurrentProject();
  const items = useCatalogue(project.id);
  const ids = useId();
  const [bulk, setBulk] = useState(false);
  const [date, setDate] = useState(todayIso);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<PpeWorkerOption[] | null>(null);
  const [workers, setWorkers] = useState<string[]>(memberId ? [memberId] : []);
  const [lines, setLines] = useState<Line[]>([{ itemId: '', size: '', quantity: '1' }]);
  const [receipt, setReceipt] = useState<'none' | 'verbal' | 'signed'>('none');
  const [png, setPng] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (memberId) return;
    const timer = window.setTimeout(() => {
      ppeService.workerOptions(project.id, date, search.trim()).then(setOptions, () => {
        setOptions([]);
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [project.id, date, search, memberId]);

  const submit = () => {
    if (workers.length === 0 || lines.some((l) => !l.itemId)) {
      setError(t('issueMissing'));
      return;
    }
    if (receipt === 'signed' && !png) {
      setError(t('signFirst'));
      return;
    }
    setSaving(true);
    const first = lines[0] ?? { itemId: '', size: '', quantity: '1' };
    const body = bulk
      ? { bulk: { itemId: first.itemId, size: first.size || undefined, issuedOn: date, workforceMemberIds: workers } }
      : {
          workforceMemberId: workers[0] ?? '',
          issuedOn: date,
          receipt: receipt === 'verbal' ? ('verbal' as const) : null,
          items: lines.map((l) => ({ itemId: l.itemId, size: l.size || undefined, quantity: Number(l.quantity) || 1 })),
        };
    ppeService
      .issue(project.id, body)
      .then(async (result) => {
        if (!bulk && receipt === 'signed' && png) {
          for (const issued of result.issues) await ppeService.receipt(project.id, issued.id, png);
        }
        onDone();
      })
      .catch((failure: unknown) => {
        setError(errorMessage(failure));
      })
      .finally(() => {
        setSaving(false);
      });
  };

  return (
    <FormDialog open title={t('issueTitle')} error={error} saving={saving} submitLabel={t('issue')} cancelLabel={tc('cancel')} onClose={onClose} onSubmit={submit}>
      {!memberId ? (
        <div className="inline-flex rounded-lg border border-border" role="group" aria-label={t('mode')}>
          {([false, true] as const).map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={bulk === value}
              onClick={() => {
                setBulk(value);
                setWorkers([]);
                setLines(lines.slice(0, 1));
              }}
              className={cn('min-h-10 flex-1 px-3 text-sm font-medium first:rounded-s-lg last:rounded-e-lg', bulk === value ? 'bg-primary text-white' : 'hover:bg-muted')}
            >
              {value ? t('bulk') : t('single')}
            </button>
          ))}
        </div>
      ) : null}
      <FormField id={`${ids}-date`} label={t('date')} required>
        <Input id={`${ids}-date`} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
      </FormField>
      {!memberId ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">{bulk ? t('workers') : t('worker')}</legend>
          <Input aria-label={t('searchWorkers')} placeholder={t('searchWorkers')} value={search} onChange={(e) => setSearch(e.target.value)} />
          {!options ? (
            <Spinner />
          ) : (
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {options.map((o) => {
                const picked = workers.includes(o.id);
                const blocked = o.status !== 'active' || !o.assigned;
                return (
                  <li key={o.id}>
                    <label className={cn('flex cursor-pointer items-start gap-2 rounded-lg border p-2', picked ? 'border-primary bg-primary/5' : 'border-border', blocked && 'opacity-60')}>
                      <input
                        type={bulk ? 'checkbox' : 'radio'}
                        name="ppe-worker"
                        disabled={blocked}
                        checked={picked}
                        onChange={(e) => {
                          setWorkers(bulk ? (e.target.checked ? [...workers, o.id] : workers.filter((w) => w !== o.id)) : [o.id]);
                        }}
                      />
                      <span className="flex flex-col">
                        <span>
                          <bdi>{o.name}</bdi>
                          {o.employeeId ? (
                            <bdi dir="ltr" className="ms-2 font-mono text-xs text-muted-foreground">
                              {o.employeeId}
                            </bdi>
                          ) : null}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          <bdi>{o.employer}</bdi>
                          {o.status !== 'active' ? ` · ${t('notActive')}` : !o.assigned ? ` · ${t('notAssigned')}` : ''}
                          {o.medicalExpired ? ` · ${t('medicalExpired')}` : ''}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      ) : null}
      {!items ? (
        <Spinner />
      ) : (
        lines.map((line, index) => (
          <div key={index} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <ItemSizeFields
              items={items}
              itemId={line.itemId}
              size={line.size}
              onItem={(itemId) => setLines((all) => all.map((l, i) => (i === index ? { ...l, itemId } : l)))}
              onSize={(size) => setLines((all) => all.map((l, i) => (i === index ? { ...l, size } : l)))}
            />
            {!bulk ? (
              <FormField id={`${ids}-q-${String(index)}`} label={t('quantity')}>
                <Input
                  id={`${ids}-q-${String(index)}`}
                  type="number"
                  dir="ltr"
                  min={1}
                  max={PPE_LIMITS.issueQuantityMax}
                  value={line.quantity}
                  onChange={(e) => {
                    const quantity = e.target.value;
                    setLines((all) => all.map((l, i) => (i === index ? { ...l, quantity } : l)));
                  }}
                />
              </FormField>
            ) : null}
          </div>
        ))
      )}
      {!bulk && lines.length < PPE_LIMITS.itemsPerIssueMax ? (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={() => setLines([...lines, { itemId: '', size: '', quantity: '1' }])}>
            {t('addLine')}
          </Button>
        </div>
      ) : null}
      {!bulk ? (
        <FormField id={`${ids}-receipt`} label={t('receipt')}>
          <Select id={`${ids}-receipt`} value={receipt} onChange={(e) => setReceipt(e.target.value as typeof receipt)}>
            <option value="none">{t('receiptNone')}</option>
            <option value="signed">{t('receiptSigned')}</option>
            <option value="verbal">{t('receiptVerbal')}</option>
          </Select>
        </FormField>
      ) : null}
      {!bulk && receipt === 'signed' ? <SignaturePad label={t('workerSigns')} onChange={setPng} /> : null}
    </FormDialog>
  );
}
