"use client";

import {
  type ActivityEntryDto,
  instantFromZoned,
  latestExtensionEnd,
  PERMIT_LIMITS,
  permitHasReport,
  PERMIT_OTHER_SLOT,
  type PermitCrewMemberInput,
  type PermitDto,
  type PermitFieldDef,
  type PermitReadinessIssue,
  type PermitRiskAssessmentOptionDto,
  type PermitSummaryDto,
  type PermitTransition,
  type PermitTransitionRequest,
  permitReadiness,
  type PlaceSelection,
  recheckItems,
  type WorkforceRowDto,
  zonedDateTimeInput,
  zonedIsoDate,
} from "@hse/shared";
import {
  AlertTriangle,
  Copy,
  FileText,
  Printer,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  type CommentApi,
  CommentThread,
} from "@/modules/actions/comment-thread";
import { PersonSelect } from "@/modules/actions/person-select";
import { useReadOnly } from "@/modules/billing/use-subscription-state";
import { useDateFormat } from "@/modules/i18n/use-date-format";
import { useErrorMessage } from "@/modules/i18n/use-error-message";
import { useCurrentProject } from "@/modules/projects/project-context";
import { PlacePicker } from "@/modules/projects/place-picker";
import { useActivitySentence } from "@/modules/projects/timeline-screen";
import { RecordPdfButton } from "@/modules/reports/record-pdf-button";
import { BandChip } from "@/modules/risk-assessments/risk-assessment-ui";
import { workforceService } from "@/modules/workforce/workforce.service";
import { FormDialog } from "@/modules/workforce/workforce-ui";
import { cn } from "@/utils/cn";

import {
  type AnswerMap,
  answerList,
  answerMapOf,
  ChecksForm,
} from "./checks-form";
import {
  PermitCard,
  PermitStatusChip,
  TimeLeft,
  useMinuteClock,
  usePermitText,
  usePermitZone,
  useZonedTime,
} from "./permit-ui";
import { permitHref, permitsService } from "./permits.service";

type Dialog =
  | null
  | "header"
  | "crew"
  | "links"
  | "review"
  | "activate"
  | "suspend"
  | "resume"
  | "extend"
  | "request_closure"
  | "close"
  | "cancel"
  | "action";

