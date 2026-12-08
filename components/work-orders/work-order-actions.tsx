"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { priorityLabel, roleLabel, workOrderStatusLabel } from "@/lib/product-terminology";
import {
  authorizedExecutionActions,
  EXECUTION_SUCCESS,
  WORK_RECORD_SUCCESS,
  executionResponseMessage,
  validateWorkRecordDraft,
} from "@/lib/work-orders/execution-interaction";
import type { WorkOrderAction, WorkOrderStatus } from "@/lib/work-orders/types";
import type { CompletionSnapshot } from "@/lib/work-orders/rework";
import type { CompletionReadiness } from "@/lib/work-orders/operational-stage";
import TellBlocker from "@/components/work-orders/tell-blocker";

type Interaction = "approve" | "return" | "record_work" | "exception_complete" | "review" | "return_for_rework" | "cancel" | null;
type SubmissionState = "online" | "submitting" | "failed" | "unavailable";

type Props = {
  id: string;
  reference: string;
  title: string;
  location: string;
  priority: string;
  dueDate: string | null;
  overdue: boolean;
  technician: boolean;
  status: WorkOrderStatus;
  allowedActions: WorkOrderAction[];
  /** Administrator self-approval: the approval note becomes a required, audited reason. */
  approvalReasonRequired?: boolean;
  canEdit: boolean;
  /** UAT 2 Nov 2026: red when the Draft needs an edit (passed due date, missing reason). */
  editNeeded?: boolean;
  canDuplicate: boolean;
  raiseAgain?: boolean;
  inHouseWork?: boolean;
  waitingFor?: string | null;
  /** UAT 9 Nov 2026: the viewer could approve, but raised or is assigned to this Work Order, so may not. */
  selfRaised?: boolean;
  canRecordWork: boolean;
  formalCompletionAuthority: boolean;
  completionReadiness: CompletionReadiness;
  operationalStage: string;
  completionMissing: string[];
  /** UAT 4 Nov 2026: the completion checklist is for the assigned Technician only. */
  assignedToViewer?: boolean;
  approvalReadiness?: { ready: boolean; missing_requirements: string[]; required_authority: string; proposed_cost: number } | null;
  /** Owner, 6 Dec 2026 (F2-49): who the Checking Technician is, whether he has signed in, and whether this viewer can change him. */
  checkerInfo?: { name: string | null; notSignedIn: boolean; canChange: boolean } | null;
  /** F2-77 (owner, 8 Dec 2026): an approver can tell the person blocking the Work Order that it is his turn. */
  canNudge?: boolean;
  verificationReadiness?: { verification_ready: boolean; missing_requirements: string[]; completion_event_found: boolean; legacy_completion_record: boolean; self_verification_reason_required: boolean } | null;
  recordedWork: string | null;
  recordedHours: number | null;
  reviewContext?: {
    requestedWork: string;
    assignee: string;
    completionNotes: string | null;
    cumulativeLabourHours: number | null;
    completedAt: string | null;
    evidence: string;
    relatedIncident: string | null;
    priorCycles: CompletionSnapshot[];
    finalCost?: number | null;
    inHouse?: boolean;
    approvedAmount?: number | null;
  };
  currentRework?: CompletionSnapshot | null;
};

/** UAT 1 Dec 2026 (owner: "where to look for the Job checklist"): each missing item links to its place on the page. */
function missingHref(item: string): string | null {
  if (item.startsWith("Job checklist")) return "#job-checklist";
  if (/After photo/.test(item)) return "#work-order-evidence";
  if (/Final Cost|revised quotation/.test(item)) return "#final-cost-heading";
  if (/Actual costing/.test(item)) return "#actual-cost-heading";
  return null;
}

function dueLabel(dueDate: string | null, overdue: boolean) {
  if (!dueDate) return "Due date not recorded";
  const parsed = new Date(`${dueDate}T00:00:00Z`);
  const formatted = Number.isNaN(parsed.getTime())
    ? dueDate
    : new Intl.DateTimeFormat("en-SG", { dateStyle: "medium", timeZone: "UTC" }).format(parsed);
  return overdue ? `Overdue · Due ${formatted}` : `Due ${formatted}`;
}

