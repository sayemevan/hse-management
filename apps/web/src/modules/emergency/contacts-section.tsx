'use client';

import {
  CONTACT_GROUPS,
  type ContactGroup,
  type ContactRole,
  contactPhoneValid,
  EMERGENCY_LIMITS,
  type EmergencyPersonOptionDto,
  EXTERNAL_ROLES,
  normalizePhone,
  type ProjectContactDto,
  type SwitcherProjectDto,
  TEAM_ROLES,
} from '@hse/shared';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { projectContextService } from '@/modules/projects/structure.service';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { CallList, useRoleName } from './emergency-ui';
import { contactsService } from './emergency.service';

/** US-106: the call list, external services first, with the managers' controls. */
export function ContactsSection({
  projectId,
  contacts,
  canManage,
  onChange,
}: {
  projectId: string;
  contacts: ProjectContactDto[];
  canManage: boolean;
  onChange: (contacts: ProjectContactDto[]) => void;
}) {
  const t = useTranslations('emergency.contacts');
  const tc = useTranslations('common');
  const [managing, setManaging] = useState(false);
  const [dialog, setDialog] = useState<
    | { kind: 'form'; group: ContactGroup; contact: ProjectContactDto | null }
    | { kind: 'remove'; contact: ProjectContactDto }
    | { kind: 'copy' }
    | null
  >(null);
  const { error, saving, run } = useSave();
  const done = (next: ProjectContactDto[]) => {
    onChange(next);
    setDialog(null);
  };
  const noExternal = !contacts.some((c) => c.group === 'external');
  const move = (contact: ProjectContactDto, step: -1 | 1) => {
    const ids = contacts.filter((c) => c.group === contact.group).map((c) => c.id);
    const from = ids.indexOf(contact.id);
    ids.splice(from, 1);
    ids.splice(from + step, 0, contact.id);
    run(contactsService.reorder(projectId, contact.group, ids), onChange);
  };
  return (
    <section aria-labelledby="emergency-call" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="emergency-call" className="text-lg font-semibold">
          {t('title')}
        </h3>
        {canManage ? (
          <Button variant="secondary" size="sm" aria-pressed={managing} onClick={() => setManaging(!managing)}>
            {managing ? t('done') : t('manage')}
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {noExternal ? <Alert tone="warning">{canManage ? t('emptyManager') : t('emptyReader')}</Alert> : null}
      {CONTACT_GROUPS.map((group) => {
        const rows = contacts.filter((c) => c.group === group);
        if (rows.length === 0 && !managing) return null;
        return (
          <div key={group} className="flex flex-col gap-3">
            <h4 className="font-medium">{t(`groups.${group}`)}</h4>
            <CallList
              contacts={rows}
              actions={(shown) => {
                const contact = rows.find((c) => c.id === shown.id);
                if (!contact || !canManage) return null;
                const index = rows.indexOf(contact);
                return (
                  <>
                    {contact.left ? (
                      <span className="inline-flex items-center gap-1 text-sm font-medium text-danger">
                        <UserX aria-hidden className="size-4" />
                        {t('left')}
                      </span>
                    ) : null}
                    {managing ? (
                      <span className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={saving || index === 0}
                          aria-label={t('moveUp', { name: contact.name })}
                          onClick={() => move(contact, -1)}
                        >
                          <ArrowUp aria-hidden className="size-5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={saving || index === rows.length - 1}
                          aria-label={t('moveDown', { name: contact.name })}
                          onClick={() => move(contact, 1)}
                        >
                          <ArrowDown aria-hidden className="size-5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('editName', { name: contact.name })}
                          onClick={() => setDialog({ kind: 'form', group, contact })}
                        >
                          <Pencil aria-hidden className="size-5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('removeName', { name: contact.name })}
                          onClick={() => setDialog({ kind: 'remove', contact })}
                        >
                          <Trash2 aria-hidden className="size-5" />
                        </Button>
                      </span>
                    ) : null}
                  </>
                );
              }}
            />
            {managing && contacts.length < EMERGENCY_LIMITS.contactsMax ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setDialog({ kind: 'form', group, contact: null })}>
                  <Plus aria-hidden className="size-5" />
                  {t(`add.${group}`)}
                </Button>
                {group === 'external' ? (
                  <Button variant="ghost" onClick={() => setDialog({ kind: 'copy' })}>
                    {t('copyFrom')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {dialog?.kind === 'form' ? (
        <ContactDialog
          projectId={projectId}
          group={dialog.group}
          contact={dialog.contact}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      ) : null}
      {dialog?.kind === 'copy' ? (
        <CopyDialog projectId={projectId} onClose={() => setDialog(null)} onSaved={done} />
      ) : null}
      {dialog?.kind === 'remove' ? (
        <ConfirmDialog
          open
          tone="danger"
          title={t('removeTitle')}
          body={t('removeBody', { name: dialog.contact.name })}
          confirmLabel={tc('remove')}
          cancelLabel={tc('cancel')}
          confirmDisabled={saving}
          onConfirm={() =>
            run(contactsService.remove(projectId, dialog.contact.id, dialog.contact.version), done)
          }
          onCancel={() => setDialog(null)}
        />
      ) : null}
    </section>
  );
}

function ContactDialog({
  projectId,
  group,
  contact,
  onClose,
  onSaved,
}: {
  projectId: string;
  group: ContactGroup;
  contact: ProjectContactDto | null;
  onClose: () => void;
  onSaved: (contacts: ProjectContactDto[]) => void;
}) {
  const t = useTranslations('emergency.contacts');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const roles: readonly ContactRole[] = group === 'external' ? EXTERNAL_ROLES : TEAM_ROLES;
  const [role, setRole] = useState<ContactRole | ''>(contact?.role ?? '');
  const [roleName, setRoleName] = useState(contact?.roleName ?? '');
  const [name, setName] = useState(contact?.name ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [phoneAlt, setPhoneAlt] = useState(contact?.phoneAlt ?? '');
  const [hours, setHours] = useState(contact?.hours ?? '');
  const [note, setNote] = useState(contact?.note ?? '');
  const [person, setPerson] = useState<EmergencyPersonOptionDto | null>(null);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<EmergencyPersonOptionDto[]>([]);
  useEffect(() => {
    if (group !== 'team' || search.trim().length < 2) return;
    const state = { gone: false };
    const timer = window.setTimeout(() => {
      contactsService.people(projectId, search.trim()).then(
        (items) => {
          if (!state.gone) setPeople(items);
        },
        () => undefined,
      );
    }, 250);
    return () => {
      state.gone = true;
      window.clearTimeout(timer);
    };
  }, [projectId, group, search]);

  const submit = () => {
    if (!role) return setError(t('problems.role'));
    if (role === 'other' && roleName.trim().length < EMERGENCY_LIMITS.nameMin)
      return setError(t('problems.roleName'));
    if (name.trim().length < EMERGENCY_LIMITS.nameMin) return setError(t('problems.name'));
    if (
      !contactPhoneValid(normalizePhone(phone), group) ||
      (phoneAlt.trim() && !contactPhoneValid(normalizePhone(phoneAlt), group))
    )
      return setError(t(`problems.phone.${group}`));
    const body = {
      group,
      role,
      roleName: role === 'other' ? roleName : null,
      name,
      phone,
      phoneAlt: phoneAlt.trim() || null,
      hours,
      note,
      ...(person ? (person.kind === 'user' ? { userId: person.id } : { workforceMemberId: person.id }) : {}),
    };
    run(
      contact
        ? contactsService.update(projectId, contact.id, { ...body, version: contact.version })
        : contactsService.add(projectId, body),
      onSaved,
    );
  };

  return (
    <FormDialog
      open
      title={contact ? t('edit') : t(`add.${group}`)}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      {group === 'team' ? <Alert tone="info">{t('everyoneSees')}</Alert> : null}
      <FormField id={`${ids}-role`} label={t('role')} required>
        <Select id={`${ids}-role`} value={role} onChange={(e) => setRole(e.target.value as ContactRole | '')}>
          <option value="">{t('chooseRole')}</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {t(`roles.${r}`)}
            </option>
          ))}
        </Select>
      </FormField>
      {role === 'other' ? (
        <FormField id={`${ids}-role-name`} label={t('roleName')} required>
          <Input
            id={`${ids}-role-name`}
            value={roleName}
            maxLength={EMERGENCY_LIMITS.roleNameMax}
            onChange={(e) => setRoleName(e.target.value)}
          />
        </FormField>
      ) : null}
      {group === 'team' ? (
        <div className="flex flex-col gap-2">
          <FormField id={`${ids}-search`} label={t('findPerson')}>
            <Input
              id={`${ids}-search`}
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (e.target.value.trim().length < 2) setPeople([]);
              }}
            />
          </FormField>
          {people.length > 0 ? (
            <ul className="flex max-h-60 flex-col overflow-y-auto rounded-lg border border-border">
              {people.map((option) => (
                <li key={`${option.kind}-${option.id}`}>
                  <button
                    type="button"
                    className="flex min-h-12 w-full flex-col px-3 py-2 text-start hover:bg-muted"
                    onClick={() => {
                      setPerson(option);
                      setName(option.name);
                      if (option.phone) setPhone(option.phone);
                      setSearch('');
                      setPeople([]);
                    }}
                  >
                    <bdi className="font-medium">{option.name}</bdi>
                    {option.detail ? (
                      <bdi className="text-sm text-muted-foreground">{option.detail}</bdi>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <FormField id={`${ids}-name`} label={t('name')} required>
        <Input
          id={`${ids}-name`}
          value={name}
          maxLength={EMERGENCY_LIMITS.nameMax}
          onChange={(e) => {
            setName(e.target.value);
            setPerson(null);
          }}
        />
      </FormField>
      <FormField
        id={`${ids}-phone`}
        label={t('phone')}
        required
        hint={<p className="text-sm text-muted-foreground">{t(`phoneHint.${group}`)}</p>}
      >
        <Input id={`${ids}-phone`} type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </FormField>
      <FormField id={`${ids}-phone-alt`} label={t('phoneAlt')}>
        <Input
          id={`${ids}-phone-alt`}
          type="tel"
          dir="ltr"
          value={phoneAlt}
          onChange={(e) => setPhoneAlt(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-hours`} label={t('hours')}>
        <Input
          id={`${ids}-hours`}
          value={hours}
          maxLength={EMERGENCY_LIMITS.hoursMax}
          onChange={(e) => setHours(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-note`} label={t('note')}>
        <Input
          id={`${ids}-note`}
          value={note}
          maxLength={EMERGENCY_LIMITS.contactNoteMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function CopyDialog({
  projectId,
  onClose,
  onSaved,
}: {
  projectId: string;
  onClose: () => void;
  onSaved: (contacts: ProjectContactDto[]) => void;
}) {
  const t = useTranslations('emergency.contacts');
  const tc = useTranslations('common');
  const roleName = useRoleName();
  const id = useId();
  const { error, saving, setError, run } = useSave();
  const [projects, setProjects] = useState<SwitcherProjectDto[] | null>(null);
  const [from, setFrom] = useState('');
  const [contacts, setContacts] = useState<ProjectContactDto[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    projectContextService.switcher().then(
      (result) => setProjects(result.items.filter((p) => p.id !== projectId)),
      () => setProjects([]),
    );
  }, [projectId]);
  useEffect(() => {
    if (!from) return;
    const state = { gone: false };
    contactsService.list(from).then(
      (items) => {
        if (state.gone) return;
        const external = items.filter((c) => c.group === 'external');
        setContacts(external);
        setPicked(external.map((c) => c.id));
      },
      () => {
        if (!state.gone) setContacts([]);
      },
    );
    return () => {
      state.gone = true;
    };
  }, [from]);
  return (
    <FormDialog
      open
      title={t('copyFrom')}
      error={error}
      saving={saving}
      submitLabel={t('copySubmit')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!from || picked.length === 0) {
          setError(t('problems.copy'));
          return;
        }
        run(contactsService.copy(projectId, from, picked), onSaved);
      }}
    >
      <Alert tone="warning">{t('checkNumbers')}</Alert>
      <FormField id={id} label={t('project')} required>
        <Select
          id={id}
          value={from}
          onChange={(e) => {
            setContacts(null);
            setPicked([]);
            setFrom(e.target.value);
          }}
        >
          <option value="">{t('chooseProject')}</option>
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </Select>
      </FormField>
      {from && contacts === null ? <Spinner /> : null}
      {from && contacts?.length === 0 ? <p>{t('nothingToCopy')}</p> : null}
      {(contacts ?? []).map((c) => (
        <Checkbox
          key={c.id}
          id={`${id}-${c.id}`}
          label={`${roleName(c)} · ${c.name} · \u2066${c.phone}\u2069`}
          checked={picked.includes(c.id)}
          onChange={(e) =>
            setPicked((all) => (e.target.checked ? [...all, c.id] : all.filter((x) => x !== c.id)))
          }
        />
      ))}
    </FormDialog>
  );
}
