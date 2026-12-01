"use client";

import {
  type HazardTypeDto,
  type HazardTypeListDto,
  RISK_ASSESSMENT_LIMITS,
} from "@hse/shared";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { FormDialog } from "@/modules/workforce/workforce-ui";

import { hazardTypesService } from "./risk-assessments.service";

/** O-189: the company list of hazard types. */
export function HazardTypesScreen() {
  const t = useTranslations("riskAssessments.settings");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const [list, setList] = useState<HazardTypeListDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<HazardTypeDto | "new" | null>(null);

  const load = useCallback(() => {
    hazardTypesService.list().then(setList, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  }, [errorMessage]);

  useEffect(load, [load]);

  const act = (work: Promise<void>) => {
    work.then(load, (failure: unknown) => {
      setError(errorMessage(failure));
    });
  };

  if (!list) {
    return error ? (
      <Alert tone="danger">{error}</Alert>
    ) : (
      <div className="flex items-center gap-3" role="status">
        <Spinner />
        {tc("loading")}
      </div>
    );
  }
  const manage = list.canManage && !readOnly;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        {manage && list.items.length < RISK_ASSESSMENT_LIMITS.hazardTypesMax ? (
          <Button
            onClick={() => {
              setEditing("new");
            }}
          >
            <Plus aria-hidden className="size-5" />
            {t("add")}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t("intro")}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <ul className="flex flex-col gap-2">
        {list.items.map((item, index) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3"
          >
            <div className="flex min-w-48 flex-1 flex-col">
              <span className="font-medium">{item.nameEn ?? item.nameAr}</span>
              {item.nameAr ? (
                <span
                  lang="ar"
                  dir="rtl"
                  className="text-sm text-muted-foreground"
                >
                  {item.nameAr}
                </span>
              ) : null}
            </div>
            {!item.active ? (
              <span className="rounded-full border border-border px-2 text-xs">
                {t("inactive")}
              </span>
            ) : null}
            {item.inUse ? (
              <span className="rounded-full border border-border px-2 text-xs">
                {t("inUse")}
              </span>
            ) : null}
            {manage ? (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  aria-label={t("moveUp")}
                  disabled={index === 0}
                  className="inline-flex size-10 items-center justify-center rounded-lg border border-border disabled:opacity-40"
                  onClick={() => {
                    act(hazardTypesService.move(item.id, "up"));
                  }}
                >
                  <ArrowUp aria-hidden className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={t("moveDown")}
                  disabled={index === list.items.length - 1}
                  className="inline-flex size-10 items-center justify-center rounded-lg border border-border disabled:opacity-40"
                  onClick={() => {
                    act(hazardTypesService.move(item.id, "down"));
                  }}
                >
                  <ArrowDown aria-hidden className="size-4" />
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditing(item);
                  }}
                >
                  {tc("edit")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    act(hazardTypesService.setActive(item.id, !item.active));
                  }}
                >
                  {item.active ? t("deactivate") : t("reactivate")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {editing ? (
        <HazardTypeDialog
          item={editing === "new" ? null : editing}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function HazardTypeDialog({
  item,
  onClose,
  onSaved,
}: {
  item: HazardTypeDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("riskAssessments.settings");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const ids = useId();
  const [nameEn, setNameEn] = useState(item?.nameEn ?? "");
  const [nameAr, setNameAr] = useState(item?.nameAr ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <FormDialog
      open
      title={item ? t("edit") : t("add")}
      error={error}
      saving={saving}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        const body = {
          nameEn: nameEn.trim() || null,
          nameAr: nameAr.trim() || null,
        };
        (item
          ? hazardTypesService.update(item.id, body)
          : hazardTypesService.create(body)
        )
          .then(onSaved, (failure: unknown) => {
            setError(errorMessage(failure));
          })
          .finally(() => {
            setSaving(false);
          });
      }}
    >
      <FormField id={`${ids}-en`} label={t("nameEn")}>
        <Input
          id={`${ids}-en`}
          dir="ltr"
          value={nameEn}
          maxLength={RISK_ASSESSMENT_LIMITS.listNameMax}
          onChange={(e) => {
            setNameEn(e.target.value);
          }}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={t("nameAr")}>
        <Input
          id={`${ids}-ar`}
          dir="rtl"
          lang="ar"
          value={nameAr}
          maxLength={RISK_ASSESSMENT_LIMITS.listNameMax}
          onChange={(e) => {
            setNameAr(e.target.value);
          }}
        />
      </FormField>
    </FormDialog>
  );
}
