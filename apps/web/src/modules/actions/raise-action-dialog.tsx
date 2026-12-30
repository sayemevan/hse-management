'use client';

import { ACTION_PRIORITIES, type ActionPriority, addIsoDays, type RecordActionRequest } from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';

import { useSave } from '../app/use-save';
import { PersonSelect } from './person-select';

/** T-57: an action raised from a waste record, a drill or a response log. */
export function RaiseActionDialog<T>({
  projectId,
  suggestion = '',
  send,
  onClose,
  onRaised,
}: {
  projectId: string;
  suggestion?: string;
  send: (body: RecordActionRequest) => Promise<T>;
  onClose: () => void;
  onRaised: (value: T) => void;
}) {
  const t = useTranslations('actions.raise');
  const tp = useTranslations('actions.priority');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [title, setTitle] = useState(suggestion.slice(0, 150));
  const [description, setDescription] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(() => addIsoDays(todayIso(), 7));
  const [priority, setPriority] = useState<ActionPriority>('medium');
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
        run(send({ title: title.trim(), description, ownerId: owner, dueOn: due, priority }), onRaised);
      }}
    >
      <FormField id={`${ids}-title`} label={t('what')} required>
        <Input id={`${ids}-title`} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-description`} label={t('details')}>
        <Textarea
          id={`${ids}-description`}
          rows={3}
          value={description}
          maxLength={4000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-owner`} label={t('owner')} required>
        <PersonSelect id={`${ids}-owner`} projectId={projectId} value={owner} onChange={(id) => setOwner(id)} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${ids}-due`} label={t('due')} required>
          <Input id={`${ids}-due`} type="date" dir="ltr" value={due} onChange={(e) => setDue(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-priority`} label={t('priority')}>
          <Select
            id={`${ids}-priority`}
            value={priority}
            onChange={(e) => setPriority(e.target.value as ActionPriority)}
          >
            {ACTION_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {tp(p)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
    </FormDialog>
  );
}