function dateTimeLabel(value: string | null) {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "Unavailable"
    : new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

export default function WorkOrderActions(props: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [interaction, setInteraction] = useState<Interaction>(null);
  const [completionNotes, setCompletionNotes] = useState(props.recordedWork ?? "");
  const [actualHours, setActualHours] = useState(props.recordedHours === null ? "" : String(props.recordedHours));
  const [approvalReason, setApprovalReason] = useState("");
  const [exceptionCompletionReason, setExceptionCompletionReason] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [reworkReason, setReworkReason] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submissionState, setSubmissionState] = useState<SubmissionState>("online");
  const submittingRef = useRef(false);
  // UAT 5 Nov 2026: after the server confirms an action, the old buttons stayed on screen until the page reloaded,
  // so the person clicked again. Hold the status the action was taken from and hide the buttons until it changes.
  const [refreshingFrom, setRefreshingFrom] = useState<string | null>(null);
  const blocked = busy !== null || refreshingFrom !== null;
  // UAT 5 Nov 2026: the work statement and labour hours are entered behind the Physical Completion button; red until saved.
  const workRecordNeeded = props.canRecordWork && !(props.completionReadiness.workRecordReceived && props.completionReadiness.labourHoursRecorded);
  // UAT 5 Nov 2026: while the statement and hours are missing, the form is shown open, with no click needed.
  const workRecordFormOpen = interaction === "record_work" || (workRecordNeeded && interaction === null);
  // Owner, 4 Dec 2026: one active button at a time. While the work record is not saved (or has unsaved changes),
  // Save Work Record is the active button and Submit Physical Completion stays greyed out.
  const workRecordUnsaved = props.canRecordWork && (workRecordNeeded
    || (workRecordFormOpen && (completionNotes.trim() !== (props.recordedWork ?? "").trim()
      || actualHours.trim() !== (props.recordedHours === null ? "" : String(props.recordedHours)))));

  useEffect(() => {
    if (refreshingFrom === null) return;
    if (props.status !== refreshingFrom) { setRefreshingFrom(null); return; }
    const timer = window.setTimeout(() => setRefreshingFrom(null), 20000);
    return () => window.clearTimeout(timer);
  }, [props.status, refreshingFrom]);

  const actions = useMemo(
    // UAT 2 Dec 2026 (owner: "Why the work order starts with Approve work and quotation?"): in-house and planned
    // maintenance jobs have no quotation, so the button says so.
    () => authorizedExecutionActions(props.status, props.allowedActions)
      .map((item) => item.action === "approve" && props.inHouseWork ? { ...item, label: "Approve Work (in-house, no quotation)" } : item),
    [props.allowedActions, props.status, props.inHouseWork],
  );
  const decisionActions = actions.filter(({ action }) => action === "review" || action === "return_for_rework");
  const returnAction = actions.find(({ action }) => action === "return") ?? null;
  const primaryOf = () => actions.find(({ action }) => action !== "review" && action !== "return_for_rework" && action !== "return"
    && !(props.formalCompletionAuthority && ["assigned", "in_progress"].includes(props.status) && ["accept", "start", "complete", "submit_physical_completion"].includes(action))) ?? null;
  const primary = primaryOf();
  const primaryWaitsForRecord = Boolean(primary && ["complete", "submit_physical_completion"].includes(primary.action) && workRecordUnsaved);

  useEffect(() => {
    const update = () => setSubmissionState(navigator.onLine ? "online" : "unavailable");
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  function openAction(action: WorkOrderAction) {
    setError(null);
    setMessage(null);
    if (["cancel", "approve", "return", "review", "return_for_rework"].includes(action)) {
      setInteraction(action as Interaction);
      return;
    }
    void transition(action, {});
  }

  async function transition(action: WorkOrderAction, payload: Record<string, unknown>) {
    if (submittingRef.current) return;
    if (!navigator.onLine) {
      setSubmissionState("unavailable");
      setError("No network connection is available. Nothing was submitted. Reconnect and retry.");
      return;
    }

    submittingRef.current = true;
    setBusy(action);
    setError(null);
    setMessage(null);
    setSubmissionState("submitting");

    try {
      const response = await fetch(`/api/work-orders/${props.id}/transition`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json() as Record<string, unknown>;
      if (!response.ok) {
        setSubmissionState(response.status >= 500 ? "unavailable" : "failed");
        setError(executionResponseMessage(response.status, result));
        return;
      }
      setSubmissionState("online");
      setInteraction(null);
      setMessage(EXECUTION_SUCCESS[action] ?? "The server confirmed this action.");
      setRefreshingFrom(props.status);
      router.refresh();
    } catch {
      setSubmissionState("failed");
      setError("The network request failed. Nothing was submitted. Check your connection and retry.");
    } finally {
      submittingRef.current = false;
      setBusy(null);
    }
  }

  async function submitWorkRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateWorkRecordDraft(completionNotes, actualHours);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy("record_work");
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/work-orders/${props.id}/execution`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(result.payload),
      });
      const body = await response.json() as Record<string, unknown>;
      if (!response.ok) {
        setError(executionResponseMessage(response.status, body));
        return;
      }
      setInteraction(null);
      setMessage(WORK_RECORD_SUCCESS);
      router.refresh();
    } catch {
      setError("The network request failed. Nothing was submitted. Check your connection and retry.");
    } finally {
      submittingRef.current = false;
      setBusy(null);
    }
  }

  function submitApproval(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = approvalReason.trim();
    void transition("approve", reason ? { reason, note: reason } : {});
  }

  function submitReturn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = returnReason.trim();
    if (!reason) {
      setError("State what the preparer must revise before resubmitting.");
      return;
    }
    void transition("return", { reason });
  }

  function submitCancellation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = cancellationReason.trim();
    if (!reason) {
      setError("A cancellation reason is required.");
      return;
    }
    void transition("cancel", { reason });
  }

  function submitExceptionCompletion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = exceptionCompletionReason.trim();
    if (!reason) {
      setError("An Administrator exception-completion reason is required.");
      return;
    }
    void transition("complete", { reason });
  }

  function submitReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = reviewReason.trim();
    void transition("review", reason ? { reason, note: reason } : {});
  }

  function submitRework(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = reworkReason.trim();
    if (!reason) {
      setError("A rework reason is required.");
      return;
    }
    void transition("return_for_rework", { reason });
  }

  async function duplicate() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy("duplicate");
    setError(null);
    setMessage(null);
    setSubmissionState("submitting");
    try {
      const response = await fetch(`/api/work-orders/${props.id}/duplicate`, { method: "POST" });
      const result = await response.json() as { data?: { id?: string }; message?: string; error?: string };
      if (!response.ok || !result.data?.id) {
        setSubmissionState(response.status >= 500 ? "unavailable" : "failed");
        setError(executionResponseMessage(response.status, result as Record<string, unknown>));
        return;
      }
      setSubmissionState("online");
      router.push(`/work-orders/${result.data.id}/edit`);
      router.refresh();
    } catch {
      setSubmissionState("failed");
      setError("The network request failed. No duplicate was created. Check your connection and retry.");
    } finally {
      submittingRef.current = false;
      setBusy(null);
    }
  }

  const stateLabel = submissionState === "online"
    ? "ONLINE"
    : submissionState === "submitting"
      ? "SUBMITTING"
      : submissionState === "failed"
        ? "FAILED · RETRY REQUIRED"
        : "UNAVAILABLE";

  return (
    <section aria-labelledby="execution-title" className="overflow-hidden rounded-2xl border-2 border-blue-200 bg-white shadow-sm">
      <div className="bg-slate-950 p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs font-black tracking-wide text-blue-300">{props.reference}</p>
            <h2 id="execution-title" className="mt-1 text-xl font-black">{props.technician ? "Technician execution" : "Work Order actions"}</h2>
          </div>
          <span data-submission-state={submissionState} className="rounded-full border border-slate-600 px-3 py-1 text-xs font-black">{stateLabel}</span>
        </div>
        <h3 className="mt-4 text-lg font-black">{props.title}</h3>
        <p className="mt-1 text-sm text-slate-200">{props.location}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs font-bold text-slate-400">Priority</dt><dd className="mt-1 font-black">{priorityLabel(props.priority)}</dd></div>
          <div><dt className="text-xs font-bold text-slate-400">Status</dt><dd className="mt-1 font-black">{props.status === "assigned" && props.inHouseWork ? "Approved — In-house Team to Proceed" : workOrderStatusLabel(props.status)}</dd></div>
          <div className="col-span-2"><dt className="text-xs font-bold text-slate-400">Due</dt><dd className={`mt-1 font-black ${props.overdue ? "text-amber-300" : ""}`}>{dueLabel(props.dueDate, props.overdue)}</dd></div>
        </dl>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {["draft", "submitted"].includes(props.status) && props.approvalReadiness && (
          <section className={`rounded-xl border-2 p-4 ${props.approvalReadiness.ready ? "border-emerald-200 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
            <p className="text-xs font-black uppercase tracking-wide">{props.status === "draft" ? (props.canEdit ? "Ready to submit?" : "Not yet submitted") : "Approval readiness"}</p>
            <h3 className="mt-1 font-black">{props.status === "draft" && !props.canEdit ? (props.approvalReadiness.ready ? "Ready — waiting for Lead Technician to submit it" : "Waiting for Lead Technician (or whoever created the Draft, if no Technician is chosen yet) to complete and submit it") : props.approvalReadiness.ready ? (props.status === "draft" ? "Ready to submit for approval" : "Ready for approval") : (props.status === "draft" ? "Complete these items before submitting" : "Not ready for approval")}</h3>
            {props.approvalReadiness.proposed_cost > 0 && <p className="mt-2 text-sm">Quotation: S${Number(props.approvalReadiness.proposed_cost).toLocaleString("en-SG", { minimumFractionDigits: 2 })} · Lowest approval level: {roleLabel(props.approvalReadiness.required_authority)}</p>}
            {props.approvalReadiness.missing_requirements.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{props.approvalReadiness.missing_requirements.map((item) => <li key={item}>{item.replaceAll("_", " ")}</li>)}</ul>}
            {props.status === "submitted" && !props.approvalReadiness.ready && <p className="mt-2 text-sm font-semibold">The Approve button appears when the items above are in place. To get them added, press Return to Draft below and write what is needed; Lead Technician adds them and submits again.</p>}
          </section>
        )}

        {props.status === "completed" && props.verificationReadiness && (
          <section id="verification-readiness" className={`scroll-mt-24 rounded-xl border-2 p-4 ${props.verificationReadiness.verification_ready ? "border-emerald-200 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
            <p className="text-xs font-black uppercase tracking-wide">Verification readiness</p>
            <h3 className="mt-1 font-black">{props.verificationReadiness.legacy_completion_record ? "Legacy completion record — authoritative completion submission missing" : props.verificationReadiness.verification_ready ? "Ready for verification" : "Verification blocked"}</h3>
            {props.verificationReadiness.self_verification_reason_required && <p className="mt-2 text-sm font-bold">Administrator self-verification requires an audited override reason.</p>}
            {props.verificationReadiness.missing_requirements.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{props.verificationReadiness.missing_requirements.map((item) => <li key={item}>{item.replaceAll("_", " ")}</li>)}</ul>}
            {props.verificationReadiness.missing_requirements.includes("Second Technician endorsement") && props.checkerInfo && (
              <div className={`mt-3 rounded-lg border-2 p-3 text-sm ${props.checkerInfo.notSignedIn ? "border-red-500 bg-red-50 text-red-900" : "border-violet-300 bg-white text-slate-800"}`} data-testid="readiness-checker">
                <p className="font-bold">{props.checkerInfo.name ? <>Waiting for the Checking Technician: {props.checkerInfo.name}.</> : "No Checking Technician is named yet."}</p>
                {props.checkerInfo.notSignedIn && <p className="mt-1">He has never signed in to FMWorks, so he cannot endorse it.</p>}
                {props.checkerInfo.canChange
                  ? <a href="#technician-2" data-testid="readiness-change-checker" className="mt-2 flex min-h-11 items-center justify-center rounded-lg bg-violet-700 px-4 font-black text-white">{props.checkerInfo.name ? "Change the Checking Technician ↓" : "Name the Checking Technician ↓"}</a>
                  : props.checkerInfo.notSignedIn && <p className="mt-1">Ask a Supervisor to name another Checking Technician.</p>}
                {/* F2-77 (owner, 8 Dec 2026): "the app must inform each individual" — tell him directly, now. */}
                {props.canNudge && <TellBlocker workOrderId={props.id} name={props.checkerInfo.name} />}
              </div>
            )}
          </section>
        )}
        {props.currentRework && (
          <section aria-labelledby="rework-context-title" className="rounded-xl border-2 border-orange-300 bg-orange-50 p-4 text-orange-950">
            <p className="text-xs font-black uppercase tracking-wide">Rework cycle {props.currentRework.cycle}</p>
            <h3 id="rework-context-title" className="mt-1 font-black">Completed Work rejected for correction</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm"><span className="font-bold">Required correction:</span> {props.currentRework.reason}</p>
            <p className="mt-2 text-xs">Returned by {props.currentRework.actor} on {dateTimeLabel(props.currentRework.returnedAt)}. Prior Completed Work evidence remains in the audit record.</p>
            <p className="mt-2 text-sm font-bold">When resubmitting, labour hours must be the cumulative total across all work cycles.</p>
          </section>
        )}

        {props.reviewContext && decisionActions.length > 0 && (
          <section aria-labelledby="completion-decision-title" className="space-y-4 rounded-xl border-2 border-violet-200 bg-violet-50 p-4 text-violet-950">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-violet-700">Review submitted work</p>
              <h3 id="completion-decision-title" className="mt-1 text-lg font-black">Approve work, cost and documents</h3>
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="font-bold text-violet-700">Requested work</dt><dd className="mt-1 whitespace-pre-wrap">{props.reviewContext.requestedWork}</dd></div>
              <div><dt className="font-bold text-violet-700">Responsible field person / contractor</dt><dd className="mt-1">{props.reviewContext.assignee}</dd></div>
              <div><dt className="font-bold text-violet-700">Work performed statement</dt><dd className="mt-1 whitespace-pre-wrap">{props.reviewContext.completionNotes ?? "Work performed statement unavailable"}</dd></div>
              <div><dt className="font-bold text-violet-700">Cumulative labour</dt><dd className="mt-1">{props.reviewContext.cumulativeLabourHours ?? "Unavailable"} hours</dd></div>
              <div><dt className="font-bold text-violet-700">Completed</dt><dd className="mt-1">{dateTimeLabel(props.reviewContext.completedAt)}</dd></div>
              <div><dt className="font-bold text-violet-700">Evidence</dt><dd className="mt-1">{props.reviewContext.evidence}</dd></div>
              <div><dt className="font-bold text-violet-700">Final cost</dt><dd className="mt-1">{props.reviewContext.inHouse ? "Not required — in-house services, pricing waived" : props.reviewContext.finalCost === null || props.reviewContext.finalCost === undefined ? "Not yet entered — required before approval" : `S$${Number(props.reviewContext.finalCost).toFixed(2)}`}</dd></div>
              <div><dt className="font-bold text-violet-700">Approved amount</dt><dd className="mt-1">{props.reviewContext.approvedAmount === null || props.reviewContext.approvedAmount === undefined ? (props.reviewContext.inHouse ? "None — in-house work" : "None recorded — any final cost needs a reason in the review note") : `S$${Number(props.reviewContext.approvedAmount).toFixed(2)}`}{props.reviewContext.finalCost !== null && props.reviewContext.finalCost !== undefined && props.reviewContext.approvedAmount !== null && props.reviewContext.approvedAmount !== undefined && Number(props.reviewContext.finalCost) > Number(props.reviewContext.approvedAmount) ? " · Variance: a review note is required" : ""}</dd></div>
              {props.reviewContext.relatedIncident && <div className="sm:col-span-2"><dt className="font-bold text-violet-700">Related incident</dt><dd className="mt-1">{props.reviewContext.relatedIncident}</dd></div>}
            </dl>
            <a href="#work-order-evidence" className="inline-flex min-h-11 items-center font-black text-violet-800 underline decoration-2 underline-offset-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-200">Review evidence record</a>
            {props.reviewContext.priorCycles.length > 0 && (
              <details className="rounded-lg border border-violet-200 bg-white p-3">
                <summary className="cursor-pointer font-bold">Prior rework cycles ({props.reviewContext.priorCycles.length})</summary>
                <ol className="mt-3 space-y-3">
                  {props.reviewContext.priorCycles.map((cycle) => (
                    <li key={`${cycle.cycle}-${cycle.returnedAt}`} className="border-l-4 border-orange-300 pl-3 text-sm">
                      <p className="font-bold">Cycle {cycle.cycle}: {cycle.reason}</p>
                      <p className="mt-1">Prior Completed Work: {cycle.completionNotes ?? "Unavailable"} · {cycle.cumulativeLabourHours ?? "Unavailable"} hours · {cycle.evidenceIds.length} evidence item(s)</p>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {decisionActions.some(({ action }) => action === "review") && (
                <button type="button" disabled={blocked} onClick={() => openAction("review")} className="min-h-12 rounded-xl bg-emerald-700 px-5 font-black text-white disabled:opacity-50">Approve as Completed</button>
              )}
              {decisionActions.some(({ action }) => action === "return_for_rework") && (
                <button type="button" disabled={blocked} onClick={() => openAction("return_for_rework")} className="min-h-12 rounded-xl border-2 border-orange-400 bg-white px-5 font-black text-orange-900 disabled:opacity-50">Reject & Reopen</button>
              )}
            </div>
          </section>
        )}

        {/* Owner, 6 Dec 2026 (F2-53): this reminder is for the Lead Technician while the work is under way, not on a finished job. */}
        {["assigned", "in_progress"].includes(props.status) && <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950">
          <p className="font-black">Before you finish</p>
          <p className="mt-1">Marking work Completed requires a clear work-performed statement, cumulative labour hours, and at least one active After photo or PDF. Before evidence should be added whenever the original condition can be recorded safely.</p>
        </div>}

        {["assigned", "in_progress"].includes(props.status) && props.assignedToViewer && props.completionMissing.length > 0 && !props.formalCompletionAuthority && (
          <section aria-labelledby="submit-missing-title" className="rounded-xl border-2 border-red-500 bg-red-50 p-4 text-red-900">
            <p id="submit-missing-title" className="font-black">Action needed before Submit Physical Completion appears here</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{props.completionMissing.map((item) => { const href = missingHref(item); return <li key={item}>{href ? <a href={href} className="font-semibold underline">{item} Go there ↓</a> : item}</li>; })}</ul>
            <p className="mt-2 text-xs">The steps panel at the top of the page links to each place.</p>
            {/* Owner, 5 Dec 2026: Submit is shown but off until every item above is done, so it cannot be pressed too early. */}
            <button type="button" disabled data-testid="submit-locked" aria-label="Locked until the items above are done" className="mt-3 min-h-12 w-full cursor-not-allowed rounded-xl bg-slate-300 px-5 py-3 text-base font-black text-slate-600">Submit Physical Completion</button>
            <p className="mt-1 text-xs font-semibold">Turns on when every item above is done.</p>
            {/* Owner, 6 Dec 2026 (F2-44): the way to the cost, right under Submit. */}
            {props.completionMissing.some((item) => /Actual costing/.test(item)) && <a href="#actual-cost-heading" data-testid="go-cost-summary" className="mt-3 flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-700 px-5 py-3 text-base font-black text-white hover:bg-blue-800">Go to Cost Summary: press Confirm Actual Costing ↓</a>}
          </section>
        )}

        {props.canRecordWork && (
          <button type="button" disabled={blocked} onClick={() => setInteraction("record_work")} className={`min-h-12 w-full rounded-xl px-5 py-3 text-base font-black disabled:opacity-50 ${workRecordNeeded ? "bg-red-600 text-white hover:bg-red-700" : "border-2 border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {/* Owner, 6 Dec 2026 (F2-42): once the work record is saved this is not the next step, so it is a plain button. */}
            {workRecordNeeded ? "Physical Completion" : "Physical Completion: change the saved work record"}
          </button>
        )}
        {workRecordNeeded && workRecordFormOpen && (
          <p className="-mt-2 text-sm font-bold text-red-700">Enter the work-performed statement and the cumulative labour hours in the form below, then click Save Work Record.</p>
        )}

        {props.formalCompletionAuthority && ["assigned", "in_progress"].includes(props.status) && (
          <section aria-labelledby="formal-completion-title" className="rounded-xl border-2 border-violet-200 bg-violet-50 p-4 text-violet-950">
            <p className="text-xs font-black uppercase tracking-wide text-violet-700">Formal completion</p>
            <h3 id="formal-completion-title" className="mt-1 text-lg font-black">{props.operationalStage}</h3>
            <ul className="mt-4 space-y-2 text-sm">
              <li>Work record received <strong>{props.completionReadiness.workRecordReceived ? "✓" : "✕"}</strong></li>
              <li>Actual labour hours recorded <strong>{props.completionReadiness.labourHoursRecorded ? "✓" : "✕"}</strong></li>
              <li>Active After evidence <strong>{props.completionReadiness.activeAfterEvidence ? "✓" : "✕"}</strong></li>
            </ul>
            {props.completionMissing.length > 0 && <p className="mt-3 text-sm">All completion controls must pass before formal completion.</p>}
            <button type="button" disabled={blocked || !props.completionReadiness.ready} onClick={() => setInteraction("exception_complete")} className="mt-4 min-h-12 w-full rounded-xl bg-violet-700 px-5 font-black text-white disabled:cursor-not-allowed disabled:opacity-50">
              Administrator Exception Completion
            </button>
          </section>
        )}

        {interaction === "exception_complete" && (
          <form onSubmit={submitExceptionCompletion} className="space-y-4 rounded-xl border border-violet-300 bg-violet-50 p-4">
            <div><h3 className="font-black">Administrator Exception Completion</h3><p className="mt-1 text-sm">This is an exceptional audited route. The responsible field person normally submits physical completion.</p></div>
            <label className="block text-sm font-bold">Exception reason <span aria-hidden="true">*</span><textarea required rows={3} maxLength={2000} value={exceptionCompletionReason} onChange={(event) => setExceptionCompletionReason(event.target.value)} className="mt-1 w-full rounded-lg border border-violet-300 bg-white p-3" /></label>
            <div className="grid gap-3 sm:grid-cols-2"><button disabled={blocked} className="min-h-12 rounded-xl bg-violet-700 px-5 font-black text-white">Submit Exception Completion</button><button type="button" onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border bg-white px-5 font-bold">Back</button></div>
          </form>
        )}

        {props.selfRaised && (
          <p role="note" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm font-bold text-amber-950">
            You raised or are assigned to this Work Order, so you cannot {props.status === "submitted" ? "approve it" : "approve it as Completed"}. A different Approver, Supervisor or Facility Manager must do it.{props.status === "completed" ? " You can still use Reject & Reopen if the work is not acceptable." : ""}
          </p>
        )}

        {refreshingFrom !== null ? (
          <div role="status" className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 text-emerald-900">
            <p className="font-black">Saved ✓ {message ?? "The server confirmed this action."}</p>
            <p className="mt-1 text-sm">Updating the page… There is no need to click again.</p>
          </div>
        ) : primary ? (
          <div>
            {primaryWaitsForRecord
              ? <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500" data-testid="submit-after-save">Next: Save Work Record below — then this button turns on</p>
              : <p className="mb-2 text-xs font-black uppercase tracking-wide text-red-700">Next authorized action — yours to click</p>}
            {/* UAT 30 Oct 2026: the one action waiting for this person is red, matching the other "action needed" highlights. */}
            <button type="button" disabled={blocked || primaryWaitsForRecord} onClick={() => openAction(primary.action)} className="min-h-12 w-full rounded-xl disabled:!bg-slate-300 disabled:!text-slate-600 bg-red-600 px-5 py-3 text-base font-black text-white shadow-sm hover:bg-red-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-300 disabled:cursor-not-allowed disabled:opacity-50">
              {busy === primary.action ? "Submitting…" : primary.label}
            </button>
            {returnAction && (
              <button type="button" disabled={blocked} onClick={() => openAction("return")} className="mt-3 min-h-12 w-full rounded-xl border-2 border-orange-400 bg-white px-5 py-3 text-base font-black text-orange-900 disabled:opacity-50">
                {returnAction.label}
              </button>
            )}
          </div>
        ) : returnAction ? (
          <button type="button" disabled={blocked} onClick={() => openAction("return")} className="min-h-12 w-full rounded-xl border-2 border-orange-400 bg-white px-5 py-3 text-base font-black text-orange-900 disabled:opacity-50">
            {returnAction.label}
          </button>
        ) : decisionActions.length === 0 && !props.canRecordWork && !(props.formalCompletionAuthority && ["assigned", "in_progress"].includes(props.status)) && (
          <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">{props.status === "draft" && !props.canEdit ? "Nothing for you to do yet. This Work Order is still a Draft. Once it is submitted, the approval button appears here in red for the Approver." : props.waitingFor ? `Nothing for you to do here now. Waiting for ${props.waitingFor}.` : ["reviewed", "closed"].includes(props.status) ? <span data-testid="finished-nothing-to-do">This Work Order is {props.status === "closed" ? "closed" : "approved as Completed"}: nothing more to fill in, for anyone. Everything recorded is kept. <a href={`/work-orders/${props.id}/report`} className="font-bold text-teal-800 underline">Open the Job Completion Report →</a></span> : props.status === "cancelled" ? "This Work Order was cancelled: nothing to fill in." : "No workflow action is currently available for your role and this Work Order state."}</p>
        )}

        {workRecordFormOpen && (
          <form onSubmit={submitWorkRecord} aria-describedby="completion-help execution-error" className="space-y-4 rounded-xl border border-blue-200 bg-slate-50 p-4">
            <div>
              <h3 className="font-black">Physical Completion — record the work done</h3>
              <p id="completion-help" className="mt-1 text-sm text-slate-600">Saving this execution record does not formally complete or close the Work Order. The responsible field person submits physical completion; an independent authorised person verifies it afterward.</p>
            </div>
            <label className="block text-sm font-bold">Work performed statement <span aria-hidden="true">*</span>
              <textarea required rows={5} maxLength={4000} value={completionNotes} onChange={(event) => setCompletionNotes(event.target.value)} className="mt-1 min-h-32 w-full rounded-lg border border-slate-300 bg-white p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200" placeholder="Summarize the work performed, test result and resulting equipment condition." />
            </label>
            <label className="block text-sm font-bold">Cumulative labour hours <span aria-hidden="true">*</span>
              <input required type="number" min="0" step="0.25" inputMode="decimal" value={actualHours} onChange={(event) => setActualHours(event.target.value)} className="mt-1 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200" />
            </label>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><span className="font-bold">Evidence:</span> Add active After photo or PDF evidence separately before authorised completion.</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-red-600 px-5 font-black text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-300 disabled:opacity-50">{busy === "record_work" ? "Saving work record…" : "Save Work Record"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-300">Keep working</button>
            </div>
          </form>
        )}

        {interaction === "review" && (
          <form onSubmit={submitReview} aria-describedby="review-help execution-error" className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <h3 className="font-black text-emerald-950">Approve as Completed</h3>
              <p id="review-help" className="mt-1 text-sm text-emerald-900">You are approving the work done, the final cost and the supporting documents together. Your monetary limit applies to the final cost. If the final cost exceeds the approved amount, state why it is accepted. The contractor invoice follows after this approval.</p>
            </div>
            {/* UAT 9 Nov 2026: the amounts the note is about, next to the note, so the Approver need not scroll up. */}
            {props.reviewContext && !props.reviewContext.inHouse && props.reviewContext.finalCost !== null && props.reviewContext.finalCost !== undefined && (() => {
              const approved = props.reviewContext?.approvedAmount ?? null;
              const final = Number(props.reviewContext?.finalCost);
              const needsReason = final > Number(approved ?? 0);
              return (
                <p role="note" className={`rounded-lg border p-3 text-sm ${needsReason ? "border-red-300 bg-red-50 text-red-900" : "border-emerald-300 bg-white text-emerald-950"}`}>
                  <b>Final cost S${final.toFixed(2)}</b> · Approved amount {approved === null ? "none recorded" : `S$${Number(approved).toFixed(2)}`}.{" "}
                  {needsReason ? (approved === null ? `No amount was approved for this Work Order, so the final cost of S$${final.toFixed(2)} needs a reason in the review note.` : `The final cost is S$${(final - Number(approved)).toFixed(2)} above the approved amount; give the reason it is accepted.`) : "Within the approved amount."}
                </p>
              );
            })()}
            <label className="block text-sm font-bold text-emerald-950">Review note (required for a cost variance or Administrator self-review)
              <textarea rows={3} maxLength={2000} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} className="mt-1 w-full rounded-lg border border-emerald-300 bg-white p-3" placeholder="For Administrator self-verification, state the reason for exercising Administrator authority." />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-emerald-700 px-5 font-black text-white disabled:opacity-50">{busy === "review" ? "Recording approval…" : "Approve as Completed"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold">Back</button>
            </div>
          </form>
        )}

        {interaction === "return_for_rework" && (
          <form onSubmit={submitRework} aria-describedby="rework-help execution-error" className="space-y-4 rounded-xl border border-orange-300 bg-orange-50 p-4">
            <div>
              <h3 className="font-black text-orange-950">Reject & Reopen</h3>
              <p id="rework-help" className="mt-1 text-sm text-orange-900">State exactly what must be corrected. The prior Completed Work and evidence remain in the immutable activity history.</p>
            </div>
            <label className="block text-sm font-bold text-orange-950">Required correction <span aria-hidden="true">*</span>
              <textarea required rows={4} maxLength={2000} value={reworkReason} onChange={(event) => setReworkReason(event.target.value)} className="mt-1 w-full rounded-lg border border-orange-300 bg-white p-3" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-orange-700 px-5 font-black text-white disabled:opacity-50">{busy === "return_for_rework" ? "Reopening…" : "Confirm Reject & Reopen"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold">Back</button>
            </div>
          </form>
        )}

        {interaction === "approve" && (
          <form onSubmit={submitApproval} aria-describedby="approval-help execution-error" className="space-y-4 rounded-xl border border-blue-200 bg-slate-50 p-4">
            <div><h3 className="font-black">{props.inHouseWork ? "Approve the work (in-house)" : "Approve work and quotation"}</h3><p id="approval-help" className="mt-1 text-sm text-slate-600">{props.inHouseWork ? "This approves the job for the in-house team; there is no quotation. The Lead Technician is told to do it." : "This approves the Work Order and its recommended quotation so the contractor may proceed. Your monetary approval limit applies to the quotation amount."} You cannot approve a Work Order you raised or are assigned to; an Administrator doing so must state a reason.</p></div>
            <label className="block text-sm font-bold">Approval note (reason required for Administrator self-approval)
              <textarea rows={3} maxLength={1000} required={props.approvalReasonRequired} minLength={props.approvalReasonRequired ? 3 : undefined} value={approvalReason} onChange={(event) => setApprovalReason(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-red-600 px-5 font-black text-white disabled:opacity-50">{busy === "approve" ? "Submitting approval…" : "Confirm approval"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold">Back</button>
            </div>
          </form>
        )}

        {interaction === "return" && (
          <form onSubmit={submitReturn} aria-describedby="return-help execution-error" className="space-y-4 rounded-xl border border-orange-200 bg-orange-50 p-4">
            <div><h3 className="font-black text-orange-950">Return to Draft</h3><p id="return-help" className="mt-1 text-sm text-orange-900">The preparer revises the Work Order or quotation and resubmits it for approval.</p></div>
            <label className="block text-sm font-bold text-orange-950">What must be revised <span aria-hidden="true">*</span>
              <textarea required rows={3} maxLength={2000} value={returnReason} onChange={(event) => setReturnReason(event.target.value)} className="mt-1 w-full rounded-lg border border-orange-300 bg-white p-3" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-orange-700 px-5 font-black text-white disabled:opacity-50">{busy === "return" ? "Returning…" : "Return to Draft"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold">Back</button>
            </div>
          </form>
        )}

        {interaction === "cancel" && (
          <form onSubmit={submitCancellation} aria-describedby="cancellation-help execution-error" className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-4">
            <div><h3 className="font-black text-red-950">Cancel Work Order</h3><p id="cancellation-help" className="mt-1 text-sm text-red-900">Cancellation is recorded in activity history and does not delete the Work Order.</p></div>
            <label className="block text-sm font-bold text-red-950">Cancellation reason <span aria-hidden="true">*</span>
              <textarea required rows={4} maxLength={2000} value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} className="mt-1 w-full rounded-lg border border-red-300 bg-white p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-200" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button disabled={blocked} className="min-h-12 rounded-xl bg-red-700 px-5 font-black text-white disabled:opacity-50">{busy === "cancel" ? "Submitting cancellation…" : "Confirm cancellation"}</button>
              <button type="button" disabled={blocked} onClick={() => setInteraction(null)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 font-bold">Keep Work Order</button>
            </div>
          </form>
        )}

        {(props.canEdit || props.allowedActions.includes("cancel") || props.canDuplicate) && (
          <div className="border-t border-slate-200 pt-4">
            <p className="mb-3 text-xs font-black uppercase tracking-wide text-slate-500">Secondary actions</p>
            {props.raiseAgain && <p className="mb-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-800">This Work Order is cancelled and cannot be resumed. To carry out the work, raise it again as a new Draft. It keeps a link to this one and goes through approval again.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {props.canEdit && <button type="button" disabled={blocked} className={`min-h-11 rounded-lg px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-300 ${props.editNeeded ? "bg-red-600 text-white" : "border border-slate-300"}`} onClick={() => router.push(`/work-orders/${props.id}/edit`)}>Edit Work Order</button>}
              {props.allowedActions.includes("cancel") && <button type="button" disabled={blocked} onClick={() => openAction("cancel")} className="min-h-11 rounded-lg border border-red-300 px-4 text-sm font-bold text-red-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-200">Cancel Work Order</button>}
              {props.canDuplicate && <button type="button" disabled={blocked} onClick={() => void duplicate()} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-300">{busy === "duplicate" ? "Creating draft…" : props.raiseAgain ? "Raise again as new Draft" : "Duplicate as draft"}</button>}
            </div>
          </div>
        )}

        {error && <div id="execution-error" role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800">{/cost ledger/i.test(error) ? "Not submitted: the cost is not confirmed by you, the Lead Technician, yet." : error}
          {/cost ledger/i.test(error) && <a href="#actual-cost-heading" data-testid="error-go-cost-summary" className="mt-2 flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 font-black text-white">Go to Cost Summary: press Confirm Actual Costing ↓</a>}</div>}
        {message && refreshingFrom === null && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">{message}</div>}
      </div>
    </section>
  );
}
