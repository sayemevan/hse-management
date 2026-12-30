'use client';

import {
  TOOLBOX_TALK_CATEGORIES,
  TOOLBOX_TALK_LIMITS,
  type ToolboxTalkCategory,
  type ToolboxTalkTopicDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { useTalkText } from './toolbox-talk-ui';
import { toolboxTalkTopicsService } from './toolbox-talks.service';

/** US-086 (O-234, O-235): the topic library — seeded topics, own topics, retire. */
export function ToolboxTalkTopicsScreen() {
  const t = useTranslations('toolboxTalks.topics');
  const tt = useTranslations('toolboxTalks');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const text = useTalkText();
  const [topics, setTopics] = useState<ToolboxTalkTopicDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ToolboxTalkTopicDto | 'new' | null>(null);

  const load = () => {
    toolboxTalkTopicsService.list().then(setTopics, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  };
  useEffect(load, [errorMessage]);

  const toggle = (topic: ToolboxTalkTopicDto) => {
    toolboxTalkTopicsService.setStatus(topic.id, topic.status === 'active' ? 'retired' : 'active').then(load, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {!readOnly ? (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t('intro')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!topics ? (
        <Spinner />
      ) : (
        <ul className="flex flex-col gap-2">
          {topics.map((topic) => (
            <li key={topic.id} className="flex flex-col gap-2 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <span className="font-medium">{text(topic.title)}</span>
                <span className="text-sm text-muted-foreground">
                  {tt(`category.${topic.category}`)} · {t('points', { count: topic.keyPoints.length })} ·{' '}
                  {t('used', { count: topic.talkCount })}
                  {topic.status === 'retired' ? ` · ${t('retired')}` : ''}
                </span>
              </div>
              {!readOnly ? (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(topic)}>
                    {t('edit')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggle(topic)}>
                    {topic.status === 'active' ? t('retire') : t('reactivate')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <TopicDialog
          topic={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function TopicDialog({
  topic,
  onClose,
  onSaved,
}: {
  topic: ToolboxTalkTopicDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('toolboxTalks.topics');
  const tt = useTranslations('toolboxTalks');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const ids = useId();
  const [titleEn, setTitleEn] = useState(topic?.title.en ?? '');
  const [titleAr, setTitleAr] = useState(topic?.title.ar ?? '');
  const [pointsEn, setPointsEn] = useState((topic?.keyPoints ?? []).map((p) => p.en ?? '').join('\n'));
  const [pointsAr, setPointsAr] = useState((topic?.keyPoints ?? []).map((p) => p.ar ?? '').join('\n'));
  const [category, setCategory] = useState<ToolboxTalkCategory>(topic?.category ?? 'general');
  const [duration, setDuration] = useState(String(topic?.durationMinutes ?? TOOLBOX_TALK_LIMITS.topicDurationDefault));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = () => {
    const en = pointsEn.split('\n').map((p) => p.trim());
    const ar = pointsAr.split('\n').map((p) => p.trim());
    const keyPoints = Array.from({ length: Math.max(en.length, ar.length) }, (_, i) => ({
      en: en[i] || null,
      ar: ar[i] || null,
    })).filter((p) => p.en || p.ar);
    if (!(titleEn.trim() || titleAr.trim()) || keyPoints.length === 0) {
      setError(t('missing'));
      return;
    }
    const body = {
      title: { en: titleEn.trim() || null, ar: titleAr.trim() || null },
      keyPoints,
      category,
      durationMinutes: Number(duration) || null,
    };
    setSaving(true);
    (topic ? toolboxTalkTopicsService.update(topic.id, body) : toolboxTalkTopicsService.create(body))
      .then(async (saved) => {
        if (file) await toolboxTalkTopicsService.setFile(saved.id, file);
        onSaved();
      })
      .catch((failure: unknown) => {
        setError(errorMessage(failure));
      })
      .finally(() => {
        setSaving(false);
      });
  };

  return (
    <FormDialog
      open
      title={topic ? t('edit') : t('new')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormField id={`${ids}-en`} label={t('titleEn')}>
        <Input id={`${ids}-en`} dir="ltr" value={titleEn} maxLength={TOOLBOX_TALK_LIMITS.titleMax} onChange={(e) => setTitleEn(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('titleAr')}>
        <Input id={`${ids}-ar`} dir="rtl" value={titleAr} maxLength={TOOLBOX_TALK_LIMITS.titleMax} onChange={(e) => setTitleAr(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-pen`} label={t('pointsEn')} hint={t('pointsHint')}>
        <Textarea id={`${ids}-pen`} dir="ltr" rows={4} value={pointsEn} onChange={(e) => setPointsEn(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-par`} label={t('pointsAr')} hint={t('pointsHint')}>
        <Textarea id={`${ids}-par`} dir="rtl" rows={4} value={pointsAr} onChange={(e) => setPointsAr(e.target.value)} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-cat`} label={t('category')}>
          <Select id={`${ids}-cat`} value={category} onChange={(e) => setCategory(e.target.value as ToolboxTalkCategory)}>
            {TOOLBOX_TALK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {tt(`category.${c}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={`${ids}-dur`} label={t('duration')}>
          <Input id={`${ids}-dur`} type="number" dir="ltr" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </FormField>
      </div>
      <FormField id={`${ids}-file`} label={t('referenceFile')} hint={topic?.referenceFile?.fileName}>
        <Input id={`${ids}-file`} type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </FormField>
    </FormDialog>
  );
}
