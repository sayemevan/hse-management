"use client";

import {
  addIsoMonths,
  type ActivityEntryDto,
  type HazardTypeDto,
  RISK_ASSESSMENT_LIMITS,
  RISK_BAND_KEYS,
  type RiskAssessmentCompareDto,
  type RiskAssessmentDto,
  type RiskAssessmentRevisionDto,
  type RiskAssessmentTransition,
  type RiskBandKey,
  type RiskMatrix,
  type RiskTeamMemberInput,
  zonedIsoDate,
} from "@hse/shared";
import { AlertOctagon, FileText, Printer, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { useActivitySentence } from "@/modules/projects/timeline-screen";
import { riskMatrixService } from "@/modules/safety-events/safety-events.service";
import { useCompany } from "@/modules/tenant/tenant-provider";
import { FormDialog } from "@/modules/workforce/workforce-ui";

import {
  AssessmentStatusChip,
  BandChip,
  useHazardTypeName,
} from "./risk-assessment-ui";
import {
  assessmentHref,
  hazardTypesService,
  riskAssessmentsService,
} from "./risk-assessments.service";
import { RatingText, WorksheetEditor } from "./worksheet-editor";

type Dialog =
  | null
  | "header"
  | "team"
  | "submit"
  | "approve"
  | "return"
  | "cancel"
  | "retire"
  | "reviewDate"
  | {
      control: string;
      description: string;
      responsible: string | null;
      responsibleName: string | null;
    };

/** US-059 – US-063: the risk assessment page. */
export function RiskAssessmentScreen() {
  const t = useTranslations("riskAssessments.page");
  const tr = useTranslations("riskAssessments");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const router = useRouter();
  const { project } = useCurrentProject();
  const company = useCompany();
  const params = useParams<{ assessmentId: string }>();
  const id = params.assessmentId;
  const { date, calendarDate } = useDateFormat();
  const [ra, setRa] = useState<RiskAssessmentDto | null>(null);
  const [matrix, setMatrix] = useState<RiskMatrix | null>(null);
  const [types, setTypes] = useState<HazardTypeDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [historyKey, setHistoryKey] = useState(0);

  useEffect(() => {
    let alive = true;
    riskAssessmentsService.get(project.id, id).then(
      async (dto) => {
        const [m, list] = await Promise.all([
          riskMatrixService.version(dto.matrixVersion),
          dto.canEdit
            ? hazardTypesService.list().then((r) => r.items)
            : Promise.resolve([]),
        ]);
        if (!alive) return;
        setRa(dto);
        setMatrix(m);
        setTypes(list);
        setError(null);
      },
      (failure: unknown) => {
        if (alive) setError(errorMessage(failure));
      },
    );
    return () => {
      alive = false;
    };
  }, [project.id, id, reloadKey, errorMessage]);

  const refresh = useCallback(() => {
    setReloadKey((n) => n + 1);
  }, []);

  const run = (
    work: () => Promise<RiskAssessmentDto | void>,
    after?: (dto: RiskAssessmentDto) => void,
  ) => {
    setBusy(true);
    setError(null);
    work()
      .then(
        (dto) => {
          setDialog(null);
          if (dto) {
            if (after) after(dto);
            else {
              setRa(dto);
              refresh();
            }
          } else refresh();
        },
        (failure: unknown) => {
          setError(errorMessage(failure));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  // Opening the Approve sheet marks the assessment "Under review" (US-063).
  const openApprove = () => {
    if (!ra) return;
    void riskAssessmentsService
      .reviewStart(project.id, ra.id)
      .catch(() => undefined);
    setDialog("approve");
  };

  const comments: CommentApi = useMemo(
    () => ({
      comments: (before) =>
        riskAssessmentsService.comments(project.id, id, before),
      add: (body) => riskAssessmentsService.addComment(project.id, id, body),
      edit: (commentId, body) =>
        riskAssessmentsService.editComment(project.id, id, commentId, body),
    }),
    [project.id, id],
  );

  if (!ra || !matrix) {
    return error ? (
      <Alert tone="danger">{error}</Alert>
    ) : (
      <div className="flex items-center gap-3" role="status">
        <Spinner />
        {tc("loading")}
      </div>
    );
  }

  const today = zonedIsoDate(Date.now(), company?.timeZone ?? "UTC");
  const can = (name: RiskAssessmentTransition) =>
    !readOnly && ra.transitions.includes(name);
  const editable = ra.canEdit && !readOnly;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="text-sm font-medium text-muted-foreground">
            {ra.reference}
          </bdi>
          <AssessmentStatusChip
            status={ra.status}
            underReview={ra.underReview}
            cancelled={ra.cancelled}
            retired={ra.retired}
          />
          <span className="text-sm text-muted-foreground">
            {tr(`kind.${ra.kind}`)}
          </span>
        </div>
        <h1 className="text-2xl font-semibold">{ra.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {ra.highestInitial ? (
            <span className="inline-flex items-center gap-1">
              {t("highestInitial")} <BandChip band={ra.highestInitial} />
            </span>
          ) : null}
          {ra.highestResidual ? (
            <span className="inline-flex items-center gap-1">
              {t("highestResidual")} <BandChip band={ra.highestResidual} />
            </span>
          ) : null}
        </div>
      </header>

      {ra.status === "approved" && !ra.retired ? (
        <Alert tone="success">
          {t("approvedBanner", {
            date: ra.approvedAt ? date(ra.approvedAt) : "",
            name: ra.approvedBy?.name ?? "",
            review: ra.reviewDueOn ? calendarDate(ra.reviewDueOn) : "",
          })}
          {ra.selfApproved ? ` ${t("selfApproved")}` : ""}
          {ra.approvalNote ? (
            <span className="mt-1 block">{ra.approvalNote}</span>
          ) : null}
        </Alert>
      ) : null}
      {ra.reviewOverdueDays > 0 ? (
        <Alert tone="danger">
          {tr("reviewOverdue", { days: ra.reviewOverdueDays })}
        </Alert>
      ) : null}
      {ra.status === "superseded" ? (
        <Alert tone="info">{t("supersededBanner")}</Alert>
      ) : null}
      {ra.cancelled ? (
        <Alert tone="info">
          {t("cancelledBanner", { reason: ra.cancelReason ?? "" })}
        </Alert>
      ) : null}
      {ra.retired ? (
        <Alert tone="info">
          {t("retiredBanner", { reason: ra.retireReason ?? "" })}
        </Alert>
      ) : null}
      {ra.returnReason && ra.status === "draft" ? (
        <Alert tone="warning">
          {t("returnedBanner", {
            name: ra.returnedBy?.name ?? "",
            reason: ra.returnReason,
          })}
        </Alert>
      ) : null}
      {ra.openRevision !== null ? (
        <Alert tone="info">
          {tr("revisionInProgress", { revision: ra.openRevision })}
        </Alert>
      ) : null}
      {editable && ra.currentMatrixVersion !== ra.matrixVersion ? (
        <Alert tone="warning">
          {t("matrixChanged", { version: ra.currentMatrixVersion })}{" "}
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              run(() =>
                riskAssessmentsService.rerate(project.id, ra.id, ra.version),
              );
            }}
          >
            {t("updateRatings")}
          </Button>
        </Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap gap-2 print:hidden">
        {can("submit") ? (
          <Button
            disabled={busy || ra.readiness.length > 0}
            onClick={() => {
              if (ra.revision > 0) setDialog("submit");
              else
                run(() =>
                  riskAssessmentsService.transition(project.id, ra.id, {
                    to: "submit",
                    version: ra.version,
                  }),
                );
            }}
          >
            {t("submit")}
          </Button>
        ) : null}
        {can("approve") ? (
          <Button onClick={openApprove}>{t("review")}</Button>
        ) : null}
        {can("withdraw") ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              run(() =>
                riskAssessmentsService.transition(project.id, ra.id, {
                  to: "withdraw",
                }),
              );
            }}
          >
            {t("withdraw")}
          </Button>
        ) : null}
        {ra.canRevise && !readOnly ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              run(
                () => riskAssessmentsService.revise(project.id, ra.id),
                (dto) => {
                  router.push(assessmentHref(project.id, dto.id));
                },
              );
            }}
          >
            {t("revise")}
          </Button>
        ) : null}
        {ra.canChangeReviewDate && !readOnly ? (
          <Button
            variant="secondary"
            onClick={() => {
              setDialog("reviewDate");
            }}
          >
            {t("changeReviewDate")}
          </Button>
        ) : null}
        {ra.status === "approved" || ra.status === "superseded" ? (
          <Button
            variant="secondary"
            onClick={() => {
              window.print();
            }}
          >
            <Printer aria-hidden className="size-4" />
            {t("print")}
          </Button>
        ) : null}
        {can("cancel") ? (
          <Button
            variant="ghost"
            onClick={() => {
              setDialog("cancel");
            }}
          >
            {t("cancel")}
          </Button>
        ) : null}
        {can("retire") ? (
          <Button
            variant="ghost"
            onClick={() => {
              setDialog("retire");
            }}
          >
            {t("retire")}
          </Button>
        ) : null}
      </div>

      {ra.status === "draft" && !ra.cancelled ? <Readiness ra={ra} /> : null}

      <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("details")}</h2>
          {editable ? (
            <Button
              variant="secondary"
              size="sm"
              className="print:hidden"
              onClick={() => {
                setDialog("header");
              }}
            >
              {tc("edit")}
            </Button>
          ) : null}
        </div>
        <p className="whitespace-pre-line">{ra.scope}</p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {ra.placeName ? (
            <Detail label={t("place")} value={ra.placeName} />
          ) : null}
          {ra.workStartOn ? (
            <Detail
              label={t("workDates")}
              value={
                ra.workEndOn
                  ? t("dateRange", {
                      from: calendarDate(ra.workStartOn),
                      to: calendarDate(ra.workEndOn),
                    })
                  : calendarDate(ra.workStartOn)
              }
            />
          ) : null}
          {ra.references ? (
            <Detail label={t("references")} value={ra.references} />
          ) : null}
          {ra.owner ? (
            <Detail label={t("owner")} value={ra.owner.name} />
          ) : null}
          <Detail label={t("matrixVersion")} value={String(ra.matrixVersion)} />
          {ra.changeNote ? (
            <Detail label={t("changeNote")} value={ra.changeNote} />
          ) : null}
        </dl>
      </section>

      <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("team")}</h2>
          {editable ? (
            <Button
              variant="secondary"
              size="sm"
              className="print:hidden"
              onClick={() => {
                setDialog("team");
              }}
            >
              {tc("edit")}
            </Button>
          ) : null}
        </div>
        {ra.team.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noTeam")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {ra.team.map((m) => (
              <li key={m.id}>
                <span className="font-medium">{m.name}</span>
                {m.role ? ` — ${m.role}` : ""}
                {m.company ? ` (${m.company})` : ""}{" "}
                <span className="text-xs text-muted-foreground">
                  {t(
                    m.userId
                      ? "memberUser"
                      : m.workforceMemberId
                        ? "memberWorkforce"
                        : "memberName",
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Attachments
        ra={ra}
        projectId={project.id}
        editable={editable}
        onChanged={refresh}
      />

      {editable ? (
        <WorksheetEditor
          key={`${ra.id}:${String(ra.matrixVersion)}`}
          projectId={project.id}
          assessment={ra}
          matrix={matrix}
          hazardTypes={types}
          onSaved={(dto) => {
            setRa(dto);
            setHistoryKey((n) => n + 1);
          }}
        />
      ) : (
        <WorksheetView
          ra={ra}
          matrix={matrix}
          canRaise={ra.canRaiseActions && !readOnly}
          onRaise={(control) => {
            setDialog(control);
          }}
        />
      )}

      <Revisions ra={ra} projectId={project.id} />

      <section className="flex flex-col gap-2 print:hidden">
        <h2 className="text-lg font-semibold">{t("comments")}</h2>
        {ra.canComment ? null : (
          <p className="text-sm text-muted-foreground">{t("commentsLocked")}</p>
        )}
        <CommentThread projectId={project.id} actionId={ra.id} api={comments} />
      </section>

      <History projectId={project.id} id={ra.id} reloadKey={reloadKey + historyKey} />

      {dialog === "header" ? (
        <HeaderDialog
          ra={ra}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(body) => {
            run(() =>
              riskAssessmentsService.update(project.id, ra.id, {
                ...body,
                version: ra.version,
              }),
            );
          }}
        />
      ) : null}
      {dialog === "team" ? (
        <TeamDialog
          ra={ra}
          projectId={project.id}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(members) => {
            run(() =>
              riskAssessmentsService.setTeam(
                project.id,
                ra.id,
                ra.version,
                members,
              ),
            );
          }}
        />
      ) : null}
      {dialog === "submit" ? (
        <ReasonDialog
          title={t("submitTitle")}
          label={t("changeNoteLabel")}
          submitLabel={t("submit")}
          min={RISK_ASSESSMENT_LIMITS.changeNoteMin}
          max={RISK_ASSESSMENT_LIMITS.changeNoteMax}
          initial={ra.changeNote ?? ""}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(changeNote) => {
            run(() =>
              riskAssessmentsService.transition(project.id, ra.id, {
                to: "submit",
                version: ra.version,
                changeNote,
              }),
            );
          }}
        />
      ) : null}
      {dialog === "approve" ? (
        <ApproveDialog
          ra={ra}
          projectId={project.id}
          today={today}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
            refresh();
          }}
          onReturn={() => {
            setDialog("return");
          }}
          onApprove={(reviewDueOn, note) => {
            run(() =>
              riskAssessmentsService.transition(project.id, ra.id, {
                to: "approve",
                version: ra.version,
                reviewDueOn,
                note: note || null,
              }),
            );
          }}
        />
      ) : null}
      {dialog === "return" || dialog === "cancel" || dialog === "retire" ? (
        <ReasonDialog
          title={t(`${dialog}Title`)}
          label={t("reason")}
          submitLabel={t(dialog === "return" ? "return" : dialog)}
          tone={dialog === "return" ? "primary" : "danger"}
          min={RISK_ASSESSMENT_LIMITS.reasonMin}
          max={
            dialog === "retire"
              ? RISK_ASSESSMENT_LIMITS.retireReasonMax
              : RISK_ASSESSMENT_LIMITS.reasonMax
          }
          initial=""
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(reason) => {
            run(() =>
              riskAssessmentsService.transition(project.id, ra.id, {
                to: dialog,
                reason,
              }),
            );
          }}
        />
      ) : null}
      {dialog === "reviewDate" ? (
        <ReviewDateDialog
          current={ra.reviewDueOn ?? addIsoMonths(today, 12)}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(reviewDueOn, reason) => {
            run(() =>
              riskAssessmentsService.reviewDate(
                project.id,
                ra.id,
                reviewDueOn,
                reason,
              ),
            );
          }}
        />
      ) : null}
      {dialog !== null && typeof dialog === "object" ? (
        <RaiseActionDialog
          projectId={project.id}
          control={dialog}
          today={today}
          busy={busy}
          error={error}
          onClose={() => {
            setDialog(null);
          }}
          onSave={(body) => {
            run(() =>
              riskAssessmentsService.raiseAction(
                project.id,
                ra.id,
                dialog.control,
                body,
              ),
            );
          }}
        />
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line">{value}</dd>
    </div>
  );
}

