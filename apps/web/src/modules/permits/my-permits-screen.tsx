"use client";

import {
  MY_PERMIT_TABS,
  type MyPermitsPageDto,
  type MyPermitTab,
} from "@hse/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { cn } from "@/utils/cn";

import { PermitCard, useMinuteClock } from "./permit-ui";
import { permitsService } from "./permits.service";

/** PLT-36 (O-230): My permits — Mine, To approve, To issue / close. */
export function MyPermitsScreen() {
  const t = useTranslations("permits.mine");
  const errorMessage = useErrorMessage();
  const params = useSearchParams();
  const router = useRouter();
  const now = useMinuteClock();
  const asked = params.get("tab");
  const tab: MyPermitTab = MY_PERMIT_TABS.includes(asked as MyPermitTab)
    ? (asked as MyPermitTab)
    : "mine";
  const [page, setPage] = useState<MyPermitsPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    permitsService.mine(tab).then(
      (result) => {
        setPage(result);
        setError(null);
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
  }, [tab, errorMessage]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <div className="flex flex-wrap gap-2" role="tablist">
        {MY_PERMIT_TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => {
              router.replace(`/permits?tab=${name}`);
            }}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium",
              tab === name
                ? "border-primary bg-primary text-white"
                : "border-border hover:bg-muted",
            )}
          >
            {t(`tabs.${name}`)}
            {page ? (
              <span className="tabular-nums">{page.counts[name]}</span>
            ) : null}
          </button>
        ))}
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        <Spinner />
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t(`empty.${tab}`)}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {page.items.map((item) => (
            <PermitCard key={item.id} item={item} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
