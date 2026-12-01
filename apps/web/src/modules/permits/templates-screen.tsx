"use client";

import {
  PERMIT_CATEGORIES,
  PERMIT_LIMITS,
  type PermitCategory,
  type PermitTemplateListDto,
} from "@hse/shared";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useDateFormat } from "@/modules/i18n/use-date-format";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { FormDialog } from "@/modules/workforce/workforce-ui";

import { usePermitText } from "./permit-ui";
import { permitTemplatesService } from "./permits.service";

/** US-047 (O-232): the company's permit templates. */
export function PermitTemplatesScreen() {
  const t = useTranslations("permits.templates");
  const tp = useTranslations("permits");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const text = usePermitText();
  const { date } = useDateFormat();
  const router = useRouter();
  const [list, setList] = useState<PermitTemplateListDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    permitTemplatesService.list().then(setList, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [errorMessage]);
  useEffect(load, [load]);

  const act = (work: () => Promise<unknown>) => {
    work().then(load, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        {!readOnly ? (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden className="size-5" />
            {t("new")}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t("intro")}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!list ? (
        <Spinner />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-2 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex flex-col gap-1">
                <Link
                  href={`/settings/permits/${item.id}`}
                  className="font-medium underline"
                >
                  {text(item.name)}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {tp(`category.${item.category}`)} ·{" "}
                  {item.publishedVersionNo !== null
                    ? t("published", {
                        version: item.publishedVersionNo,
                        date: date(item.publishedAt),
                      })
                    : t("notPublished")}
                  {item.hasDraft ? ` · ${t("draftChanges")}` : ""} ·{" "}
                  {t("permitCount", { count: item.permitCount })}
                  {item.status === "retired" ? ` · ${t("retired")}` : ""}
                </span>
              </div>
              {!readOnly ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => router.push(`/settings/permits/${item.id}`)}
                  >
                    {t("edit")}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      act(async () => {
                        const copy = await permitTemplatesService.duplicate(
                          item.id,
                        );
                        router.push(`/settings/permits/${copy.id}`);
                      })
                    }
                  >
                    {t("duplicate")}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      act(() =>
                        permitTemplatesService.setStatus(
                          item.id,
                          item.status === "retired",
                        ),
                      )
                    }
                  >
                    {item.status === "retired" ? t("reactivate") : t("retire")}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {creating ? (
        <NewTemplateDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => router.push(`/settings/permits/${id}`)}
          categories={PERMIT_CATEGORIES}
        />
      ) : null}
    </div>
  );
}

function NewTemplateDialog({
  onClose,
  onCreated,
  categories,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
  categories: readonly PermitCategory[];
}) {
  const t = useTranslations("permits.templates");
  const tp = useTranslations("permits");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const ids = useId();
  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [category, setCategory] = useState<PermitCategory>("general");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <FormDialog
      open
      title={t("newTitle")}
      error={error}
      saving={saving}
      submitLabel={t("create")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (
          nameEn.trim().length < PERMIT_LIMITS.templateNameMin ||
          nameAr.trim().length < PERMIT_LIMITS.templateNameMin
        ) {
          setError(t("namesRequired"));
          return;
        }
        setSaving(true);
        permitTemplatesService
          .create({ nameEn: nameEn.trim(), nameAr: nameAr.trim(), category })
          .then(
            (created) => onCreated(created.id),
            (failure: unknown) => setError(errorMessage(failure)),
          )
          .finally(() => setSaving(false));
      }}
    >
      <FormField id={`${ids}-en`} label={t("nameEn")} required>
        <Input
          id={`${ids}-en`}
          dir="ltr"
          value={nameEn}
          maxLength={PERMIT_LIMITS.templateNameMax}
          onChange={(e) => setNameEn(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={t("nameAr")} required>
        <Input
          id={`${ids}-ar`}
          dir="rtl"
          value={nameAr}
          maxLength={PERMIT_LIMITS.templateNameMax}
          onChange={(e) => setNameAr(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-category`} label={t("category")} required>
        <Select
          id={`${ids}-category`}
          value={category}
          onChange={(e) => setCategory(e.target.value as PermitCategory)}
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {tp(`category.${c}`)}
            </option>
          ))}
        </Select>
      </FormField>
    </FormDialog>
  );
}