/** T-97: what is missing before submit, each linked to its place in the worksheet. */
function Readiness({ ra }: { ra: RiskAssessmentDto }) {
  const t = useTranslations("riskAssessments.readiness");
  if (ra.readiness.length === 0)
    return <Alert tone="success">{t("ready")}</Alert>;
  const labelFor = (stepId?: string, hazardId?: string) => {
    const si = ra.steps.findIndex((s) => s.id === stepId);
    const step = ra.steps[si];
    const hi = step ? step.hazards.findIndex((h) => h.id === hazardId) : -1;
    if (si < 0) return "";
    return hi >= 0
      ? t("hazardRef", { no: `${String(si + 1)}.${String(hi + 1)}` })
      : t("stepRef", { no: si + 1 });
  };
  return (
    <section
      aria-labelledby="readiness-title"
      className="rounded-xl border border-warning/40 bg-warning/10 p-4 print:hidden"
    >
      <h2 id="readiness-title" className="font-semibold">
        {t("title", { count: ra.readiness.length })}
      </h2>
      <ul className="mt-2 flex list-disc flex-col gap-1 ps-5 text-sm">
        {ra.readiness.map((issue, index) => (
          <li key={`${issue.code}-${String(index)}`}>
            <a
              href={
                issue.hazardId
                  ? `#hazard-${issue.hazardId}`
                  : "#worksheet-title"
              }
              className="underline"
            >
              {t(`codes.${issue.code}`, {
                at: labelFor(issue.stepId, issue.hazardId),
              })}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Attachments({
  ra,
  projectId,
  editable,
  onChanged,
}: {
  ra: RiskAssessmentDto;
  projectId: string;
  editable: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("riskAssessments.page");
  const errorMessage = useErrorMessage();
  const ids = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = (fileId: string) => {
    riskAssessmentsService.file(projectId, ra.id, fileId).then(
      (blob) => {
        window.open(URL.createObjectURL(blob), "_blank", "noopener");
      },
      (failure: unknown) => {
        setError(errorMessage(failure));
      },
    );
  };
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <h2 className="text-lg font-semibold">{t("attachments")}</h2>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ra.files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noFiles")}</p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {ra.files.map((f) => (
          <li key={f.id} className="flex items-center gap-2">
            <FileText aria-hidden className="size-4" />
            <button
              type="button"
              className="text-start underline"
              onClick={() => {
                open(f.id);
              }}
            >
              {f.fileName}
            </button>
            {f.canRemove && editable ? (
              <button
                type="button"
                aria-label={t("removeFile", { name: f.fileName })}
                className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted print:hidden"
                onClick={() => {
                  riskAssessmentsService
                    .removeFile(projectId, ra.id, f.id)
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
      {editable && ra.files.length < RISK_ASSESSMENT_LIMITS.filesMax ? (
        <label
          htmlFor={`${ids}-file`}
          className="inline-flex min-h-10 w-fit cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted print:hidden"
        >
          <Upload aria-hidden className="size-4" />
          {busy ? t("uploading") : t("addFile")}
          <input
            id={`${ids}-file`}
            type="file"
            className="sr-only"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              riskAssessmentsService
                .upload(projectId, ra.id, file, "")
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
    </section>
  );
}

/** The worksheet of a revision the reader can't edit (submitted, approved, superseded). */
function WorksheetView({
  ra,
  matrix,
  canRaise,
  onRaise,
}: {
  ra: RiskAssessmentDto;
  matrix: RiskMatrix;
  canRaise: boolean;
  onRaise: (control: {
    control: string;
    description: string;
    responsible: string | null;
    responsibleName: string | null;
  }) => void;
}) {
  const t = useTranslations("riskAssessments.worksheet");
  const tr = useTranslations("riskAssessments");
  const typeName = useHazardTypeName();
  const { calendarDate } = useDateFormat();
  const activity = ra.kind === "general";
  return (
    <section aria-labelledby="worksheet-title" className="flex flex-col gap-4">
      <h2 id="worksheet-title" className="text-lg font-semibold">
        {t(activity ? "titleActivities" : "titleSteps")}
      </h2>
      {ra.steps.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : null}
      <ol className="flex flex-col gap-4">
        {ra.steps.map((step, si) => (
          <li
            key={step.id}
            className="flex flex-col gap-3 rounded-xl border border-border p-4 break-inside-avoid"
          >
            <h3 className="font-semibold">
              {t(activity ? "activityNo" : "stepNo", { no: si + 1 })}{" "}
              {step.title}
            </h3>
            {step.description ? (
              <p className="text-sm text-muted-foreground">
                {step.description}
              </p>
            ) : null}
            <ul className="flex flex-col gap-3">
              {step.hazards.map((h, hi) => (
                <li
                  key={h.id}
                  id={`hazard-${h.id}`}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
                >
                  <p className="text-sm">
                    <span className="font-semibold">
                      {t("hazardNo", {
                        no: `${String(si + 1)}.${String(hi + 1)}`,
                      })}
                    </span>{" "}
                    {typeName(h)}
                  </p>
                  <p>{h.description}</p>
                  <p className="text-sm text-muted-foreground">
                    {t("personsList", {
                      persons: h.personsAtRisk
                        .map((p) => tr(`persons.${p}`))
                        .join(t("listSeparator")),
                    })}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{t("initialRisk")}</span>
                    <RatingText matrix={matrix} rating={h.initial} />
                  </div>
                  <ul className="flex flex-col gap-2">
                    {h.controls.map((c, ci) => (
                      <li
                        key={c.id}
                        id={`control-${c.id}`}
                        className="flex flex-col gap-1 rounded-lg border border-border bg-card p-2 text-sm"
                      >
                        <p>
                          <span className="font-medium">
                            {t("controlNo", { no: ci + 1 })}{" "}
                            {tr(`levels.${c.level}`)}
                          </span>{" "}
                          <span className="rounded-full border border-border px-2 text-xs">
                            {tr(`controlStatus.${c.status}`)}
                          </span>
                        </p>
                        <p>{c.description}</p>
                        {c.status === "additional" ? (
                          <p className="text-muted-foreground">
                            {t("responsibleLine", {
                              name: c.responsibleDisplay ?? t("nobody"),
                              when:
                                c.dueKind === "date" && c.dueOn
                                  ? calendarDate(c.dueOn)
                                  : t("beforeWork"),
                            })}
                          </p>
                        ) : null}
                        {c.actions.length > 0 ? (
                          <ul className="flex flex-wrap gap-2">
                            {c.actions.map((a) => (
                              <li key={a.id}>
                                <Link
                                  href={`/projects/${ra.projectId}/actions/${a.id}`}
                                  className="underline"
                                >
                                  <bdi dir="ltr">{a.reference}</bdi>
                                </Link>{" "}
                                <span className="text-muted-foreground">
                                  {a.voided
                                    ? t("actionVoided")
                                    : t(`actionStatus.${a.status}`)}
                                  {a.earlier ? ` ${t("earlierRevision")}` : ""}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {canRaise && c.status === "additional" ? (
                          <div className="print:hidden">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                onRaise({
                                  control: c.id,
                                  description: c.description,
                                  responsible: c.responsibleUserId,
                                  responsibleName: c.responsibleDisplay,
                                });
                              }}
                            >
                              {t("raiseAction")}
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{t("residualRisk")}</span>
                    <RatingText matrix={matrix} rating={h.residual} />
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Revisions({
  ra,
  projectId,
}: {
  ra: RiskAssessmentDto;
  projectId: string;
}) {
  const t = useTranslations("riskAssessments.revisions");
  const { date } = useDateFormat();
  const [items, setItems] = useState<RiskAssessmentRevisionDto[] | null>(null);
  useEffect(() => {
    riskAssessmentsService.revisions(projectId, ra.id).then(setItems, () => {
      setItems([]);
    });
  }, [projectId, ra.id, ra.version]);
  if (!items || items.length <= 1) return null;
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-4 print:hidden">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <Link
              href={assessmentHref(projectId, r.id)}
              className="font-medium underline"
            >
              {t("rev", { no: r.revision })}
            </Link>
            <AssessmentStatusChip
              status={r.status}
              cancelled={r.cancelled}
              retired={r.retired}
            />
            {r.approvedAt ? (
              <span className="text-muted-foreground">
                {t("approvedBy", {
                  date: date(r.approvedAt),
                  name: r.approvedBy?.name ?? "",
                })}
              </span>
            ) : null}
            {r.changeNote ? (
              <span className="text-muted-foreground">{r.changeNote}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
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
  const t = useTranslations("riskAssessments.page");
  const sentence = useActivitySentence();
  const { dateTime } = useDateFormat();
  const [items, setItems] = useState<ActivityEntryDto[] | null>(null);
  useEffect(() => {
    riskAssessmentsService.history(projectId, id, null).then(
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

function HeaderDialog({
  ra,
  busy,
  error,
  onClose,
  onSave,
}: {
  ra: RiskAssessmentDto;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: {
    title: string;
    scope: string;
    references: string | null;
    workStartOn: string | null;
    workEndOn: string | null;
  }) => void;
}) {
  const t = useTranslations("riskAssessments.new");
  const tp = useTranslations("riskAssessments.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [title, setTitle] = useState(ra.title);
  const [scope, setScope] = useState(ra.scope);
  const [references, setReferences] = useState(ra.references ?? "");
  const [start, setStart] = useState(ra.workStartOn ?? "");
  const [end, setEnd] = useState(ra.workEndOn ?? "");
  return (
    <FormDialog
      open
      title={tp("editDetails")}
      error={error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        onSave({
          title: title.trim(),
          scope: scope.trim(),
          references: references.trim() || null,
          workStartOn: start || null,
          workEndOn: end || null,
        });
      }}
    >
      <FormField id={`${ids}-title`} label={t("titleLabel")} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={RISK_ASSESSMENT_LIMITS.titleMax}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
      </FormField>
      <FormField id={`${ids}-scope`} label={t("scope")} required>
        <Textarea
          id={`${ids}-scope`}
          rows={4}
          value={scope}
          maxLength={RISK_ASSESSMENT_LIMITS.scopeMax}
          onChange={(e) => {
            setScope(e.target.value);
          }}
        />
      </FormField>
      <FormField id={`${ids}-refs`} label={tp("references")}>
        <Input
          id={`${ids}-refs`}
          value={references}
          maxLength={RISK_ASSESSMENT_LIMITS.referencesMax}
          onChange={(e) => {
            setReferences(e.target.value);
          }}
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-start`} label={t("workStart")}>
          <Input
            id={`${ids}-start`}
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
            }}
          />
        </FormField>
        <FormField id={`${ids}-end`} label={t("workEnd")}>
          <Input
            id={`${ids}-end`}
            type="date"
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
            }}
          />
        </FormField>
      </div>
    </FormDialog>
  );
}

interface TeamRow {
  key: string;
  userId: string | null;
  workforceMemberId: string | null;
  name: string;
  company: string;
  role: string;
}

function TeamDialog({
  ra,
  projectId,
  busy,
  error,
  onClose,
  onSave,
}: {
  ra: RiskAssessmentDto;
  projectId: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (members: RiskTeamMemberInput[]) => void;
}) {
  const t = useTranslations("riskAssessments.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [rows, setRows] = useState<TeamRow[]>(() =>
    ra.team.map((m) => ({
      key: m.id,
      userId: m.userId,
      workforceMemberId: m.workforceMemberId,
      name: m.name,
      company: m.company ?? "",
      role: m.role ?? "",
    })),
  );
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const update = (key: string, patch: Partial<TeamRow>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const full = rows.length >= RISK_ASSESSMENT_LIMITS.teamMax;
  return (
    <FormDialog
      open
      title={t("editTeam")}
      error={error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        onSave(
          rows.map((r) => ({
            userId: r.userId,
            workforceMemberId: r.workforceMemberId,
            name: r.userId || r.workforceMemberId ? null : r.name,
            company: r.company.trim() || null,
            role: r.role.trim() || null,
          })),
        );
      }}
    >
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li
            key={r.key}
            className="flex flex-col gap-2 rounded-lg border border-border p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{r.name}</span>
              <button
                type="button"
                aria-label={t("removeMember", { name: r.name })}
                className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
                onClick={() => {
                  setRows((all) => all.filter((x) => x.key !== r.key));
                }}
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </div>
            <Input
              aria-label={t("memberRole")}
              placeholder={t("memberRole")}
              value={r.role}
              maxLength={RISK_ASSESSMENT_LIMITS.roleMax}
              onChange={(e) => {
                update(r.key, { role: e.target.value });
              }}
            />
          </li>
        ))}
      </ul>
      {!full ? (
        <>
          <FormField id={`${ids}-user`} label={t("addUser")}>
            <PersonSelect
              id={`${ids}-user`}
              projectId={projectId}
              value={picked}
              exclude={rows.flatMap((r) => (r.userId ? [r.userId] : []))}
              onChange={(userId, personName) => {
                setPicked("");
                if (!userId) return;
                setRows((all) => [
                  ...all,
                  {
                    key: userId,
                    userId,
                    workforceMemberId: null,
                    name: personName,
                    company: "",
                    role: "",
                  },
                ]);
              }}
            />
          </FormField>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label={t("addName")}
              placeholder={t("addName")}
              value={name}
              maxLength={RISK_ASSESSMENT_LIMITS.nameMax}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <Input
              aria-label={t("memberCompany")}
              placeholder={t("memberCompany")}
              value={companyName}
              maxLength={RISK_ASSESSMENT_LIMITS.companyMax}
              onChange={(e) => {
                setCompanyName(e.target.value);
              }}
            />
          </div>
          <div>
            <Button
              variant="secondary"
              size="sm"
              disabled={name.trim().length < RISK_ASSESSMENT_LIMITS.nameMin}
              onClick={() => {
                setRows((all) => [
                  ...all,
                  {
                    key: crypto.randomUUID(),
                    userId: null,
                    workforceMemberId: null,
                    name: name.trim(),
                    company: companyName.trim(),
                    role: "",
                  },
                ]);
                setName("");
                setCompanyName("");
              }}
            >
              {t("addPerson")}
            </Button>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("teamFull")}</p>
      )}
    </FormDialog>
  );
}

function ReasonDialog({
  title,
  label,
  submitLabel,
  tone = "primary",
  min,
  max,
  initial,
  busy,
  error,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  submitLabel: string;
  tone?: "primary" | "danger";
  min: number;
  max: number;
  initial: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (text: string) => void;
}) {
  const t = useTranslations("riskAssessments.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [text, setText] = useState(initial);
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
        if (text.trim().length < min) {
          setLocal(t("tooShort", { min }));
          return;
        }
        setLocal(null);
        onSave(text.trim());
      }}
    >
      <FormField id={`${ids}-text`} label={label} required>
        <Textarea
          id={`${ids}-text`}
          rows={4}
          value={text}
          maxLength={max}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </FormField>
    </FormDialog>
  );
}

function ReviewDateDialog({
  current,
  busy,
  error,
  onClose,
  onSave,
}: {
  current: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (reviewDueOn: string, reason: string) => void;
}) {
  const t = useTranslations("riskAssessments.page");
  const tc = useTranslations("common");
  const ids = useId();
  const [value, setValue] = useState(current);
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      open
      title={t("changeReviewDate")}
      error={error}
      saving={busy}
      submitLabel={tc("save")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        onSave(value, reason.trim());
      }}
    >
      <FormField id={`${ids}-date`} label={t("reviewDate")} required>
        <Input
          id={`${ids}-date`}
          type="date"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
          }}
        />
      </FormField>
      <FormField id={`${ids}-reason`} label={t("reason")} required>
        <Textarea
          id={`${ids}-reason`}
          rows={3}
          value={reason}
          maxLength={RISK_ASSESSMENT_LIMITS.reasonMax}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </FormField>
    </FormDialog>
  );
}

/** US-063: the Approve sheet — band summary, additional controls, changes, review date, note. */
function ApproveDialog({
  ra,
  projectId,
  today,
  busy,
  error,
  onClose,
  onReturn,
  onApprove,
}: {
  ra: RiskAssessmentDto;
  projectId: string;
  today: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onReturn: () => void;
  onApprove: (reviewDueOn: string, note: string) => void;
}) {
  const t = useTranslations("riskAssessments.approve");
  const tb = useTranslations("riskAssessments.band");
  const tp = useTranslations("riskAssessments.page");
  const ids = useId();
  const [reviewDueOn, setReviewDueOn] = useState(addIsoMonths(today, 12));
  const [note, setNote] = useState("");
  const [compare, setCompare] = useState<RiskAssessmentCompareDto | null>(null);
  const hazards = ra.steps.flatMap((s) => s.hazards);
  const tally = (pick: (h: (typeof hazards)[number]) => RiskBandKey | null) =>
    Object.fromEntries(
      RISK_BAND_KEYS.map((b) => [
        b,
        hazards.filter((h) => pick(h) === b).length,
      ]),
    );
  const initial = tally((h) => h.initial?.bandKey ?? null);
  const residual = tally((h) => h.residual?.bandKey ?? null);
  const additional = hazards.flatMap((h) =>
    h.controls.filter((c) => c.status === "additional"),
  );
  const critical = hazards.some((h) => h.residual?.bandKey === "critical");
  const high = ra.highestResidual === "high";

  useEffect(() => {
    if (ra.revision === 0) return;
    riskAssessmentsService.revisions(projectId, ra.id).then(
      (list) => {
        const previous = list.find(
          (r) =>
            r.revision < ra.revision &&
            (r.status === "approved" || r.status === "superseded"),
        );
        if (!previous) return;
        void riskAssessmentsService
          .compare(projectId, ra.id, previous.id)
          .then(setCompare);
      },
      () => undefined,
    );
  }, [projectId, ra.id, ra.revision]);

  return (
    <FormDialog
      open
      title={t("title", { reference: ra.reference })}
      error={error}
      saving={busy}
      submitLabel={t("approve")}
      cancelLabel={t("close")}
      onClose={onClose}
      onSubmit={() => {
        onApprove(reviewDueOn, note.trim());
      }}
    >
      {ra.access.selfApproval ? (
        <Alert tone="warning">{t("selfApproval")}</Alert>
      ) : null}
      {ra.currentMatrixVersion !== ra.matrixVersion ? (
        <p className="text-sm">
          {t("olderMatrix", {
            version: ra.matrixVersion,
            current: ra.currentMatrixVersion,
          })}
        </p>
      ) : null}
      <table className="w-full text-sm">
        <caption className="text-start font-medium">{t("summary")}</caption>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              {t("band")}
            </th>
            <th scope="col" className="text-end">
              {t("initial")}
            </th>
            <th scope="col" className="text-end">
              {t("residual")}
            </th>
          </tr>
        </thead>
        <tbody>
          {[...RISK_BAND_KEYS].reverse().map((b) => (
            <tr key={b}>
              <th scope="row" className="text-start font-normal">
                {tb(b)}
              </th>
              <td className="text-end tabular-nums">{initial[b]}</td>
              <td className="text-end tabular-nums">{residual[b]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {critical ? (
        <Alert tone="danger">
          <AlertOctagon aria-hidden className="me-1 inline size-4" />
          {t("criticalRefused")}
        </Alert>
      ) : null}
      {additional.length > 0 ? (
        <div className="text-sm">
          <p className="font-medium">
            {t("additional", { count: additional.length })}
          </p>
          <ul className="list-disc ps-5">
            {additional.map((c) => (
              <li key={c.id}>
                {c.description}
                {c.responsibleDisplay ? ` (${c.responsibleDisplay})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {ra.changeNote ? (
        <p className="text-sm">{t("changeNote", { note: ra.changeNote })}</p>
      ) : null}
      {compare ? (
        <div className="text-sm">
          <p className="font-medium">
            {t("changes", { from: compare.from, to: compare.to })}
          </p>
          {compare.rows.length === 0 ? (
            <p className="text-muted-foreground">{t("noChanges")}</p>
          ) : null}
          <ul className="flex flex-col gap-1">
            {compare.rows.map((row, index) => (
              <li key={String(index)}>
                <span className="rounded-full border border-border px-2 text-xs">
                  {t(`change.${row.change}`)}
                </span>{" "}
                {t(`kindLabel.${row.kind}`)} {row.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <FormField id={`${ids}-review`} label={tp("reviewDate")} required>
        <Input
          id={`${ids}-review`}
          type="date"
          value={reviewDueOn}
          onChange={(e) => {
            setReviewDueOn(e.target.value);
          }}
        />
      </FormField>
      <FormField
        id={`${ids}-note`}
        label={high ? t("noteRequired") : t("note")}
        required={high}
      >
        <Textarea
          id={`${ids}-note`}
          rows={3}
          value={note}
          maxLength={RISK_ASSESSMENT_LIMITS.approvalNoteMax}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </FormField>
      <div>
        <Button variant="secondary" onClick={onReturn}>
          {tp("return")}
        </Button>
      </div>
    </FormDialog>
  );
}

function RaiseActionDialog({
  projectId,
  control,
  today,
  busy,
  error,
  onClose,
  onSave,
}: {
  projectId: string;
  control: {
    control: string;
    description: string;
    responsible: string | null;
    responsibleName: string | null;
  };
  today: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: {
    title: string;
    ownerId: string;
    dueOn: string;
    description: string | null;
  }) => void;
}) {
  const t = useTranslations("riskAssessments.raise");
  const tc = useTranslations("common");
  const ids = useId();
  const [title, setTitle] = useState(control.description.slice(0, 120));
  const [owner, setOwner] = useState(control.responsible ?? "");
  const [ownerName, setOwnerName] = useState(
    control.responsible ? (control.responsibleName ?? "") : "",
  );
  const [dueOn, setDueOn] = useState(() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  return (
    <FormDialog
      open
      title={t("title")}
      error={error}
      saving={busy}
      submitLabel={t("raise")}
      cancelLabel={tc("cancel")}
      onClose={onClose}
      onSubmit={() => {
        onSave({
          title: title.trim(),
          ownerId: owner,
          dueOn,
          description: control.description,
        });
      }}
    >
      <FormField id={`${ids}-title`} label={t("actionTitle")} required>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={150}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
      </FormField>
      <FormField id={`${ids}-owner`} label={t("owner")} required>
        <PersonSelect
          id={`${ids}-owner`}
          projectId={projectId}
          value={owner}
          currentName={ownerName}
          onChange={(userId, name) => {
            setOwner(userId);
            setOwnerName(name);
          }}
        />
      </FormField>
      <FormField id={`${ids}-due`} label={t("dueOn")} required>
        <Input
          id={`${ids}-due`}
          type="date"
          value={dueOn}
          min={today}
          onChange={(e) => {
            setDueOn(e.target.value);
          }}
        />
      </FormField>
    </FormDialog>
  );
}
