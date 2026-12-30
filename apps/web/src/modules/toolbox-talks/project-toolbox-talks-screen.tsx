'use client';

import {
  TOOLBOX_TALK_FILTERS,
  TOOLBOX_TALK_LIMITS,
  type ToolboxTalkCountsDto,
  type ToolboxTalkFilter,
  type ToolboxTalkPageDto,
  type ToolboxTalkTopicDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { TalkCard, useTalkText } from './toolbox-talk-ui';
import { toolboxTalkHref, toolboxTalksService } from './toolbox-talks.service';

const COUNT_OF: Record<ToolboxTalkFilter, keyof ToolboxTalkCountsDto> = {
  today: 'today',
  in_progress: 'inProgress',
  awaiting_signatures: 'awaitingSignatures',
  completed_week: 'completedWeek',
  draft: 'draft',
};

/** PLT-37: the project's Toolbox talks tab — counts, filters and cards. */
export function ProjectToolboxTalksScreen() {
  const t = useTranslations('toolboxTalks.register');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const [filter, setFilter] = useState<ToolboxTalkFilter | null>(null);
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [all, setAll] = useState(false);
  const [page, setPage] = useState<ToolboxTalkPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const canConduct =
    project.myPermissions.includes('projects.toolbox_talks.conduct') ||
    project.myPermissions.includes('projects.toolbox_talks.manage');
  const canRun = canConduct && ['mobilization', 'active', 'on_hold'].includes(project.status) && !readOnly;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      toolboxTalksService.list(project.id, { filter, search: search.trim(), mine, all, limit: 50 }).then(
        (result) => {
          setPage(result);
          setError(null);
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      );
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [project.id, filter, search, mine, all, errorMessage]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {canRun ? (
          <Button
            onClick={() => {
              setCreating(true);
            }}
          >
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {TOOLBOX_TALK_FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={filter === name}
            onClick={() => {
              setFilter(filter === name ? null : name);
            }}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium',
              filter === name ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
            )}
          >
            {t(`filters.${name}`)}
            {page ? <span className="tabular-nums">{page.counts[COUNT_OF[name]]}</span> : null}
          </button>
        ))}
      </div>
      <Input
        aria-label={t('search')}
        placeholder={t('search')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-4">
        <Checkbox
          id="talks-mine"
          label={t('mine')}
          checked={mine}
          onChange={(e) => {
            setMine(e.target.checked);
          }}
        />
        <Checkbox
          id="talks-all"
          label={t('showAll')}
          checked={all}
          onChange={(e) => {
            setAll(e.target.checked);
          }}
        />
      </div>
      {!page ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {page.items.map((item) => (
            <TalkCard key={item.id} item={item} />
          ))}
        </ul>
      )}
      {creating ? (
        <NewTalkDialog
          projectId={project.id}
          onClose={() => {
            setCreating(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** US-086: a talk from the library or a free topic; date, time and duration. */
function NewTalkDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useTranslations('toolboxTalks.new');
  const tt = useTranslations('toolboxTalks');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const text = useTalkText();
  const ids = useId();
  const [topics, setTopics] = useState<ToolboxTalkTopicDto[] | null>(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [free, setFree] = useState(false);
  const [title, setTitle] = useState('');
  const [points, setPoints] = useState('');
  const [date, setDate] = useState(todayIso);
  const [time, setTime] = useState('07:00');
  const [duration, setDuration] = useState('15');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    toolboxTalksService.topics(projectId).then(setTopics, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [projectId, errorMessage]);

  const submit = () => {
    const header = { date, startTime: time, durationMinutes: Number(duration) || undefined };
    const keyPoints = points
      .split('\n')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => ({ en: p }));
    if (free ? title.trim().length < TOOLBOX_TALK_LIMITS.titleMin || keyPoints.length === 0 : !picked) {
      setError(t('missing'));
      return;
    }
    setSaving(true);
    toolboxTalksService
      .create(
        projectId,
        free
          ? { freeTopic: { title: { en: title.trim() }, keyPoints }, ...header }
          : { topicId: picked ?? '', ...header },
      )
      .then(
        (created) => {
          router.push(toolboxTalkHref(projectId, created.id));
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      )
      .finally(() => {
        setSaving(false);
      });
  };

  const shown = (topics ?? []).filter((topic) =>
    search.trim() ? text(topic.title).toLowerCase().includes(search.trim().toLowerCase()) : true,
  );
  return (
    <FormDialog
      open
      title={t('title')}
      error={error}
      saving={saving}
      submitLabel={t('create')}
      cancelLabel={tc('cancel')}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="inline-flex rounded-lg border border-border" role="group" aria-label={t('source')}>
        {([false, true] as const).map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={free === value}
            onClick={() => {
              setFree(value);
            }}
            className={cn(
              'min-h-10 flex-1 px-3 text-sm font-medium first:rounded-s-lg last:rounded-e-lg',
              free === value ? 'bg-primary text-white' : 'hover:bg-muted',
            )}
          >
            {value ? t('free') : t('library')}
          </button>
        ))}
      </div>
      {free ? (
        <>
          <FormField id={`${ids}-title`} label={t('topicTitle')} required>
            <Input id={`${ids}-title`} value={title} maxLength={TOOLBOX_TALK_LIMITS.titleMax} onChange={(e) => setTitle(e.target.value)} />
          </FormField>
          <FormField id={`${ids}-points`} label={t('keyPoints')} hint={t('keyPointsHint')} required>
            <Textarea id={`${ids}-points`} rows={4} value={points} onChange={(e) => setPoints(e.target.value)} />
          </FormField>
        </>
      ) : topics === null ? (
        <Spinner />
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">{t('pick')}</legend>
          <Input aria-label={t('searchTopics')} placeholder={t('searchTopics')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {shown.map((topic) => (
              <label
                key={topic.id}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-lg border p-3',
                  picked === topic.id ? 'border-primary bg-primary/5' : 'border-border',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name={`${ids}-topic`}
                    checked={picked === topic.id}
                    onChange={() => {
                      setPicked(topic.id);
                      if (topic.durationMinutes) setDuration(String(topic.durationMinutes));
                    }}
                  />
                  {text(topic.title)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {tt(`category.${topic.category}`)} · {t('points', { count: topic.keyPoints.length })}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${ids}-date`} label={t('date')} required>
          <Input id={`${ids}-date`} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-time`} label={t('time')} required>
          <Input id={`${ids}-time`} type="time" dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} />
        </FormField>
        <FormField id={`${ids}-duration`} label={t('duration')}>
          <Input
            id={`${ids}-duration`}
            type="number"
            dir="ltr"
            min={TOOLBOX_TALK_LIMITS.durationMin}
            max={TOOLBOX_TALK_LIMITS.durationMax}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </FormField>
      </div>
    </FormDialog>
  );
}