/** US-048 – US-052: the permit page. */
export function PermitScreen() {
  const t = useTranslations("permits.page");
  const tp = useTranslations("permits");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const router = useRouter();
  const params = useParams<{ permitId: string }>();
  const id = params.permitId;
  const { project } = useCurrentProject();
  const text = usePermitText();
  const now = useMinuteClock();
  const [permit, setPermit] = useState<PermitDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [nearby, setNearby] = useState<PermitSummaryDto[]>([]);

  useEffect(() => {
    permitsService.get(project.id, id).then(
      (dto) => {
        setPermit(dto);
        setError(null);
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
    permitsService.nearby(project.id, id).then(
      (result) => {
        setNearby(result.items);
      },
      () => {
        setNearby([]);
      },
    );
  }, [project.id, id, reload, errorMessage]);

  const run = useCallback(
    (work: () => Promise<PermitDto | void>, after?: () => void) => {
      setBusy(true);
      setActionError(null);
      work()
        .then(
          (dto) => {
            if (dto) setPermit(dto);
            else setReload((n) => n + 1);
            setDialog(null);
            setReload((n) => n + 1);
            after?.();
          },
          (failure: unknown) => {
            setActionError(errorMessage(failure));
          },
        )
        .finally(() => {
          setBusy(false);
        });
    },
    [errorMessage],
  );

  const comments: CommentApi = useMemo(
    () => ({
      comments: (before) => permitsService.comments(project.id, id, before),
      add: (body) => permitsService.addComment(project.id, id, body),
      edit: (commentId, body) =>
        permitsService.editComment(project.id, id, commentId, body),
    }),
    [project.id, id],
  );

  if (!permit)
    return error ? (
      <Alert tone="danger">{error}</Alert>
    ) : (
      <div className="flex items-center gap-3" role="status">
        <Spinner />
        {tc("loading")}
      </div>
    );

  const p = permit;
  const move = (body: PermitTransitionRequest) => {
    run(() => permitsService.transition(project.id, p.id, body));
  };
  const allowed = (name: PermitTransition) =>
    p.transitions.includes(name) && !readOnly;
  const lastSuspension = p.suspensions[p.suspensions.length - 1];
  const showClock =
    p.effectiveStatus === "active" || p.effectiveStatus === "approved";

  return (
    <div className="flex flex-col gap-4 pb-24">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="text-sm font-medium text-muted-foreground">
            {p.reference}
          </bdi>
          <PermitStatusChip item={p} />
          {showClock ? <TimeLeft endsAt={p.endsAt} now={now} /> : null}
        </div>
        <h1 className="text-2xl font-semibold">{text(p.templateName)}</h1>
        <p className="text-sm text-muted-foreground">
          {t("version", { version: p.templateVersionNo })}
          {p.currentTemplateVersionNo !== null &&
          p.currentTemplateVersionNo !== p.templateVersionNo
            ? ` · ${t("currentVersion", { version: p.currentTemplateVersionNo })}`
            : ""}
        </p>
      </div>

      <Banners
        permit={p}
        suspensionReason={
          lastSuspension?.resumedAt === null ? lastSuspension.reason : null
        }
      />
      {actionError && dialog === null ? (
        <Alert tone="danger">{actionError}</Alert>
      ) : null}

      <RecordPdfButton
        reportKey="permits.record"
        recordId={p.id}
        available={permitHasReport(p)}
      />

      <ActionBar
        permit={p}
        allowed={allowed}
        busy={busy}
        onDialog={setDialog}
        onMove={move}
        onReview={() => {
          if (p.reviewStartedBy === null)
            void permitsService
              .reviewStart(project.id, p.id)
              .catch(() => undefined);
          setDialog("review");
        }}
        onCopy={() => {
          run(async () => {
            const copy = await permitsService.create(project.id, {
              copyFrom: p.id,
            });
            router.push(permitHref(project.id, copy.id));
          });
        }}
        readOnly={readOnly}
      />

      {p.readiness.length > 0 && p.canEdit ? (
        <Readiness issues={p.readiness} permit={p} />
      ) : null}
      {p.status === "draft" && p.canEdit && p.readiness.length === 0 ? (
        <Alert tone="success">{t("ready")}</Alert>
      ) : null}

      <Details
        permit={p}
        onEdit={p.canEdit && !readOnly ? () => setDialog("header") : null}
      />

      <Section
        title={t("crew")}
        action={
          p.canEditCrew && !readOnly
            ? { label: t("editCrew"), onClick: () => setDialog("crew") }
            : null
        }
      >
        {p.crew.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noCrew")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {p.crew.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{member.name}</span>
                {member.company ? (
                  <span className="text-sm text-muted-foreground">
                    {member.company}
                  </span>
                ) : null}
                {member.warnings.map((w) => (
                  <span
                    key={w}
                    className="inline-flex items-center gap-1 text-xs font-medium text-warning-foreground"
                  >
                    <AlertTriangle aria-hidden className="size-3.5" />
                    {t(`crewWarnings.${w}`)}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {p.content.riskAssessment !== "not_used" ? (
        <Section
          title={t("riskAssessments")}
          action={
            (p.canEdit || p.canRelink) && !readOnly
              ? { label: t("editLinks"), onClick: () => setDialog("links") }
              : null
          }
        >
          {p.riskAssessments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {p.content.riskAssessment === "required"
                ? t("raRequired")
                : t("noLinks")}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {p.riskAssessments.map((ra) => (
                <li
                  key={ra.revisionId}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Link
                    href={`/projects/${project.id}/risk-assessments/${ra.revisionId}`}
                    className="underline"
                  >
                    <bdi dir="ltr">{ra.reference}</bdi>
                  </Link>
                  <span>{ra.title}</span>
                  {ra.highestResidual ? (
                    <BandChip band={ra.highestResidual} />
                  ) : null}
                  {ra.problem ? (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-danger">
                      <ShieldAlert aria-hidden className="size-4" />
                      {t(`raProblem.${ra.problem}`)}
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {t("raInForce")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : null}

      <RequestChecks
        permit={p}
        projectId={project.id}
        editable={p.canEdit && !readOnly}
        onSaved={setPermit}
      />

      <Attachments
        permit={p}
        projectId={project.id}
        onChanged={() => setReload((n) => n + 1)}
      />

      <Approvals permit={p} />

      <WorkRecord permit={p} />

      {nearby.length > 0 ? (
        <Section title={t("nearby")}>
          <p className="text-sm text-muted-foreground">{t("nearbyHint")}</p>
          <ul className="flex flex-col gap-2">
            {nearby.map((item) => (
              <PermitCard key={item.id} item={item} now={now} />
            ))}
          </ul>
        </Section>
      ) : null}

      {p.actions.length > 0 ? (
        <Section title={t("actions")}>
          <ul className="flex flex-col gap-1">
            {p.actions.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/projects/${project.id}/actions/${a.id}`}
                  className="underline"
                >
                  <bdi dir="ltr">{a.reference}</bdi>
                </Link>{" "}
                <span className="text-sm text-muted-foreground">
                  {a.voided
                    ? t("actionVoided")
                    : tp(`actionStatus.${a.status as "open"}`)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <section className="flex flex-col gap-2 print:hidden">
        <h2 className="text-lg font-semibold">{t("comments")}</h2>
        {p.canComment ? null : (
          <p className="text-sm text-muted-foreground">{t("commentsLocked")}</p>
        )}
        <CommentThread projectId={project.id} actionId={p.id} api={comments} />
      </section>

      <History projectId={project.id} id={p.id} reloadKey={reload} />

      {dialog === "header" ? (
        <HeaderDialog
          permit={p}
          projectId={project.id}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onSave={(body) =>
            run(() =>
              permitsService.update(project.id, p.id, {
                ...body,
                version: p.version,
              }),
            )
          }
        />
      ) : null}
      {dialog === "crew" ? (
        <CrewDialog
          permit={p}
          projectId={project.id}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onSave={(crew) =>
            run(() => permitsService.setCrew(project.id, p.id, p.version, crew))
          }
        />
      ) : null}
      {dialog === "links" ? (
        <LinksDialog
          permit={p}
          projectId={project.id}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onSave={(ids) =>
            run(() =>
              permitsService.setRiskAssessments(
                project.id,
                p.id,
                p.version,
                ids,
              ),
            )
          }
        />
      ) : null}
      {dialog === "review" ? (
        <ReviewDialog
          permit={p}
          nearby={nearby}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onMove={move}
        />
      ) : null}
      {dialog === "activate" ? (
        <ActivateDialog
          permit={p}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onMove={move}
        />
      ) : null}
      {dialog === "resume" || dialog === "extend" ? (
        <RecheckDialog
          permit={p}
          mode={dialog}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onMove={move}
        />
      ) : null}
      {dialog === "close" ? (
        <CloseDialog
          permit={p}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onMove={move}
        />
      ) : null}
      {dialog === "suspend" ||
      dialog === "cancel" ||
      dialog === "request_closure" ? (
        <TextDialog
          title={t(`${dialog}Title`)}
          label={dialog === "request_closure" ? t("closureNote") : t("reason")}
          submitLabel={t(`transitions.${dialog}`)}
          tone={dialog === "request_closure" ? "primary" : "danger"}
          min={dialog === "request_closure" ? 0 : PERMIT_LIMITS.reasonMin}
          max={
            dialog === "cancel"
              ? PERMIT_LIMITS.reasonMax
              : PERMIT_LIMITS.shortReasonMax
          }
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onSave={(value) => {
            if (dialog === "suspend") move({ to: "suspend", reason: value });
            else if (dialog === "cancel") move({ to: "cancel", reason: value });
            else move({ to: "request_closure", note: value || null });
          }}
        />
      ) : null}
      {dialog === "action" ? (
        <RaiseActionDialog
          permit={p}
          projectId={project.id}
          busy={busy}
          error={actionError}
          onClose={() => setDialog(null)}
          onSave={(body) =>
            run(() => permitsService.raiseAction(project.id, p.id, body))
          }
        />
      ) : null}
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onClick: () => void } | null;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action ? (
          <Button
            variant="secondary"
            onClick={action.onClick}
            className="print:hidden"
          >
            {action.label}
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Banners({
  permit: p,
  suspensionReason,
}: {
  permit: PermitDto;
  suspensionReason: string | null;
}) {
  const t = useTranslations("permits.page");
  const zoned = useZonedTime();
  const { dateTime } = useDateFormat();
  const banners: {
    tone: "danger" | "warning" | "info" | "success";
    text: string;
  }[] = [];
  if (p.changesRequested)
    banners.push({
      tone: "warning",
      text: t("changesRequestedBanner", {
        name: p.changesRequested.by?.name ?? "",
        reason: p.changesRequested.reason,
      }),
    });
  if (p.rejected)
    banners.push({
      tone: "danger",
      text: t("rejectedBanner", { reason: p.rejectedReason ?? "" }),
    });
  if (p.cancelled)
    banners.push({
      tone: "info",
      text: t("cancelledBanner", { reason: p.cancelReason ?? "" }),
    });
  if (p.suspended && suspensionReason)
    banners.push({
      tone: "warning",
      text: t("suspendedBanner", { reason: suspensionReason }),
    });
  if (p.inForce)
    banners.push({
      tone: "success",
      text: t("inForceBanner", {
        name: p.activatedBy?.name ?? "",
        at: dateTime(p.activatedAt),
        end: zoned(p.endsAt),
      }),
    });
  if (p.effectiveStatus === "approved" && p.startsAt !== null)
    banners.push({
      tone: "info",
      text: t("readyToIssue", {
        at: zoned(p.startsAt - PERMIT_LIMITS.activationEarlyMinutes * 60_000),
      }),
    });
  if (p.effectiveStatus === "expired" && p.activatedAt !== null)
    banners.push({ tone: "danger", text: t("expiredOpenBanner") });
  if (p.effectiveStatus === "closed")
    banners.push({
      tone: "info",
      text:
        p.expiredAt !== null
          ? t("closedOutBanner", { name: p.closedBy?.name ?? "" })
          : t("closedBanner", { name: p.closedBy?.name ?? "" }),
    });
  if (p.closureRequested)
    banners.push({
      tone: "info",
      text: t("closureRequestedBanner", { note: p.closureRequestNote ?? "" }),
    });
  if (p.riskAssessmentAttention)
    banners.push({ tone: "warning", text: t("raAttentionBanner") });
  if (p.noEligibleApprover)
    banners.push({ tone: "danger", text: t("noEligibleBanner") });
  if (
    p.accepting === false &&
    (p.effectiveStatus === "approved" || p.effectiveStatus === "active")
  )
    banners.push({ tone: "warning", text: t("projectNotWorking") });
  return (
    <>
      {banners.map((b, i) => (
        <Alert key={i} tone={b.tone}>
          {b.text}
        </Alert>
      ))}
    </>
  );
}

function ActionBar({
  permit: p,
  allowed,
  busy,
  onDialog,
  onMove,
  onReview,
  onCopy,
  readOnly,
}: {
  permit: PermitDto;
  allowed: (name: PermitTransition) => boolean;
  busy: boolean;
  onDialog: (d: Dialog) => void;
  onMove: (body: PermitTransitionRequest) => void;
  onReview: () => void;
  onCopy: () => void;
  readOnly: boolean;
}) {
  const t = useTranslations("permits.page");
  const buttons: React.ReactNode[] = [];
  if (allowed("submit"))
    buttons.push(
      <Button
        key="submit"
        disabled={busy || p.readiness.length > 0}
        onClick={() => onMove({ to: "submit", version: p.version })}
      >
        {t("transitions.submit")}
      </Button>,
    );
  if (allowed("approve_step"))
    buttons.push(
      <Button key="review" disabled={busy} onClick={onReview}>
        {t("transitions.review")}
      </Button>,
    );
  if (allowed("activate") && p.accepting)
    buttons.push(
      <Button
        key="activate"
        disabled={busy}
        onClick={() => onDialog("activate")}
      >
        {t("transitions.activate")}
      </Button>,
    );
  if (allowed("resume") && p.accepting)
    buttons.push(
      <Button key="resume" disabled={busy} onClick={() => onDialog("resume")}>
        {t("transitions.resume")}
      </Button>,
    );
  if (allowed("close"))
    buttons.push(
      <Button key="close" disabled={busy} onClick={() => onDialog("close")}>
        {p.effectiveStatus === "expired"
          ? t("transitions.closeOut")
          : t("transitions.close")}
      </Button>,
    );
  if (allowed("extend") && p.accepting)
    buttons.push(
      <Button
        key="extend"
        variant="secondary"
        disabled={busy}
        onClick={() => onDialog("extend")}
      >
        {t("transitions.extend")}
      </Button>,
    );
  if (allowed("request_closure"))
    buttons.push(
      <Button
        key="rc"
        variant="secondary"
        disabled={busy}
        onClick={() => onDialog("request_closure")}
      >
        {t("transitions.request_closure")}
      </Button>,
    );
  if (allowed("suspend"))
    buttons.push(
      <Button
        key="suspend"
        variant="danger"
        disabled={busy}
        onClick={() => onDialog("suspend")}
      >
        {t("transitions.suspend")}
      </Button>,
    );
  if (allowed("withdraw"))
    buttons.push(
      <Button
        key="withdraw"
        variant="secondary"
        disabled={busy}
        onClick={() => onMove({ to: "withdraw" })}
      >
        {t("transitions.withdraw")}
      </Button>,
    );
  if (allowed("cancel"))
    buttons.push(
      <Button
        key="cancel"
        variant="secondary"
        disabled={busy}
        onClick={() => onDialog("cancel")}
      >
        {t("transitions.cancel")}
      </Button>,
    );
  if (p.canRaiseActions && !readOnly)
    buttons.push(
      <Button
        key="action"
        variant="secondary"
        disabled={busy}
        onClick={() => onDialog("action")}
      >
        {t("raiseAction")}
      </Button>,
    );
  if (p.access.request && !readOnly && p.status !== "draft")
    buttons.push(
      <Button key="copy" variant="secondary" disabled={busy} onClick={onCopy}>
        <Copy aria-hidden className="size-4" />
        {t("copy")}
      </Button>,
    );
  buttons.push(
    <Button key="print" variant="secondary" onClick={() => window.print()}>
      <Printer aria-hidden className="size-4" />
      {t("print")}
    </Button>,
  );
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap gap-2 border-t border-border bg-background p-3 sm:static sm:border-0 sm:bg-transparent sm:p-0 print:hidden">
      {buttons}
      {p.access.approve &&
      !p.access.signer &&
      p.access.signerBlock &&
      p.effectiveStatus === "pending" ? (
        <p className="w-full text-sm text-muted-foreground">
          {t(`signerBlock.${p.access.signerBlock}`)}
        </p>
      ) : null}
    </div>
  );
}

function Readiness({
  issues,
  permit: p,
}: {
  issues: PermitReadinessIssue[];
  permit: PermitDto;
}) {
  const t = useTranslations("permits.readiness");
  const text = usePermitText();
  const label = (issue: PermitReadinessIssue) => {
    const field = p.content.fields.find((f) => f.key === issue.key);
    const slot = p.content.slots.find((s) => s.key === issue.key);
    const item = Object.values(p.content.stages)
      .flat()
      .flatMap((s) => s.items)
      .find((i) => i.key === issue.key);
    const name = field
      ? text(field.label)
      : slot
        ? text(slot.name)
        : item
          ? text(item.text)
          : "";
    return t(issue.code, { name, hours: p.content.validity.maxHours });
  };
  return (
    <Alert tone="warning">
      <p className="font-medium">{t("title")}</p>
      <ul className="list-disc ps-5">
        {issues.map((issue, i) => (
          <li key={i}>{label(issue)}</li>
        ))}
      </ul>
    </Alert>
  );
}

function fieldDisplay(
  field: PermitFieldDef,
  value: unknown,
  text: (t: { en: string; ar: string }) => string,
  yes: string,
  no: string,
  zoned: (n: number) => string,
) {
  if (value === null || value === undefined || value === "") return "—";
  switch (field.kind) {
    case "yes_no":
      return value === true ? yes : no;
    case "choice": {
      const option = field.options?.find((o) => o.key === value);
      return option ? text(option.label) : String(value);
    }
    case "datetime":
      return typeof value === "number" ? zoned(value) : "—";
    case "number":
      return `${String(value)}${field.unit ? ` ${field.unit}` : ""}`;
    default:
      return String(value);
  }
}

function Details({
  permit: p,
  onEdit,
}: {
  permit: PermitDto;
  onEdit: (() => void) | null;
}) {
  const t = useTranslations("permits.page");
  const tk = useTranslations("permits.checks.answers");
  const text = usePermitText();
  const zoned = useZonedTime();
  const duration =
    p.startsAt !== null && p.endsAt !== null ? p.endsAt - p.startsAt : null;
  const rows: [string, string][] = [
    [t("description"), p.description || "—"],
    [t("place"), p.placeName ?? "—"],
    [t("starts"), zoned(p.startsAt)],
    [t("ends"), zoned(p.endsAt)],
    ...(p.originalEndsAt !== null && p.originalEndsAt !== p.endsAt
      ? ([[t("originalEnd"), zoned(p.originalEndsAt)]] as [string, string][])
      : []),
    [
      t("duration"),
      duration === null
        ? "—"
        : t("hoursValue", {
            hours: Math.round((duration / 3_600_000) * 10) / 10,
          }),
    ],
    [t("requester"), p.requester?.name ?? "—"],
    [t("personInCharge"), p.personInCharge?.name ?? "—"],
    [t("contractor"), p.contractor ?? "—"],
    [t("equipment"), p.equipment ?? "—"],
    ...p.content.fields.map(
      (f) =>
        [
          text(f.label),
          fieldDisplay(
            f,
            p.fieldValues[f.key],
            text,
            tk("yes"),
            tk("no"),
            (n) => zoned(n),
          ),
        ] as [string, string],
    ),
  ];
  return (
    <Section
      title={t("details")}
      action={onEdit ? { label: t("edit"), onClick: onEdit } : null}
    >
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-wrap">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function RequestChecks({
  permit: p,
  projectId,
  editable,
  onSaved,
}: {
  permit: PermitDto;
  projectId: string;
  editable: boolean;
  onSaved: (dto: PermitDto) => void;
}) {
  const t = useTranslations("permits.page");
  const errorMessage = useErrorMessage();
  const [answers, setAnswers] = useState<AnswerMap>(() =>
    answerMapOf(p.checks, "request"),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (p.content.stages.request.length === 0) return null;
  return (
    <Section title={t("requestChecks")}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <ChecksForm
        sections={p.content.stages.request}
        answers={editable ? answers : answerMapOf(p.checks, "request")}
        readOnly={!editable}
        onChange={setAnswers}
      />
      {editable ? (
        <div>
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              permitsService
                .saveRequestChecks(
                  projectId,
                  p.id,
                  p.version,
                  answerList(answers),
                )
                .then(
                  (dto) => {
                    setError(null);
                    onSaved(dto);
                  },
                  (failure: unknown) => {
                    setError(errorMessage(failure));
                  },
                )
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            {t("saveChecks")}
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

function Attachments({
  permit: p,
  projectId,
  onChanged,
}: {
  permit: PermitDto;
  projectId: string;
  onChanged: () => void;
}) {
  const t = useTranslations("permits.page");
  const text = usePermitText();
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const ids = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const slots = [
    ...p.content.slots.map((s) => ({
      key: s.key,
      name: text(s.name),
      required: s.required,
    })),
    { key: PERMIT_OTHER_SLOT, name: t("otherFiles"), required: false },
  ];
  const open = (fileId: string) => {
    permitsService.file(projectId, p.id, fileId).then(
      (blob) => {
        window.open(URL.createObjectURL(blob), "_blank", "noopener");
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
  };
  return (
    <Section title={t("attachments")}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-col gap-3">
        {slots.map((slot) => {
          const files = p.files.filter((f) => f.slot === slot.key);
          if (
            slot.key === PERMIT_OTHER_SLOT &&
            files.length === 0 &&
            !p.canAddFiles
          )
            return null;
          return (
            <div key={slot.key} className="flex flex-col gap-1">
              <p className="font-medium">
                {slot.name}{" "}
                <span className="text-sm text-muted-foreground">
                  {slot.required ? t("requiredSlot") : t("optionalSlot")}
                </span>
              </p>
              {files.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("noFiles")}</p>
              ) : null}
              <ul className="flex flex-col gap-1">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center gap-2">
                    <FileText aria-hidden className="size-4" />
                    <button
                      type="button"
                      className="text-start underline"
                      onClick={() => open(f.id)}
                    >
                      {f.fileName}
                    </button>
                    {f.canRemove && !readOnly ? (
                      <button
                        type="button"
                        aria-label={t("removeFile", { name: f.fileName })}
                        className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted print:hidden"
                        onClick={() => {
                          permitsService
                            .removeFile(projectId, p.id, f.id)
                            .then(onChanged, (failure: unknown) => {
                              setError(errorMessage(failure));
                            });
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {p.canAddFiles && !readOnly ? (
                <label
                  htmlFor={`${ids}-${slot.key}`}
                  className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted print:hidden"
                >
                  <Upload aria-hidden className="size-4" />
                  {busy ? t("uploading") : t("addFile")}
                  <input
                    id={`${ids}-${slot.key}`}
                    type="file"
                    className="sr-only"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = "";
                      if (!picked) return;
                      setBusy(true);
                      permitsService
                        .upload(projectId, p.id, picked, slot.key)
                        .then(onChanged, (failure: unknown) => {
                          setError(errorMessage(failure));
                        })
                        .finally(() => {
                          setBusy(false);
                        });
                    }}
                  />
                </label>
              ) : null}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function Approvals({ permit: p }: { permit: PermitDto }) {
  const t = useTranslations("permits.page");
  const tr = useTranslations("roles");
  const text = usePermitText();
  const { dateTime } = useDateFormat();
  const current = p.approvals.filter((a) => a.round === p.round && !a.voided);
  const earlier = p.approvals.filter((a) => a.voided || a.round !== p.round);
  return (
    <Section title={t("approvals")}>
      <ol className="flex flex-col gap-2">
        {p.content.steps.map((step, index) => {
          const decision = current.find(
            (a) => a.stepIndex === index && a.decision === "approved",
          );
          const state = decision
            ? "approved"
            : p.effectiveStatus === "pending" &&
                p.currentStep === index &&
                !p.rejected &&
                !p.cancelled
              ? p.underReview
                ? "underReview"
                : "waiting"
              : "notYet";
          return (
            <li
              key={step.key}
              className={cn(
                "rounded-lg border p-3",
                state === "approved" ? "border-success/40" : "border-border",
              )}
            >
              <p className="font-medium">
                {t("stepTitle", { index: index + 1, name: text(step.name) })} ·{" "}
                <span className="text-sm">
                  {t(`stepState.${state}`, {
                    name: p.reviewStartedBy?.name ?? "",
                  })}
                </span>
              </p>
              <p className="text-sm text-muted-foreground">
                {step.roles
                  .map((r) => tr(r as "worker"))
                  .join(t("listSeparator"))}
              </p>
              {decision ? (
                <div className="mt-1 text-sm">
                  <p>
                    {t("signedBy", {
                      name: decision.by?.name ?? "",
                      at: dateTime(decision.at),
                    })}
                  </p>
                  {decision.comment ? (
                    <p className="text-muted-foreground">{decision.comment}</p>
                  ) : null}
                  {decision.conditions.length > 0 ? (
                    <ul className="list-disc ps-5">
                      {decision.conditions.map((c) => (
                        <li key={c.id}>{t("condition", { text: c.text })}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {earlier.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer">
            {t("earlierDecisions", { count: earlier.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {earlier.map((a) => (
              <li key={a.id}>
                {t(`decision.${a.decision}`, {
                  name: a.by?.name ?? "",
                  round: a.round,
                  at: dateTime(a.at),
                })}
                {a.comment ? ` — ${a.comment}` : ""}
                {a.voided ? ` (${t("voided")})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Section>
  );
}

function WorkRecord({ permit: p }: { permit: PermitDto }) {
  const t = useTranslations("permits.page");
  const tk = useTranslations("permits.checks.answers");
  const text = usePermitText();
  const zoned = useZonedTime();
  const { dateTime } = useDateFormat();
  const items = new Map(
    Object.values(p.content.stages)
      .flat()
      .flatMap((s) => s.items)
      .map((i) => [i.key, i]),
  );
  const occasions = [...new Set(p.checks.map((c) => c.occasion))].filter(
    (o) => o !== "request",
  );
  if (
    occasions.length === 0 &&
    p.extensions.length === 0 &&
    p.suspensions.length === 0
  )
    return null;
  const occasionTitle = (o: string) => {
    const [kind, n] = o.split("-");
    return t(`occasion.${kind as "activation"}`, { n: n ?? "" });
  };
  return (
    <Section title={t("workRecord")}>
      {occasions.map((o) => {
        const rows = p.checks.filter((c) => c.occasion === o);
        return (
          <div key={o} className="flex flex-col gap-1">
            <p className="font-medium">
              {occasionTitle(o)} ·{" "}
              <span className="text-sm text-muted-foreground">
                {t("byAt", {
                  name: rows[0]?.by?.name ?? "",
                  at: dateTime(rows[0]?.at ?? null),
                })}
              </span>
            </p>
            <ul className="flex flex-col gap-0.5 text-sm">
              {rows.map((c) => {
                const item = items.get(c.key);
                const value =
                  c.reading !== null
                    ? `${String(c.reading)}${item?.unit ? ` ${item.unit}` : ""}`
                    : c.answer
                      ? tk(c.answer)
                      : (c.note ?? "");
                return (
                  <li key={c.key} className="flex flex-wrap gap-2">
                    <span>{item ? text(item.text) : c.key}</span>
                    <bdi
                      dir="ltr"
                      className={cn("font-medium", !c.passed && "text-danger")}
                    >
                      {value}
                    </bdi>
                    {!c.passed ? (
                      <span className="text-danger">{t("failedCheck")}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {p.suspensions.map((s) => (
        <p key={s.id} className="text-sm">
          {t("suspensionLine", {
            name: s.suspendedBy?.name ?? "",
            at: dateTime(s.suspendedAt),
            reason: s.reason,
          })}
          {s.resumedAt !== null
            ? ` ${t("resumedLine", { name: s.resumedBy?.name ?? "", at: dateTime(s.resumedAt) })}`
            : ""}
        </p>
      ))}
      {p.extensions.map((e) => (
        <p key={e.id} className="text-sm">
          {t("extensionLine", {
            name: e.by?.name ?? "",
            from: zoned(e.fromEndsAt),
            to: zoned(e.toEndsAt),
            reason: e.reason,
          })}
        </p>
      ))}
      {p.closingNote ? (
        <p className="text-sm">{t("closingNote", { note: p.closingNote })}</p>
      ) : null}
    </Section>
  );
}

function History({
  projectId,
  id,
  reloadKey,
}: {
  projectId: string;
  id: string;
  reloadKey: number;
}) {
  const t = useTranslations("permits.page");
  const sentence = useActivitySentence();
  const { dateTime } = useDateFormat();
  const [items, setItems] = useState<ActivityEntryDto[] | null>(null);
  useEffect(() => {
    permitsService.history(projectId, id, null).then(
      (page) => {
        setItems(page.items);
      },
      () => {
        setItems([]);
      },
    );
  }, [projectId, id, reloadKey]);
  if (!items || items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 print:hidden">
      <h2 className="text-lg font-semibold">{t("history")}</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((entry) => (
          <li key={entry.id}>
            <span className="text-muted-foreground">
              {dateTime(entry.occurredAt)}
            </span>{" "}
            {sentence(entry)}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- Dialogs -----------------------------------------------------------------------------

function TextDialog({
  title,
  label,
  submitLabel,
  tone,
  min,
  max,
  busy,
  error,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  submitLabel: string;
  tone: "primary" | "danger";
  min: number;
  max: number;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (value: string) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [value, setValue] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={title}
      error={local ?? error}
      saving={busy}
      tone={tone}
      submitLabel={submitLabel}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (value.trim().length < min) {
          setLocal(t("tooShort", { min }));
          return;
        }
        setLocal(null);
        onSave(value.trim());
      }}
    >
      <FormField id={`${ids}-text`} label={label} required={min > 0}>
        <Textarea
          id={`${ids}-text`}
          rows={4}
          value={value}
          maxLength={max}
          onChange={(e) => setValue(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function HeaderDialog({
  permit: p,
  projectId,
  busy,
  error,
  onClose,
  onSave,
}: {
  permit: PermitDto;
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: {
    description: string;
    place: PlaceSelection;
    startsAt: number | null;
    endsAt: number | null;
    personInChargeId: string | null;
    contractor: string | null;
    equipment: string | null;
    fieldValues: Record<string, string | number | boolean | null>;
  }) => void;
}) {
  const t = useTranslations("permits.page");
  const tk = useTranslations("permits.checks.answers");
  const tc = useTranslations("common");
  const text = usePermitText();
  const zone = usePermitZone();
  const ids = useId();
  const [description, setDescription] = useState(p.description);
  const [place, setPlace] = useState<PlaceSelection>({
    areaId: p.areaId,
    locationId: p.locationId,
    workZoneId: p.workZoneId,
  });
  const [start, setStart] = useState(
    p.startsAt !== null ? zonedDateTimeInput(p.startsAt, zone) : "",
  );
  const [end, setEnd] = useState(
    p.endsAt !== null ? zonedDateTimeInput(p.endsAt, zone) : "",
  );
  const [pic, setPic] = useState(p.personInCharge?.id ?? "");
  const [contractor, setContractor] = useState(p.contractor ?? "");
  const [equipment, setEquipment] = useState(p.equipment ?? "");
  const [values, setValues] = useState(p.fieldValues);
  const [local, setLocal] = useState<string | null>(null);
  const startsAt = start ? instantFromZoned(start, zone) : null;
  const endsAt = end ? instantFromZoned(end, zone) : null;
  const hours =
    startsAt !== null && endsAt !== null
      ? (endsAt - startsAt) / 3_600_000
      : null;
  return (
    <FormDialog
      open
      title={t("editTitle")}
      error={local ?? error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (hours !== null && hours > p.content.validity.maxHours) {
          setLocal(t("tooLong", { hours: p.content.validity.maxHours }));
          return;
        }
        setLocal(null);
        onSave({
          description: description.trim(),
          place,
          startsAt,
          endsAt,
          personInChargeId: pic || null,
          contractor: contractor.trim() || null,
          equipment: equipment.trim() || null,
          fieldValues: values,
        });
      }}
    >
      <FormField id={`${ids}-description`} label={t("description")} required>
        <Textarea
          id={`${ids}-description`}
          rows={3}
          value={description}
          maxLength={PERMIT_LIMITS.descriptionMax}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-place`} label={t("place")} required>
        <PlacePicker
          id={`${ids}-place`}
          projectId={projectId}
          value={place}
          onChange={setPlace}
          required="area"
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-start`} label={t("startsIn", { zone })} required>
          <Input
            id={`${ids}-start`}
            type="datetime-local"
            dir="ltr"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-end`} label={t("endsIn", { zone })} required>
          <Input
            id={`${ids}-end`}
            type="datetime-local"
            dir="ltr"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </FormField>
      </div>
      <p className="text-sm text-muted-foreground">
        {hours !== null
          ? t("durationHint", {
              hours: Math.round(hours * 10) / 10,
              max: p.content.validity.maxHours,
            })
          : t("maxHint", { max: p.content.validity.maxHours })}
      </p>
      <FormField id={`${ids}-pic`} label={t("personInCharge")} required>
        <PersonSelect
          id={`${ids}-pic`}
          projectId={projectId}
          value={pic}
          currentName={p.personInCharge?.name}
          onChange={(userId) => setPic(userId)}
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-contractor`} label={t("contractor")}>
          <Input
            id={`${ids}-contractor`}
            value={contractor}
            maxLength={PERMIT_LIMITS.contractorMax}
            onChange={(e) => setContractor(e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-equipment`} label={t("equipment")}>
          <Input
            id={`${ids}-equipment`}
            value={equipment}
            maxLength={PERMIT_LIMITS.equipmentMax}
            onChange={(e) => setEquipment(e.target.value)}
          />
        </FormField>
      </div>
      {p.content.fields.map((field) => {
        const fid = `${ids}-f-${field.key}`;
        const value = values[field.key];
        const set = (v: string | number | boolean | null) =>
          setValues({ ...values, [field.key]: v });
        return (
          <FormField
            key={field.key}
            id={fid}
            label={`${text(field.label)}${field.unit ? ` (${field.unit})` : ""}`}
            required={field.required}
          >
            {field.kind === "long_text" ? (
              <Textarea
                id={fid}
                rows={3}
                value={typeof value === "string" ? value : ""}
                maxLength={2000}
                onChange={(e) => set(e.target.value)}
              />
            ) : field.kind === "number" ? (
              <Input
                id={fid}
                type="number"
                dir="ltr"
                inputMode="decimal"
                value={typeof value === "number" ? value : ""}
                onChange={(e) =>
                  set(e.target.value === "" ? null : Number(e.target.value))
                }
              />
            ) : field.kind === "datetime" ? (
              <Input
                id={fid}
                type="datetime-local"
                dir="ltr"
                value={
                  typeof value === "number"
                    ? zonedDateTimeInput(value, zone)
                    : ""
                }
                onChange={(e) =>
                  set(
                    e.target.value
                      ? instantFromZoned(e.target.value, zone)
                      : null,
                  )
                }
              />
            ) : field.kind === "yes_no" ? (
              <Select
                id={fid}
                value={value === true ? "yes" : value === false ? "no" : ""}
                onChange={(e) =>
                  set(e.target.value === "" ? null : e.target.value === "yes")
                }
              >
                <option value="">—</option>
                <option value="yes">{tk("yes")}</option>
                <option value="no">{tk("no")}</option>
              </Select>
            ) : field.kind === "choice" ? (
              <Select
                id={fid}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => set(e.target.value || null)}
              >
                <option value="">—</option>
                {(field.options ?? []).map((o) => (
                  <option key={o.key} value={o.key}>
                    {text(o.label)}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id={fid}
                value={typeof value === "string" ? value : ""}
                maxLength={500}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </FormField>
        );
      })}
    </FormDialog>
  );
}

function CrewDialog({
  permit: p,
  projectId,
  busy,
  error,
  onClose,
  onSave,
}: {
  permit: PermitDto;
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (crew: PermitCrewMemberInput[]) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [crew, setCrew] = useState<
    { workforceMemberId: string | null; name: string; company: string }[]
  >(
    p.crew.map((m) => ({
      workforceMemberId: m.workforceMemberId,
      name: m.name,
      company: m.company ?? "",
    })),
  );
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<WorkforceRowDto[] | null>(null);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  useEffect(() => {
    if (search.trim().length < 2) {
      setFound(null);
      return;
    }
    const timer = window.setTimeout(() => {
      workforceService.list({ search: search.trim(), project: projectId }).then(
        (page) => setFound(page.items),
        () => setFound([]),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, projectId]);
  return (
    <FormDialog
      open
      title={t("crewTitle")}
      error={error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() =>
        onSave(
          crew.map((m) =>
            m.workforceMemberId
              ? {
                  workforceMemberId: m.workforceMemberId,
                  company: m.company || null,
                }
              : { name: m.name, company: m.company || null },
          ),
        )
      }
    >
      <ul className="flex flex-col gap-2">
        {crew.map((m, i) => (
          <li
            key={`${m.workforceMemberId ?? m.name}-${String(i)}`}
            className="flex items-center gap-2 rounded-lg border border-border p-2"
          >
            <span className="flex-1">
              {m.name}
              {m.company ? (
                <span className="text-sm text-muted-foreground">
                  {" "}
                  · {m.company}
                </span>
              ) : null}
              {m.workforceMemberId ? (
                <span className="ms-2 text-xs text-muted-foreground">
                  {t("fromWorkforce")}
                </span>
              ) : null}
            </span>
            <button
              type="button"
              aria-label={t("removeMember", { name: m.name })}
              className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
              onClick={() => setCrew(crew.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {t("crewCount", { count: crew.length, max: PERMIT_LIMITS.crewMax })}
      </p>
      <FormField id={`${ids}-search`} label={t("searchWorkforce")}>
        <Input
          id={`${ids}-search`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </FormField>
      {found && found.length > 0 ? (
        <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
          {found
            .filter((w) => !crew.some((m) => m.workforceMemberId === w.id))
            .map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  className="w-full rounded-lg border border-border p-2 text-start hover:bg-muted"
                  disabled={crew.length >= PERMIT_LIMITS.crewMax}
                  onClick={() =>
                    setCrew([
                      ...crew,
                      {
                        workforceMemberId: w.id,
                        name: w.fullName,
                        company: w.employer,
                      },
                    ])
                  }
                >
                  {w.fullName}{" "}
                  {w.employeeId ? (
                    <bdi dir="ltr" className="text-sm text-muted-foreground">
                      {w.employeeId}
                    </bdi>
                  ) : null}
                </button>
              </li>
            ))}
        </ul>
      ) : found ? (
        <p className="text-sm text-muted-foreground">{t("noWorkforce")}</p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <FormField id={`${ids}-name`} label={t("memberName")}>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={PERMIT_LIMITS.nameMax}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-company`} label={t("memberCompany")}>
          <Input
            id={`${ids}-company`}
            value={company}
            maxLength={PERMIT_LIMITS.companyMax}
            onChange={(e) => setCompany(e.target.value)}
          />
        </FormField>
        <Button
          variant="secondary"
          disabled={
            name.trim().length < PERMIT_LIMITS.nameMin ||
            crew.length >= PERMIT_LIMITS.crewMax
          }
          onClick={() => {
            setCrew([
              ...crew,
              {
                workforceMemberId: null,
                name: name.trim(),
                company: company.trim(),
              },
            ]);
            setName("");
            setCompany("");
          }}
        >
          {t("addMember")}
        </Button>
      </div>
    </FormDialog>
  );
}

function LinksDialog({
  permit: p,
  projectId,
  busy,
  error,
  onClose,
  onSave,
}: {
  permit: PermitDto;
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<
    PermitRiskAssessmentOptionDto[] | null
  >(null);
  const [picked, setPicked] = useState<string[]>(
    p.riskAssessments.filter((r) => r.usable).map((r) => r.revisionId),
  );
  useEffect(() => {
    const timer = window.setTimeout(() => {
      permitsService
        .riskAssessmentOptions(projectId, search.trim())
        .then(setOptions, () => setOptions([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [projectId, search]);
  return (
    <FormDialog
      open
      title={t("linksTitle")}
      error={error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => onSave(picked)}
    >
      {p.canRelink ? <Alert tone="info">{t("relinkHint")}</Alert> : null}
      <FormField id={`${ids}-search`} label={t("searchAssessments")}>
        <Input
          id={`${ids}-search`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </FormField>
      {options === null ? (
        <Spinner />
      ) : options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noAssessments")}</p>
      ) : (
        <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          {options.map((o) => (
            <li key={o.revisionId}>
              <Checkbox
                id={`${ids}-${o.revisionId}`}
                label={`${o.reference} · ${o.title}`}
                checked={picked.includes(o.revisionId)}
                disabled={
                  !picked.includes(o.revisionId) &&
                  picked.length >= PERMIT_LIMITS.linksMax
                }
                onChange={(e) =>
                  setPicked(
                    e.target.checked
                      ? [...picked, o.revisionId]
                      : picked.filter((x) => x !== o.revisionId),
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}

function ReviewDialog({
  permit: p,
  nearby,
  busy,
  error,
  onClose,
  onMove,
}: {
  permit: PermitDto;
  nearby: PermitSummaryDto[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onMove: (body: PermitTransitionRequest) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const text = usePermitText();
  const ids = useId();
  const [decision, setDecision] = useState<"approve" | "changes" | "reject">(
    "approve",
  );
  const [comment, setComment] = useState("");
  const [conditions, setConditions] = useState<string[]>([]);
  const [local, setLocal] = useState<string | null>(null);
  const step = p.content.steps[p.currentStep];
  return (
    <FormDialog
      open
      title={t("reviewTitle", {
        index: p.currentStep + 1,
        name: step ? text(step.name) : "",
      })}
      error={local ?? error}
      saving={busy}
      tone={decision === "reject" ? "danger" : "primary"}
      submitLabel={t(`decide.${decision}`)}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (
          decision !== "approve" &&
          comment.trim().length < PERMIT_LIMITS.reasonMin
        ) {
          setLocal(t("tooShort", { min: PERMIT_LIMITS.reasonMin }));
          return;
        }
        const kept = conditions.map((c) => c.trim()).filter(Boolean);
        if (kept.some((c) => c.length < PERMIT_LIMITS.conditionMin)) {
          setLocal(t("tooShort", { min: PERMIT_LIMITS.conditionMin }));
          return;
        }
        setLocal(null);
        if (decision === "approve")
          onMove({
            to: "approve_step",
            version: p.version,
            step: p.currentStep,
            comment: comment.trim() || null,
            conditions: kept,
          });
        else if (decision === "changes")
          onMove({ to: "request_changes", reason: comment.trim() });
        else onMove({ to: "reject", reason: comment.trim() });
      }}
    >
      <ul className="flex flex-col gap-1 text-sm">
        <li>
          {t("reviewSummary", {
            crew: p.crew.length,
            links: p.riskAssessments.length,
            files: p.files.length,
          })}
        </li>
        {p.riskAssessments.map((ra) => (
          <li key={ra.revisionId} className="flex flex-wrap items-center gap-2">
            <bdi dir="ltr">{ra.reference}</bdi> {ra.title}
            {ra.highestResidual ? <BandChip band={ra.highestResidual} /> : null}
            {ra.problem ? (
              <span className="text-danger">
                {t(`raProblem.${ra.problem}`)}
              </span>
            ) : null}
          </li>
        ))}
        {nearby.length > 0 ? (
          <li className="text-warning-foreground">
            {t("nearbyCount", { count: nearby.length })}
          </li>
        ) : null}
      </ul>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t("decisionLabel")}</legend>
        {(["approve", "changes", "reject"] as const).map((d) => (
          <label
            key={d}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border p-3",
              decision === d ? "border-primary bg-primary/5" : "border-border",
            )}
          >
            <input
              type="radio"
              name={`${ids}-decision`}
              checked={decision === d}
              onChange={() => setDecision(d)}
            />
            {t(`decide.${d}`)}
          </label>
        ))}
      </fieldset>
      <FormField
        id={`${ids}-comment`}
        label={decision === "approve" ? t("comment") : t("reason")}
        required={decision !== "approve"}
      >
        <Textarea
          id={`${ids}-comment`}
          rows={3}
          value={comment}
          maxLength={PERMIT_LIMITS.reasonMax}
          onChange={(e) => setComment(e.target.value)}
        />
      </FormField>
      {decision === "approve" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t("conditions")}</p>
          {conditions.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                aria-label={t("conditionN", { n: i + 1 })}
                value={c}
                maxLength={PERMIT_LIMITS.conditionMax}
                onChange={(e) =>
                  setConditions(
                    conditions.map((x, j) => (j === i ? e.target.value : x)),
                  )
                }
              />
              <button
                type="button"
                aria-label={t("removeCondition", { n: i + 1 })}
                className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
                onClick={() =>
                  setConditions(conditions.filter((_, j) => j !== i))
                }
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </div>
          ))}
          {conditions.length < PERMIT_LIMITS.conditionsMax ? (
            <Button
              variant="secondary"
              className="w-fit"
              onClick={() => setConditions([...conditions, ""])}
            >
              {t("addCondition")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </FormDialog>
  );
}

function ActivateDialog({
  permit: p,
  busy,
  error,
  onClose,
  onMove,
}: {
  permit: PermitDto;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onMove: (body: PermitTransitionRequest) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [briefed, setBriefed] = useState(false);
  const [now] = useState(() => Date.now());
  const issues = permitReadiness({
    content: p.content,
    stage: "activation",
    answers: answerList(answers),
    now,
    conditionIds: p.conditions.map((c) => c.id),
    confirmedConditionIds: confirmed,
    crewBriefed: briefed,
  });
  const failing = issues.some(
    (i) => i.code === "check_failed" || i.code === "reading_out_of_range",
  );
  const unusable = p.riskAssessments.filter((r) => !r.usable);
  return (
    <FormDialog
      open
      title={t("activateTitle")}
      error={error}
      saving={busy}
      submitLabel={t("transitions.activate")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() =>
        onMove({
          to: "activate",
          version: p.version,
          answers: answerList(answers),
          conditionsConfirmed: confirmed,
          crewBriefed: briefed,
        })
      }
    >
      {unusable.length > 0 ? (
        <Alert tone="danger">{t("activateRaProblem")}</Alert>
      ) : null}
      <ChecksForm
        sections={p.content.stages.activation}
        answers={answers}
        onChange={setAnswers}
      />
      {p.conditions.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">{t("conditions")}</legend>
          {p.conditions.map((c) => (
            <Checkbox
              key={c.id}
              id={`${ids}-${c.id}`}
              label={c.text}
              checked={confirmed.includes(c.id)}
              onChange={(e) =>
                setConfirmed(
                  e.target.checked
                    ? [...confirmed, c.id]
                    : confirmed.filter((x) => x !== c.id),
                )
              }
            />
          ))}
        </fieldset>
      ) : null}
      <Checkbox
        id={`${ids}-briefed`}
        label={t("crewBriefed", { count: p.crew.length })}
        checked={briefed}
        onChange={(e) => setBriefed(e.target.checked)}
      />
      {failing ? (
        <Alert tone="danger">{t("doNotStart")}</Alert>
      ) : issues.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("activationMissing", { count: issues.length })}
        </p>
      ) : (
        <Alert tone="success">{t("activationReady")}</Alert>
      )}
    </FormDialog>
  );
}

function RecheckDialog({
  permit: p,
  mode,
  busy,
  error,
  onClose,
  onMove,
}: {
  permit: PermitDto;
  mode: "resume" | "extend";
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onMove: (body: PermitTransitionRequest) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const zone = usePermitZone();
  const zoned = useZonedTime();
  const ids = useId();
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [note, setNote] = useState("");
  const current = p.endsAt ?? 0;
  const latest = latestExtensionEnd(current, p.content.validity.maxHours);
  const [end, setEnd] = useState(
    zonedDateTimeInput(
      current + 2 * 3_600_000 > latest ? latest : current + 2 * 3_600_000,
      zone,
    ),
  );
  const [local, setLocal] = useState<string | null>(null);
  const recheck = recheckItems(p.content);
  return (
    <FormDialog
      open
      title={mode === "resume" ? t("resumeTitle") : t("extendTitle")}
      error={local ?? error}
      saving={busy}
      submitLabel={t(`transitions.${mode}`)}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (mode === "resume") {
          onMove({
            to: "resume",
            version: p.version,
            answers: answerList(answers),
            note: note.trim() || null,
          });
          return;
        }
        const endsAt = instantFromZoned(end, zone);
        if (endsAt === null || endsAt <= current) {
          setLocal(t("extendLater"));
          return;
        }
        if (note.trim().length < PERMIT_LIMITS.reasonMin) {
          setLocal(t("tooShort", { min: PERMIT_LIMITS.reasonMin }));
          return;
        }
        setLocal(null);
        onMove({
          to: "extend",
          version: p.version,
          endsAt,
          reason: note.trim(),
          answers: answerList(answers),
        });
      }}
    >
      {mode === "extend" ? (
        <>
          <p className="text-sm">
            {t("extensionsUsed", {
              used: p.extensionCount,
              max: p.content.validity.maxExtensions,
            })}{" "}
            · {t("latestEnd", { at: zoned(latest) })}
          </p>
          <FormField id={`${ids}-end`} label={t("newEnd", { zone })} required>
            <Input
              id={`${ids}-end`}
              type="datetime-local"
              dir="ltr"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </FormField>
        </>
      ) : null}
      {recheck.length > 0 ? (
        <ChecksForm
          sections={p.content.stages.activation}
          answers={answers}
          onChange={setAnswers}
          only={(i) => i.recheck === true}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noRecheck")}</p>
      )}
      <FormField
        id={`${ids}-note`}
        label={mode === "extend" ? t("reason") : t("resumeNote")}
        required={mode === "extend"}
      >
        <Textarea
          id={`${ids}-note`}
          rows={3}
          value={note}
          maxLength={PERMIT_LIMITS.shortReasonMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function CloseDialog({
  permit: p,
  busy,
  error,
  onClose,
  onMove,
}: {
  permit: PermitDto;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onMove: (body: PermitTransitionRequest) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      title={
        p.effectiveStatus === "expired" ? t("closeOutTitle") : t("closeTitle")
      }
      error={error}
      saving={busy}
      submitLabel={
        p.effectiveStatus === "expired"
          ? t("transitions.closeOut")
          : t("transitions.close")
      }
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() =>
        onMove({
          to: "close",
          version: p.version,
          answers: answerList(answers),
          note: note.trim() || null,
        })
      }
    >
      <ChecksForm
        sections={p.content.stages.closure}
        answers={answers}
        onChange={setAnswers}
      />
      <FormField id={`${ids}-note`} label={t("closingNoteLabel")}>
        <Textarea
          id={`${ids}-note`}
          rows={3}
          value={note}
          maxLength={PERMIT_LIMITS.noteMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}

function RaiseActionDialog({
  permit: p,
  projectId,
  busy,
  error,
  onClose,
  onSave,
}: {
  permit: PermitDto;
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: {
    title: string;
    description: string | null;
    ownerId: string;
    dueOn: string;
  }) => void;
}) {
  const t = useTranslations("permits.page");
  const tc = useTranslations("common");
  const zone = usePermitZone();
  const ids = useId();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [owner, setOwner] = useState(p.personInCharge?.id ?? "");
  const [due, setDue] = useState(() =>
    zonedIsoDate(Date.now() + 7 * 86_400_000, zone),
  );
  const [local, setLocal] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={t("raiseActionTitle")}
      error={local ?? error}
      saving={busy}
      submitLabel={t("raiseAction")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        if (title.trim().length < 5 || !owner) {
          setLocal(t("actionMissing"));
          return;
        }
        setLocal(null);
        onSave({
          title: title.trim(),
          description: description.trim() || null,
          ownerId: owner,
          dueOn: due,
        });
      }}
    >
      <FormField id={`${ids}-title`} label={t("actionTitle")} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={150}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-description`} label={t("actionDescription")}>
        <Textarea
          id={`${ids}-description`}
          rows={3}
          value={description}
          maxLength={4000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-owner`} label={t("actionOwner")} required>
        <PersonSelect
          id={`${ids}-owner`}
          projectId={projectId}
          value={owner}
          currentName={p.personInCharge?.name}
          onChange={(userId) => setOwner(userId)}
        />
      </FormField>
      <FormField id={`${ids}-due`} label={t("actionDue")} required>
        <Input
          id={`${ids}-due`}
          type="date"
          dir="ltr"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
