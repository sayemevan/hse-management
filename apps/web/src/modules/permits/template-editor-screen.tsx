"use client";

import {
  PERMIT_APPROVER_ROLES,
  PERMIT_CATEGORIES,
  PERMIT_CHECK_KINDS,
  PERMIT_FIELD_KINDS,
  PERMIT_LIMITS,
  PERMIT_RISK_ASSESSMENT_MODES,
  PERMIT_STAGES,
  type PermitApproverRole,
  type PermitCategory,
  type PermitCheckItemDef,
  type PermitCheckKind,
  type PermitFieldDef,
  type PermitFieldKind,
  type PermitRiskAssessmentMode,
  type PermitStage,
  type PermitTemplateContent,
  type PermitTemplateDto,
  type PermitText,
} from "@hse/shared";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { FormDialog } from "@/modules/workforce/workforce-ui";

import { ChecksForm } from "./checks-form";
import { usePermitText } from "./permit-ui";
import { permitTemplatesService } from "./permits.service";

const newKey = (prefix: string) =>
  `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
const emptyText = (): PermitText => ({ en: "", ar: "" });

function moved<T>(list: readonly T[], index: number, by: -1 | 1): T[] {
  const next = [...list];
  const target = index + by;
  if (target < 0 || target >= next.length) return next;
  const a = next[index];
  const b = next[target];
  if (a === undefined || b === undefined) return next;
  next[index] = b;
  next[target] = a;
  return next;
}

/** Text in both languages, side by side from 768 px (US-047 UI). */
function TextPair({
  label,
  value,
  onChange,
  max,
  multiline = false,
}: {
  label: string;
  value: PermitText;
  onChange: (value: PermitText) => void;
  max: number;
  multiline?: boolean;
}) {
  const t = useTranslations("permits.editor");
  const ids = useId();
  const Field = multiline ? Textarea : Input;
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <FormField id={`${ids}-en`} label={`${label} — ${t("english")}`}>
        <Field
          id={`${ids}-en`}
          dir="ltr"
          value={value.en}
          maxLength={max}
          onChange={(e) => onChange({ ...value, en: e.target.value })}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={`${label} — ${t("arabic")}`}>
        <Field
          id={`${ids}-ar`}
          dir="rtl"
          value={value.ar}
          maxLength={max}
          onChange={(e) => onChange({ ...value, ar: e.target.value })}
        />
      </FormField>
      {!value.en.trim() || !value.ar.trim() ? (
        <p className="text-xs text-warning-foreground md:col-span-2">
          {!value.en.trim() ? t("englishMissing") : t("arabicMissing")}
        </p>
      ) : null}
    </div>
  );
}

function RowButtons({
  onUp,
  onDown,
  onRemove,
  label,
}: {
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
  label: string;
}) {
  const t = useTranslations("permits.editor");
  return (
    <div className="flex gap-1">
      <button
        type="button"
        aria-label={t("moveUp", { name: label })}
        onClick={onUp}
        className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
      >
        <ArrowUp aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t("moveDown", { name: label })}
        onClick={onDown}
        className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
      >
        <ArrowDown aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t("remove", { name: label })}
        onClick={onRemove}
        className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
      >
        <Trash2 aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/** US-047 (T-104, O-209, O-232): one template — general, draft content, publish, versions. */
export function PermitTemplateEditorScreen() {
  const t = useTranslations("permits.editor");
  const tp = useTranslations("permits");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const text = usePermitText();
  const params = useParams<{ templateId: string }>();
  const id = params.templateId;
  const ids = useId();
  const [template, setTemplate] = useState<PermitTemplateDto | null>(null);
  const [content, setContent] = useState<PermitTemplateContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [general, setGeneral] = useState<{
    name: PermitText;
    description: PermitText;
    category: PermitCategory;
  } | null>(null);

  const adopt = useCallback((dto: PermitTemplateDto) => {
    setTemplate(dto);
    setContent(dto.draft ? structuredClone(dto.draft.content) : null);
    setGeneral({
      name: dto.name,
      description: dto.description,
      category: dto.category,
    });
  }, []);

  useEffect(() => {
    permitTemplatesService
      .get(id)
      .then(adopt, (failure: unknown) => setError(errorMessage(failure)));
  }, [id, adopt, errorMessage]);

  const run = (work: () => Promise<PermitTemplateDto>, message?: string) => {
    setBusy(true);
    setError(null);
    work()
      .then(
        (dto) => {
          adopt(dto);
          setNotice(message ?? null);
        },
        (failure: unknown) => setError(errorMessage(failure)),
      )
      .finally(() => setBusy(false));
  };

  if (!template || !general)
    return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;

  const draft = template.draft;
  const editable = draft !== null && content !== null && !readOnly;
  const view = content ?? template.published?.content ?? null;
  const update = (patch: Partial<PermitTemplateContent>) => {
    if (content) setContent({ ...content, ...patch });
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 pb-24">
      <Link href="/settings/permits" className="text-sm underline">
        {t("back")}
      </Link>
      <h1 className="text-2xl font-semibold">{text(template.name)}</h1>
      <p className="text-sm text-muted-foreground">
        {template.publishedVersionNo !== null
          ? t("publishedVersion", { version: template.publishedVersionNo })
          : t("notPublished")}
        {draft
          ? ` · ${t("editingDraft", { version: template.versions.find((v) => v.state === "draft")?.versionNo ?? "" })}`
          : ""}
        {template.status === "retired" ? ` · ${t("retired")}` : ""}
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
        <h2 className="text-lg font-semibold">{t("general")}</h2>
        <TextPair
          label={t("name")}
          value={general.name}
          max={PERMIT_LIMITS.templateNameMax}
          onChange={(name) => setGeneral({ ...general, name })}
        />
        <TextPair
          label={t("description")}
          value={general.description}
          max={PERMIT_LIMITS.templateDescriptionMax}
          multiline
          onChange={(description) => setGeneral({ ...general, description })}
        />
        <FormField id={`${ids}-category`} label={t("category")}>
          <Select
            id={`${ids}-category`}
            value={general.category}
            disabled={template.publishedVersionNo !== null}
            onChange={(e) =>
              setGeneral({
                ...general,
                category: e.target.value as PermitCategory,
              })
            }
          >
            {PERMIT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {tp(`category.${c}`)}
              </option>
            ))}
          </Select>
        </FormField>
        {!readOnly ? (
          <Button
            variant="secondary"
            className="w-fit"
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  permitTemplatesService.update(id, {
                    nameEn: general.name.en,
                    nameAr: general.name.ar,
                    descriptionEn: general.description.en,
                    descriptionAr: general.description.ar,
                    ...(template.publishedVersionNo === null
                      ? { category: general.category }
                      : {}),
                  }),
                t("generalSaved"),
              )
            }
          >
            {t("saveGeneral")}
          </Button>
        ) : null}
      </section>

      {!draft && !readOnly ? (
        <Alert tone="info">
          <p>{t("publishedLocked")}</p>
          <Button
            className="mt-2"
            disabled={busy}
            onClick={() => run(() => permitTemplatesService.openDraft(id))}
          >
            {t("openDraft")}
          </Button>
        </Alert>
      ) : null}

      {view ? (
        <>
          <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
            <h2 className="text-lg font-semibold">{t("rules")}</h2>
            <FormField id={`${ids}-ra`} label={t("riskAssessment")}>
              <Select
                id={`${ids}-ra`}
                disabled={!editable}
                value={view.riskAssessment}
                onChange={(e) =>
                  update({
                    riskAssessment: e.target.value as PermitRiskAssessmentMode,
                  })
                }
              >
                {PERMIT_RISK_ASSESSMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`raModes.${m}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  [
                    "maxHours",
                    PERMIT_LIMITS.maxHoursMin,
                    PERMIT_LIMITS.maxHoursMax,
                  ],
                  ["maxExtensions", 0, PERMIT_LIMITS.maxExtensionsMax],
                  [
                    "noticeMinutes",
                    PERMIT_LIMITS.noticeMinutesMin,
                    PERMIT_LIMITS.noticeMinutesMax,
                  ],
                ] as const
              ).map(([name, min, max]) => (
                <FormField
                  key={name}
                  id={`${ids}-${name}`}
                  label={t(`validity.${name}`, { min, max })}
                >
                  <Input
                    id={`${ids}-${name}`}
                    type="number"
                    dir="ltr"
                    min={min}
                    max={max}
                    disabled={!editable}
                    value={view.validity[name]}
                    onChange={(e) =>
                      update({
                        validity: {
                          ...view.validity,
                          [name]: Math.min(
                            max,
                            Math.max(
                              min,
                              Math.round(Number(e.target.value) || min),
                            ),
                          ),
                        },
                      })
                    }
                  />
                </FormField>
              ))}
            </div>
          </section>

          <FieldsEditor
            fields={view.fields}
            editable={editable}
            onChange={(fields) => update({ fields })}
          />

          {PERMIT_STAGES.map((stage) => (
            <StageEditor
              key={stage}
              stage={stage}
              content={view}
              editable={editable}
              onChange={(sections) =>
                update({ stages: { ...view.stages, [stage]: sections } })
              }
            />
          ))}

          <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
            <h2 className="text-lg font-semibold">{t("slots")}</h2>
            {view.slots.map((slot, i) => (
              <div
                key={slot.key}
                className="flex flex-col gap-2 rounded-lg border border-border p-3"
              >
                <TextPair
                  label={t("slotName")}
                  value={slot.name}
                  max={PERMIT_LIMITS.slotNameMax}
                  onChange={(name) =>
                    update({
                      slots: view.slots.map((s, j) =>
                        j === i ? { ...s, name } : s,
                      ),
                    })
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox
                    id={`${ids}-slot-${slot.key}`}
                    label={t("required")}
                    checked={slot.required}
                    disabled={!editable}
                    onChange={(e) =>
                      update({
                        slots: view.slots.map((s, j) =>
                          j === i ? { ...s, required: e.target.checked } : s,
                        ),
                      })
                    }
                  />
                  {editable ? (
                    <RowButtons
                      label={text(slot.name)}
                      onUp={() => update({ slots: moved(view.slots, i, -1) })}
                      onDown={() => update({ slots: moved(view.slots, i, 1) })}
                      onRemove={() =>
                        update({ slots: view.slots.filter((_, j) => j !== i) })
                      }
                    />
                  ) : null}
                </div>
              </div>
            ))}
            {editable && view.slots.length < PERMIT_LIMITS.slotsMax ? (
              <Button
                variant="secondary"
                className="w-fit"
                onClick={() =>
                  update({
                    slots: [
                      ...view.slots,
                      {
                        key: newKey("slot"),
                        name: emptyText(),
                        required: false,
                      },
                    ],
                  })
                }
              >
                <Plus aria-hidden className="size-4" />
                {t("addSlot")}
              </Button>
            ) : null}
          </section>

          <StepsEditor
            content={view}
            editable={editable}
            onChange={(steps) => update({ steps })}
          />

          <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
            <h2 className="text-lg font-semibold">{t("preview")}</h2>
            <p className="text-sm text-muted-foreground">{t("previewHint")}</p>
            <ChecksForm
              sections={view.stages.activation}
              answers={{}}
              readOnly
            />
          </section>
        </>
      ) : null}

      {template.issues.length > 0 && draft ? (
        <Alert tone="warning">
          <p className="font-medium">
            {t("issuesTitle", { count: template.issues.length })}
          </p>
          <ul className="list-disc ps-5 text-sm">
            {template.issues.slice(0, 12).map((issue, i) => (
              <li key={i}>
                <bdi dir="ltr">{issue.path}</bdi> —{" "}
                {t(`issues.${issue.message as "required"}`)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <h2 className="text-lg font-semibold">{t("versions")}</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {template.versions.map((v) => (
            <li key={v.id}>
              {t(`versionLine.${v.state}`, {
                version: v.versionNo,
                name: v.publishedBy?.name ?? "",
              })}
              {v.changeNote ? ` — ${v.changeNote}` : ""}
            </li>
          ))}
        </ul>
      </section>

      {editable && draft ? (
        <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap gap-2 border-t border-border bg-background p-3 sm:static sm:border-0 sm:bg-transparent sm:p-0">
          <Button
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  permitTemplatesService.saveDraft(id, content, draft.version),
                t("draftSaved"),
              )
            }
          >
            {t("saveDraft")}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              // Publish what is on screen: save first, then publish that version.
              setBusy(true);
              permitTemplatesService
                .saveDraft(id, content, draft.version)
                .then(
                  (dto) => {
                    adopt(dto);
                    setPublishing(true);
                  },
                  (failure: unknown) => setError(errorMessage(failure)),
                )
                .finally(() => setBusy(false));
            }}
          >
            {t("publish")}
          </Button>
          {template.publishedVersionNo !== null ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => run(() => permitTemplatesService.discardDraft(id))}
            >
              {t("discard")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {publishing && draft ? (
        <PublishDialog
          busy={busy}
          error={error}
          onClose={() => setPublishing(false)}
          onPublish={(note) => {
            setPublishing(false);
            run(
              () => permitTemplatesService.publish(id, draft.version, note),
              t("published"),
            );
          }}
          cancel={tc("cancel")}
        />
      ) : null}
    </div>
  );
}

function PublishDialog({
  busy,
  error,
  onClose,
  onPublish,
  cancel,
}: {
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPublish: (note: string) => void;
  cancel: string;
}) {
  const t = useTranslations("permits.editor");
  const ids = useId();
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      title={t("publishTitle")}
      error={error}
      saving={busy}
      submitLabel={t("publish")}
      cancelLabel={cancel}
      onClose={onClose}
      onSubmit={() => onPublish(note)}
    >
      <p className="text-sm text-muted-foreground">{t("publishHint")}</p>
      <FormField id={`${ids}-note`} label={t("changeNote")}>
        <Textarea
          id={`${ids}-note`}
          rows={3}
          value={note}
          maxLength={PERMIT_LIMITS.changeNoteMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function FieldsEditor({
  fields,
  editable,
  onChange,
}: {
  fields: PermitFieldDef[];
  editable: boolean;
  onChange: (fields: PermitFieldDef[]) => void;
}) {
  const t = useTranslations("permits.editor");
  const text = usePermitText();
  const ids = useId();
  const set = (i: number, patch: Partial<PermitFieldDef>) =>
    onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h2 className="text-lg font-semibold">{t("fields")}</h2>
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noFields")}</p>
      ) : null}
      {fields.map((field, i) => (
        <fieldset
          key={field.key}
          disabled={!editable}
          className="flex flex-col gap-2 rounded-lg border border-border p-3"
        >
          <TextPair
            label={t("fieldLabel")}
            value={field.label}
            max={PERMIT_LIMITS.fieldLabelMax}
            onChange={(label) => set(i, { label })}
          />
          <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
            <FormField id={`${ids}-${field.key}-kind`} label={t("fieldKind")}>
              <Select
                id={`${ids}-${field.key}-kind`}
                value={field.kind}
                onChange={(e) => {
                  const kind = e.target.value as PermitFieldKind;
                  set(i, {
                    kind,
                    options:
                      kind === "choice" ? (field.options ?? []) : undefined,
                  });
                }}
              >
                {PERMIT_FIELD_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`fieldKinds.${k}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            {field.kind === "number" ? (
              <FormField id={`${ids}-${field.key}-unit`} label={t("unit")}>
                <Input
                  id={`${ids}-${field.key}-unit`}
                  dir="ltr"
                  value={field.unit ?? ""}
                  maxLength={PERMIT_LIMITS.unitMax}
                  onChange={(e) => set(i, { unit: e.target.value || null })}
                />
              </FormField>
            ) : (
              <span />
            )}
            <Checkbox
              id={`${ids}-${field.key}-req`}
              label={t("required")}
              checked={field.required}
              onChange={(e) => set(i, { required: e.target.checked })}
            />
          </div>
          {field.kind === "choice" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t("options")}</p>
              {(field.options ?? []).map((o, j) => (
                <div key={o.key} className="flex items-end gap-2">
                  <div className="flex-1">
                    <TextPair
                      label={t("optionN", { n: j + 1 })}
                      value={o.label}
                      max={PERMIT_LIMITS.choiceOptionMax}
                      onChange={(label) =>
                        set(i, {
                          options: (field.options ?? []).map((x, k) =>
                            k === j ? { ...x, label } : x,
                          ),
                        })
                      }
                    />
                  </div>
                  {editable ? (
                    <button
                      type="button"
                      aria-label={t("remove", { name: text(o.label) })}
                      className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
                      onClick={() =>
                        set(i, {
                          options: (field.options ?? []).filter(
                            (_, k) => k !== j,
                          ),
                        })
                      }
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  ) : null}
                </div>
              ))}
              {editable &&
              (field.options ?? []).length < PERMIT_LIMITS.choiceOptionsMax ? (
                <Button
                  variant="secondary"
                  className="w-fit"
                  onClick={() =>
                    set(i, {
                      options: [
                        ...(field.options ?? []),
                        { key: newKey("opt"), label: emptyText() },
                      ],
                    })
                  }
                >
                  {t("addOption")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {editable ? (
            <RowButtons
              label={text(field.label)}
              onUp={() => onChange(moved(fields, i, -1))}
              onDown={() => onChange(moved(fields, i, 1))}
              onRemove={() => onChange(fields.filter((_, j) => j !== i))}
            />
          ) : null}
        </fieldset>
      ))}
      {editable && fields.length < PERMIT_LIMITS.fieldsMax ? (
        <Button
          variant="secondary"
          className="w-fit"
          onClick={() =>
            onChange([
              ...fields,
              {
                key: newKey("field"),
                label: emptyText(),
                kind: "text",
                required: false,
              },
            ])
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("addField")}
        </Button>
      ) : null}
    </section>
  );
}

function StageEditor({
  stage,
  content,
  editable,
  onChange,
}: {
  stage: PermitStage;
  content: PermitTemplateContent;
  editable: boolean;
  onChange: (sections: PermitTemplateContent["stages"][PermitStage]) => void;
}) {
  const t = useTranslations("permits.editor");
  const text = usePermitText();
  const ids = useId();
  const sections = content.stages[stage];
  const itemCount = sections.reduce((n, s) => n + s.items.length, 0);
  const setItem = (
    si: number,
    ii: number,
    patch: Partial<PermitCheckItemDef>,
  ) =>
    onChange(
      sections.map((s, a) =>
        a === si
          ? {
              ...s,
              items: s.items.map((it, b) =>
                b === ii ? { ...it, ...patch } : it,
              ),
            }
          : s,
      ),
    );
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h2 className="text-lg font-semibold">{t(`stages.${stage}`)}</h2>
      <p className="text-sm text-muted-foreground">
        {t(`stageHints.${stage}`)}
      </p>
      {sections.map((section, si) => (
        <div
          key={section.key}
          className="flex flex-col gap-2 rounded-lg border border-border p-3"
        >
          <TextPair
            label={t("sectionTitle")}
            value={section.title}
            max={PERMIT_LIMITS.sectionTitleMax}
            onChange={(title) =>
              onChange(sections.map((s, a) => (a === si ? { ...s, title } : s)))
            }
          />
          {section.items.map((item, ii) => (
            <fieldset
              key={item.key}
              disabled={!editable}
              className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3"
            >
              <TextPair
                label={t("itemText")}
                value={item.text}
                max={PERMIT_LIMITS.itemTextMax}
                onChange={(value) => setItem(si, ii, { text: value })}
              />
              <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
                <FormField id={`${ids}-${item.key}-kind`} label={t("itemKind")}>
                  <Select
                    id={`${ids}-${item.key}-kind`}
                    value={item.kind}
                    onChange={(e) =>
                      setItem(si, ii, {
                        kind: e.target.value as PermitCheckKind,
                      })
                    }
                  >
                    {PERMIT_CHECK_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`itemKinds.${k}`)}
                      </option>
                    ))}
                  </Select>
                </FormField>
                {item.kind === "reading" ? (
                  <>
                    <FormField id={`${ids}-${item.key}-unit`} label={t("unit")}>
                      <Input
                        id={`${ids}-${item.key}-unit`}
                        dir="ltr"
                        value={item.unit ?? ""}
                        maxLength={PERMIT_LIMITS.unitMax}
                        onChange={(e) =>
                          setItem(si, ii, { unit: e.target.value || null })
                        }
                      />
                    </FormField>
                    <FormField id={`${ids}-${item.key}-min`} label={t("min")}>
                      <Input
                        id={`${ids}-${item.key}-min`}
                        type="number"
                        dir="ltr"
                        value={item.min ?? ""}
                        onChange={(e) =>
                          setItem(si, ii, {
                            min:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    </FormField>
                    <FormField id={`${ids}-${item.key}-max`} label={t("max")}>
                      <Input
                        id={`${ids}-${item.key}-max`}
                        type="number"
                        dir="ltr"
                        value={item.max ?? ""}
                        onChange={(e) =>
                          setItem(si, ii, {
                            max:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    </FormField>
                  </>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-4">
                {item.kind === "confirm" ? (
                  <>
                    <Checkbox
                      id={`${ids}-${item.key}-must`}
                      label={t("mustBeYes")}
                      checked={item.mustBeYes !== false}
                      onChange={(e) =>
                        setItem(si, ii, { mustBeYes: e.target.checked })
                      }
                    />
                    <Checkbox
                      id={`${ids}-${item.key}-na`}
                      label={t("naAllowed")}
                      checked={item.naAllowed === true}
                      onChange={(e) =>
                        setItem(si, ii, { naAllowed: e.target.checked })
                      }
                    />
                  </>
                ) : null}
                {item.kind === "note" ? (
                  <Checkbox
                    id={`${ids}-${item.key}-req`}
                    label={t("required")}
                    checked={item.required === true}
                    onChange={(e) =>
                      setItem(si, ii, { required: e.target.checked })
                    }
                  />
                ) : null}
                {stage === "activation" ? (
                  <Checkbox
                    id={`${ids}-${item.key}-recheck`}
                    label={t("recheck")}
                    checked={item.recheck === true}
                    onChange={(e) =>
                      setItem(si, ii, { recheck: e.target.checked })
                    }
                  />
                ) : null}
              </div>
              {editable ? (
                <RowButtons
                  label={text(item.text)}
                  onUp={() =>
                    onChange(
                      sections.map((s, a) =>
                        a === si ? { ...s, items: moved(s.items, ii, -1) } : s,
                      ),
                    )
                  }
                  onDown={() =>
                    onChange(
                      sections.map((s, a) =>
                        a === si ? { ...s, items: moved(s.items, ii, 1) } : s,
                      ),
                    )
                  }
                  onRemove={() =>
                    onChange(
                      sections.map((s, a) =>
                        a === si
                          ? { ...s, items: s.items.filter((_, b) => b !== ii) }
                          : s,
                      ),
                    )
                  }
                />
              ) : null}
            </fieldset>
          ))}
          {editable ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={itemCount >= PERMIT_LIMITS.itemsPerStageMax}
                onClick={() =>
                  onChange(
                    sections.map((s, a) =>
                      a === si
                        ? {
                            ...s,
                            items: [
                              ...s.items,
                              {
                                key: newKey("item"),
                                text: emptyText(),
                                kind: "confirm",
                                mustBeYes: true,
                              },
                            ],
                          }
                        : s,
                    ),
                  )
                }
              >
                <Plus aria-hidden className="size-4" />
                {t("addItem")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => onChange(sections.filter((_, a) => a !== si))}
              >
                {t("removeSection")}
              </Button>
            </div>
          ) : null}
        </div>
      ))}
      {editable && sections.length < PERMIT_LIMITS.sectionsPerStageMax ? (
        <Button
          variant="secondary"
          className="w-fit"
          onClick={() =>
            onChange([
              ...sections,
              { key: newKey("section"), title: emptyText(), items: [] },
            ])
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("addSection")}
        </Button>
      ) : null}
    </section>
  );
}

function StepsEditor({
  content,
  editable,
  onChange,
}: {
  content: PermitTemplateContent;
  editable: boolean;
  onChange: (steps: PermitTemplateContent["steps"]) => void;
}) {
  const t = useTranslations("permits.editor");
  const roles = useTranslations("roles");
  const text = usePermitText();
  const ids = useId();
  const steps = content.steps;
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h2 className="text-lg font-semibold">{t("steps")}</h2>
      <p className="text-sm text-muted-foreground">{t("stepsHint")}</p>
      {steps.map((step, i) => (
        <fieldset
          key={step.key}
          disabled={!editable}
          className="flex flex-col gap-2 rounded-lg border border-border p-3"
        >
          <legend className="text-sm font-medium">
            {t("stepN", { n: i + 1 })}
          </legend>
          <TextPair
            label={t("stepName")}
            value={step.name}
            max={PERMIT_LIMITS.stepNameMax}
            onChange={(name) =>
              onChange(steps.map((s, j) => (j === i ? { ...s, name } : s)))
            }
          />
          <div className="grid gap-1 sm:grid-cols-3">
            {PERMIT_APPROVER_ROLES.map((role) => (
              <Checkbox
                key={role}
                id={`${ids}-${step.key}-${role}`}
                label={roles(role as "worker")}
                checked={step.roles.includes(role)}
                onChange={(e) =>
                  onChange(
                    steps.map((s, j) =>
                      j === i
                        ? {
                            ...s,
                            roles: e.target.checked
                              ? [...s.roles, role]
                              : s.roles.filter(
                                  (r): r is PermitApproverRole => r !== role,
                                ),
                          }
                        : s,
                    ),
                  )
                }
              />
            ))}
          </div>
          {editable ? (
            <RowButtons
              label={text(step.name)}
              onUp={() => onChange(moved(steps, i, -1))}
              onDown={() => onChange(moved(steps, i, 1))}
              onRemove={() => onChange(steps.filter((_, j) => j !== i))}
            />
          ) : null}
        </fieldset>
      ))}
      {editable && steps.length < PERMIT_LIMITS.stepsMax ? (
        <Button
          variant="secondary"
          className="w-fit"
          onClick={() =>
            onChange([
              ...steps,
              { key: newKey("step"), name: emptyText(), roles: [] },
            ])
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("addStep")}
        </Button>
      ) : null}
    </section>
  );
}
