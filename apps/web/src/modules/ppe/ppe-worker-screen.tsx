'use client';

import {
  PPE_LIMITS,
  PPE_REPLACE_REASONS,
  PPE_RETURN_CONDITIONS,
  type PpeIssueDto,
  type PpeReplaceReason,
  type PpeReturnCondition,
  type PpeWorkerPageDto,
} from '@hse/shared';
import { AlertTriangle, Plus } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { SignatureImage, SignaturePad } from '@/modules/signatures/signature-pad';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';

import { IssueLine } from './ppe-ui';
import { ppeService } from './ppe.service';
import { IssueDialog } from './project-ppe-screen';

type Dialog =
  | { kind: 'issue' }
  | { kind: 'return'; issue: PpeIssueDto }
  | { kind: 'replace'; issue: PpeIssueDto }
  | { kind: 'void'; issue: PpeIssueDto }
  | { kind: 'receipt'; issue: PpeIssueDto };

/** US-093: one worker's PPE on this project — current items with their chains, and history. */
export function PpeWorkerScreen() {
  const t = useTranslations('ppe.worker');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const { memberId } = useParams<{ memberId: string }>();
  const [page, setPage] = useState<PpeWorkerPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useCallback(() => {
    ppeService.worker(project.id, memberId).then(setPage, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [project.id, memberId, errorMessage]);
  useEffect(load, [load]);

  if (!page) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const accepting = ['mobilization', 'active'].includes(project.status) && !readOnly;
  const open = ['mobilization', 'active', 'on_hold'].includes(project.status) && !readOnly;
  const canIssue = page.access.issue && accepting && page.member.operational;
  const canClose = page.access.issue && open;
  const done = () => {
    setDialog(null);
    load();
  };
  const current = page.chains.filter((c) => c.current.status === 'issued');

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/projects/${project.id}/ppe?view=workers`} className="text-sm text-primary hover:underline">
        {t('back')}
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">
            <bdi>{page.member.name}</bdi>
            {page.member.employeeId ? (
              <bdi dir="ltr" className="ms-2 font-mono text-sm text-muted-foreground">
                {page.member.employeeId}
              </bdi>
            ) : null}
          </h2>
          {page.member.employer ? (
            <p className="text-sm text-muted-foreground">
              <bdi>{page.member.employer}</bdi>
            </p>
          ) : null}
        </div>
        {canIssue ? (
          <Button onClick={() => setDialog({ kind: 'issue' })}>
            <Plus aria-hidden className="size-5" />
            {t('issue')}
          </Button>
        ) : null}
      </div>
      {!page.member.operational && current.length > 0 ? (
        <Alert tone="warning">{t('leaving', { count: current.length })}</Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Card className="flex flex-col gap-3 p-4">
        <h3 className="font-semibold">{t('current')}</h3>
        {current.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {current.map((chain) => (
              <li key={chain.current.id} className="flex flex-col gap-2 py-3">
                <IssueLine issue={chain.current}>
                  {chain.current.receiptMethod === 'signed' ? (
                    <SignatureImage alt={t('receipt')} load={() => ppeService.receiptImage(project.id, chain.current.id)} />
                  ) : chain.current.receiptMethod === 'verbal' ? (
                    <span className="text-xs text-muted-foreground">{t('verbal')}</span>
                  ) : canClose ? (
                    <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: 'receipt', issue: chain.current })}>
                      {t('takeReceipt')}
                    </Button>
                  ) : null}
                </IssueLine>
                {chain.recentReplacements >= 3 ? (
                  <span className="inline-flex items-center gap-1 text-xs text-warning-foreground">
                    <AlertTriangle aria-hidden className="size-3.5" />
                    {t('frequent', { count: chain.recentReplacements })}
                  </span>
                ) : null}
                {chain.history.length > 0 ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">{t('chain', { count: chain.history.length })}</summary>
                    <ul className="mt-2 flex flex-col gap-2 border-s border-border ps-3">
                      {chain.history.map((old) => (
                        <li key={old.id}>
                          <IssueLine issue={old} />
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {canClose ? (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'return', issue: chain.current })}>
                      {t('return')}
                    </Button>
                    {accepting ? (
                      <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'replace', issue: chain.current })}>
                        {t('replace')}
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: 'void', issue: chain.current })}>
                      {t('void')}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="flex flex-col gap-3 p-4">
        <h3 className="font-semibold">{t('history')}</h3>
        {page.closed.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noHistory')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {page.closed.map((issue) => (
              <li key={issue.id} className="py-3">
                <IssueLine issue={issue} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      {dialog?.kind === 'issue' ? <IssueDialog memberId={memberId} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === 'return' ? <ReturnDialog issue={dialog.issue} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === 'replace' ? <ReplaceDialog issue={dialog.issue} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === 'void' ? <VoidDialog issue={dialog.issue} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === 'receipt' ? <ReceiptDialog issue={dialog.issue} onClose={() => setDialog(null)} onDone={done} /> : null}
    </div>
  );
}

function useSubmit(onDone: () => void) {
  const errorMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = (call: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    call()
      .then(onDone, (failure: unknown) => {
        setError(errorMessage(failure));
      })
      .finally(() => {
        setSaving(false);
      });
  };
  return { error, setError, saving, submit };
}

function ReturnDialog({ issue, onClose, onDone }: { issue: PpeIssueDto; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('ppe.worker');
  const ti = useTranslations('ppe.issue');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const ids = useId();
  const { error, saving, submit } = useSubmit(onDone);
  const [condition, setCondition] = useState<PpeReturnCondition>(issue.reusable ? 'reusable' : 'damaged');
  const [date, setDate] = useState(todayIso);
  const [quantity, setQuantity] = useState(String(issue.quantity));
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      open
      title={t('returnTitle')}
      error={error}
      saving={saving}
      submitLabel={t('return')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        submit(() =>
          ppeService.returnIssue(project.id, issue.id, {
            version: issue.version,
            condition,
            returnedOn: date,
            quantity: Number(quantity) < issue.quantity ? Number(quantity) : undefined,
            reason: reason.trim() || null,
          }),
        );
      }}
    >
      <IssueLine issue={issue} />
      <FormField id={`${ids}-c`} label={t('condition')} hint={condition === 'reusable' ? t('backToStock') : undefined}>
        <Select id={`${ids}-c`} value={condition} onChange={(e) => setCondition(e.target.value as PpeReturnCondition)}>
          {PPE_RETURN_CONDITIONS.filter((c) => c !== 'reusable' || issue.reusable).map((c) => (
            <option key={c} value={c}>
              {ti(`condition.${c}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-d`} label={t('date')} required>
          <Input id={`${ids}-d`} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        {issue.quantity > 1 ? (
          <FormField id={`${ids}-q`} label={t('quantity')}>
            <Input id={`${ids}-q`} type="number" dir="ltr" min={1} max={issue.quantity} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </FormField>
        ) : null}
      </div>
      {condition === 'lost' ? (
        <FormField id={`${ids}-r`} label={t('reason')}>
          <Input id={`${ids}-r`} value={reason} maxLength={PPE_LIMITS.reasonMax} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      ) : null}
    </FormDialog>
  );
}

function ReplaceDialog({ issue, onClose, onDone }: { issue: PpeIssueDto; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('ppe.worker');
  const ti = useTranslations('ppe.issue');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const ids = useId();
  const { error, saving, submit } = useSubmit(onDone);
  const [reason, setReason] = useState<PpeReplaceReason>('expired');
  const [note, setNote] = useState('');
  const [size, setSize] = useState(issue.size);
  const [returnOld, setReturnOld] = useState(false);
  return (
    <FormDialog
      open
      title={t('replaceTitle')}
      error={error}
      saving={saving}
      submitLabel={t('replace')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        submit(() =>
          ppeService.replace(project.id, issue.id, {
            version: issue.version,
            reason,
            note: note.trim() || null,
            returnOldToStock: issue.reusable && returnOld,
            new: { size },
          }),
        );
      }}
    >
      <IssueLine issue={issue} />
      <FormField id={`${ids}-r`} label={t('reason')}>
        <Select id={`${ids}-r`} value={reason} onChange={(e) => setReason(e.target.value as PpeReplaceReason)}>
          {PPE_REPLACE_REASONS.map((r) => (
            <option key={r} value={r}>
              {ti(`reason.${r}`)}
            </option>
          ))}
        </Select>
      </FormField>
      {reason === 'other' || reason === 'wrong_size' ? (
        <FormField id={`${ids}-n`} label={t('note')} required={reason === 'other'}>
          <Input id={`${ids}-n`} value={note} maxLength={PPE_LIMITS.otherReasonMax} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      ) : null}
      <FormField id={`${ids}-s`} label={t('newSize')}>
        <Input id={`${ids}-s`} dir="ltr" value={size} onChange={(e) => setSize(e.target.value)} />
      </FormField>
      {issue.reusable && reason === 'wrong_size' ? (
        <Checkbox id={`${ids}-ret`} label={t('returnOld')} checked={returnOld} onChange={(e) => setReturnOld(e.target.checked)} />
      ) : null}
    </FormDialog>
  );
}

function VoidDialog({ issue, onClose, onDone }: { issue: PpeIssueDto; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('ppe.worker');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const ids = useId();
  const { error, saving, submit } = useSubmit(onDone);
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      open
      tone="danger"
      title={t('voidTitle')}
      error={error}
      saving={saving}
      submitLabel={t('void')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        submit(() => ppeService.voidIssue(project.id, issue.id, issue.version, reason.trim()));
      }}
    >
      <IssueLine issue={issue} />
      <p className="text-sm text-muted-foreground">{t('voidNote')}</p>
      <FormField id={`${ids}-r`} label={t('reason')} required>
        <Input id={`${ids}-r`} value={reason} maxLength={PPE_LIMITS.reasonMax} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

function ReceiptDialog({ issue, onClose, onDone }: { issue: PpeIssueDto; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('ppe.worker');
  const tc = useTranslations('common');
  const { project } = useCurrentProject();
  const { error, setError, saving, submit } = useSubmit(onDone);
  const [png, setPng] = useState<Blob | null>(null);
  return (
    <FormDialog
      open
      title={t('takeReceipt')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!png) {
          setError(t('signFirst'));
          return;
        }
        submit(() => ppeService.receipt(project.id, issue.id, png));
      }}
    >
      <IssueLine issue={issue} />
      <SignaturePad label={t('workerSigns', { name: issue.workerName })} onChange={setPng} />
    </FormDialog>
  );
}
