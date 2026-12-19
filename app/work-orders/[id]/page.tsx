import type { ReactNode } from "react";
import HandoverPanel from "@/components/work-orders/handover-panel";
import JobChecklist from "@/components/work-orders/job-checklist";
import { loadWorkOrderChecklist } from "@/lib/job-checklist-data";
import { missingCount } from "@/lib/job-checklist";
import { runShiftHandover } from "@/lib/roster-handover";
import { dayLabel, onDuty, rosterPeriod } from "@/lib/roster";
import FixedBefore, { type LearningMatch } from "@/components/fault-library/fixed-before";
import ShareLearning, { type SharedLearning } from "@/components/fault-library/share-learning";
import { loadAssistantSettings } from "@/lib/assistant/settings";
import HelpContext from "@/components/help/help-context";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import WorkOrderDrawings from "@/components/work-order-drawings";
import ReleaseOneWorkspace from "@/components/work-orders/release-one-workspace";
import ContractorNeeded from "@/components/work-orders/contractor-needed";
import TrialEvaluation from "@/components/work-orders/trial-evaluation";
import FinanceSummary from "@/components/work-orders/finance-summary";
import SlaCountdown from "@/components/work-orders/sla-countdown";
import type { SlaClockRow } from "@/lib/sla/card";
import type { RegisterRow } from "@/lib/finance-register";
import EvidencePanel from "@/components/evidence/evidence-panel";
import DocumentCorrectionControl from "@/components/work-orders/document-correction-control";
import TechnicianPicker from "@/components/work-orders/technician-picker";
import CopiedParties, { type CopyGroup } from "@/components/work-orders/copied-parties";
import { loadFacilityTeams } from "@/lib/facility-team";
import ActualWorkTimes from "@/components/work-orders/actual-work-times";
import TechnicianEndorsement, { type Endorsement, type QuotationSummary } from "@/components/work-orders/technician-endorsement";
import WorkCompletionSteps, { type CompletionStep } from "@/components/work-orders/work-completion-steps";
import { DEFAULT_ENDORSEMENT_STAGE, endorsementStageLabel } from "@/lib/facility-settings";
import { appointedTechniciansNext, nextStepKey, responsibilityFor, stepCoveredByReview, stepPassedOver, withReviewEndorsementDue, type Responsibility, type ResponsibilityContext, type TimelineStepKey } from "@/lib/work-orders/timeline-responsibility";
import { contractorPaymentExpected } from "@/lib/work-orders/timeline-payment-expected";
import { canMutateWorkOrderEvidence } from "@/lib/evidence";
import WorkOrderActions from "@/components/work-orders/work-order-actions";
import DraftNextSteps from "@/components/work-orders/draft-next-steps";
import { draftNextSteps } from "@/lib/work-orders/next-steps";
import WorkOrderAssignment from "@/components/work-orders/work-order-assignment";
import WorkOrderDecisionHeader from "@/components/work-orders/work-order-decision-header";
import AssetLinkControl from "@/components/assets/asset-link-control";
import { getCurrentIdentity } from "@/lib/auth";
import { assetReferenceLabel } from "@/lib/assets/presentation";
import { canLinkWorkOrderAsset, type AssetSummary } from "@/lib/assets/types";
import { operationalLabel, roleLabel, workOrderStatusLabel } from "@/lib/product-terminology";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { drawingForPlace } from "@/lib/help/places";
import { buildWorkOrderDecisionModel, safeHumanLabel } from "@/lib/work-orders/decision-header";
import { authorizedExecutionActions } from "@/lib/work-orders/execution-interaction";
import { TakeOverJob } from "@/components/work-orders/take-over-job";
import { canAct, canAssign, canTakeOver, canEdit, canRecordWork, canSetSecondTechnician, canSetTechnician, isApprovalAuthority, isPreparer } from "@/lib/work-orders/permissions";
import { deriveWorkOrderOperationalStage } from "@/lib/work-orders/operational-stage";
import { FACILITY_DRAWING_COLUMNS, facilityDrawingSrc, markupDrawingsFor, type FacilityDrawingRow } from "@/lib/facility-drawings";
import { activeReworkContext, reworkHistory } from "@/lib/work-orders/rework";
import {
  WORK_ORDER_ACTIONS,
  type WorkOrderAction,
  type WorkOrderStatus,
} from "@/lib/work-orders/types";

export const revalidate = 0;

/** Lifecycle v2 steps shown in the Workflow timeline (stage names follow Roles & Stages). */
function timelineSteps(order: Record<string, unknown>, endorsedAt: { submission: string | null; review: string | null }, endorsementSetting: string, invoiceUploadedAt: string | null = null,
  noPayable: { approvedAt: string | null } | null = null) {
  const at = (value: unknown) => (typeof value === "string" && value ? value : null);
  // Owner, 5 Dec 2026 (F2-34): a planned-maintenance job raised and submitted by the maintenance plan itself (same
  // minute) had no Draft prepared by anyone, so "Create the Draft" and "Submit for approval" are not steps of that job.
  // It starts with one card: raised automatically by the maintenance plan, with the date.
  const created = at(order.created_at), submitted = at(order.submitted_at);
  const raisedByPlan = Boolean(order.pm_occurrence_id) && Boolean(created) && Boolean(submitted)
    && Math.abs(new Date(submitted!).getTime() - new Date(created!).getTime()) <= 120000;
  const steps: Array<{ key: string; label: string; at: string | null; note?: string }> = raisedByPlan
    ? [{ key: "raised-by-plan", label: "Raised automatically by the maintenance plan", at: created }]
    : [{ key: "created", label: "Create the Draft", at: created }];
  if (!raisedByPlan && ["before_submission", "both"].includes(endorsementSetting) && !order.emergency_work) steps.push({ key: "endorse-submission", label: "Checking Technician checks the Draft", at: endorsedAt.submission });
  if (!raisedByPlan) steps.push({ key: "submitted", label: "Submit for approval", at: submitted });
  steps.push(
    // F2-72 (owner, 8 Dec 2026): an emergency job is done before its quotation is approved, so the card says when
    // that approval happens instead of looking like a step the Approver skipped.
    { key: "approved", label: order.emergency_work ? "Approve the quotation (after the work)" : "Approve", at: at(order.approved_at) },
    { key: "started", label: "Start the work", at: at(order.actual_work_started_at) ?? at(order.started_at) },
    { key: "finished", label: "Finish the work", at: at(order.actual_work_ended_at) },
    { key: "completed", label: "Submit Physical Completion", at: at(order.completed_at) },
  );
  if (["before_review", "both"].includes(endorsementSetting) || order.emergency_work) steps.push({ key: "endorse-review", label: "Checking Technician endorses (work and final cost)", at: endorsedAt.review });
  steps.push(
    // Owner, 3 Dec 2026: Finance is emailed automatically at this step.
    { key: "reviewed", label: "Approve as Completed (Finance is emailed)", at: at(order.reviewed_at) },
  );
  // UAT 7 Nov 2026: a contractor job shows the invoice upload as its own step, so Closed is clearly Finance's payment.
  // UAT 9 Nov 2026: with no contractor payment there is no invoice; the step is the No payment required decision.
  if (!order.in_house_work && noPayable) steps.push({ key: "invoiced", label: "Approve No payment required (no contractor payment)", at: noPayable.approvedAt });
  else if (!order.in_house_work) steps.push({ key: "invoiced", label: "Upload the contractor invoice", at: invoiceUploadedAt });
  steps.push(
    { key: "closed", label: "Close (paid, or no payment due)", at: at(order.closed_at) },
  );
  if (at(order.cancelled_at)) steps.push({ key: "cancelled", label: workOrderStatusLabel("cancelled"), at: at(order.cancelled_at) });
  return steps;
}

/** Elapsed time between two timestamps, e.g. "2 d 3 h 15 min". */
function formatDuration(start: string | null, end: string | null) {
  if (!start || !end) return null;
  const minutes = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60;
  return [days ? `${days} d` : "", hours ? `${hours} h` : "", `${rest} min`].filter(Boolean).join(" ");
}

function formatDateTime(value: string | null) {
  if (!value) return "Pending";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function display(value: unknown) {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

function hasValue(value: unknown) {
  return value !== null && value !== undefined && value !== "";
}

function auditNote(value: string | null) {
  if (!value) return null;
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function LoadFailure({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700" role="alert">
      {message}
    </div>
  );
}

export default async function WorkOrderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const justCreated = (await searchParams)?.created === "1";
  const identity = await getCurrentIdentity();
  if (!identity) redirect(`/login?next=/work-orders/${id}`);
  // UAT 1 Dec 2026: a broken link (e.g. /work-orders/undefined) says "not found" rather than "could not be loaded".
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const supabase = await createClient();
  await runShiftHandover(supabase); // M43/F2-69: jobs not yet started follow the duty crew at the shift change
  const orderQuery = supabase
    .from("work_orders")
    .select("*, categories(name), departments(code,name,colour_tag), asset:assets(asset_tag,name,asset_type,criticality,lifecycle_status,site,location,system:asset_systems(name,system_code))")
    .eq("id", id);
  const { data: order, error: orderError } = await orderQuery.maybeSingle();

  if (orderError) {
    return (
      <main className="mx-auto max-w-5xl space-y-6 p-6 lg:p-8">
        <Link href="/work-orders" className="text-sm font-medium text-blue-700 hover:underline">← All work orders</Link>
        <LoadFailure message="This work order could not be loaded. Please try again." />
      </main>
    );
  }
  if (!order) notFound();

  const status = order.status as WorkOrderStatus;
  // D-35 (5 Nov 2026): a cancelled Work Order cannot be resumed; its Technician raises it again as a new Draft.
  const canRaiseAgain = identity.role === "technician" && status === "cancelled" && (order.assigned_technician_id === identity.userId || order.requested_by === identity.userId);
  const context = {
    role: identity.role,
    actorId: identity.userId,
    requesterId: order.requested_by,
    assignedTechnicianId: order.assigned_technician_id,
    status,
  };
  let allowedActions = WORK_ORDER_ACTIONS.filter((action) => canAct(action, context));
  if (status === "assigned") {
    allowedActions = allowedActions.filter((action) => action !== (order.accepted_at ? "accept" : "start"));
  } else {
    allowedActions = allowedActions.filter((action) => action !== "accept");
  }
  if (["closed", "cancelled"].includes(status)) allowedActions = [];

  const assignmentAllowed = canAssign(identity.role, status);
  let assigneeLoadFailed = false;
  let technicians: Array<{ id: string; name: string; detail: string | null }> = [];
  let vendors: Array<{ id: string; name: string; detail: string | null }> = [];
  let teams: Array<{ id: string; name: string }> = [];

  if (assignmentAllowed) {
    const [technicianResult, vendorResult, teamResult] = await Promise.all([
      supabase.from("profiles").select("id,display_name,trade_discipline,department").eq("role", "technician").eq("is_active", true).is("deleted_at", null).order("display_name"),
      supabase.from("vendors").select("id,name,trade").eq("active", true).is("deleted_at", null).order("name"),
      supabase.from("maintenance_teams").select("id,name").eq("is_active", true).is("deleted_at", null).order("name"),
    ]);
    assigneeLoadFailed = Boolean(technicianResult.error || vendorResult.error || teamResult.error);
    if (!assigneeLoadFailed) {
      technicians = (technicianResult.data ?? []).map((item) => ({
        id: item.id,
        name: item.display_name,
        detail: [item.trade_discipline, item.department].filter(Boolean).join(" · ") || null,
      }));
      vendors = (vendorResult.data ?? []).map((item) => ({ id: item.id, name: item.name, detail: item.trade }));
      teams = (teamResult.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    }
  }

  // UAT 3 Dec 2026: after a shift handover the stored "assigned_to" text could still name the previous Technician;
  // the Lead Technician's own name comes first.
  let resolvedAssignee = order.assigned_technician_id ? null : safeHumanLabel(order.assigned_to);
  if (!resolvedAssignee && order.assigned_technician_id) {
    resolvedAssignee = technicians.find((item) => item.id === order.assigned_technician_id)?.name ?? null;
    if (!resolvedAssignee) {
      const { data } = await supabase.from("profiles").select("display_name").eq("id", order.assigned_technician_id).maybeSingle();
      resolvedAssignee = safeHumanLabel(data?.display_name);
    }
    // F2-75 (owner, 8 Dec 2026): Ahmad Rahim's view of FW-2026-0619 said "Lead Technician: Not yet assigned" while
    // Hari Nair was the assigned Technician. A Technician may not read another Technician's profile, so the name
    // lookup fails; say that someone is assigned instead of claiming nobody is.
    if (!resolvedAssignee) resolvedAssignee = "A Technician of this facility (name not shown)";
  } else if (!resolvedAssignee && order.assigned_vendor_id) {
    resolvedAssignee = vendors.find((item) => item.id === order.assigned_vendor_id)?.name ?? null;
    if (!resolvedAssignee) {
      const { data } = await supabase.from("vendors").select("name").eq("id", order.assigned_vendor_id).maybeSingle();
      resolvedAssignee = safeHumanLabel(data?.name);
    }
  } else if (!resolvedAssignee && order.assigned_team_id) {
    resolvedAssignee = teams.find((item) => item.id === order.assigned_team_id)?.name ?? null;
    if (!resolvedAssignee) {
      const { data } = await supabase.from("maintenance_teams").select("name").eq("id", order.assigned_team_id).maybeSingle();
      resolvedAssignee = safeHumanLabel(data?.name);
    }
  }

  const [evidenceResult, incidentResult, approvalReadinessResult, verificationReadinessResult, closureReadinessResult] = await Promise.all([
    supabase.from("evidence_items").select("id,category,deleted_at").eq("work_order_id", id),
    order.incident_id
      ? supabase.from("incidents").select("id,incident_number,severity,status").eq("id", order.incident_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ["draft", "submitted"].includes(status) ? supabase.rpc("work_order_approval_summary", { p_work_order_id: id }) : Promise.resolve({ data: null, error: null }),
    status === "completed" && isApprovalAuthority(identity.role)
      ? supabase.rpc("work_order_verification_readiness", { p_work_order_id: id })
      : Promise.resolve({ data: null, error: null }),
    status === "reviewed" ? supabase.rpc("work_order_closure_readiness", { p_work_order_id: id }) : Promise.resolve({ data: null, error: null }),
  ]);
  const evidenceItems = evidenceResult.error ? [] : evidenceResult.data ?? [];
  const evidenceCount = evidenceResult.error ? undefined : evidenceItems.filter((item) => !item.deleted_at).length;
  const hasActiveAfterEvidence = evidenceItems.some((item) => item.category === "after" && !item.deleted_at);
  const operationalStage = deriveWorkOrderOperationalStage({
    status,
    startedAt: order.started_at,
    completionNotes: order.completion_notes,
    actualLabourHours: order.actual_labour_hours,
    evidence: evidenceItems,
  });
  // D-24: contractor work with an approved quotation is submitted with the final cost and the official quotation.
  const quotationPackageRequired = ["assigned", "in_progress"].includes(status) && !order.in_house_work && !order.emergency_work;
  const [controlResult, finalCostResult2] = quotationPackageRequired ? await Promise.all([
    supabase.from("work_order_financial_controls").select("approved_budget").eq("work_order_id", id).maybeSingle(),
    supabase.from("work_order_final_cost_submissions").select("id,status,variation_order").eq("work_order_id", id).maybeSingle(),
  ]) : [{ data: null, error: null }, { data: null, error: null }];
  const approvedBudget = (controlResult.data as { approved_budget: number | null } | null)?.approved_budget ?? null;
  const savedFinalCost = finalCostResult2.data as { id: string; status: string; variation_order: boolean | null } | null;
  const revisedQuotationCount = savedFinalCost?.variation_order === true
    ? (await supabase.from("work_order_final_cost_documents").select("id", { count: "exact", head: true }).eq("final_cost_submission_id", savedFinalCost.id).is("deleted_at", null)).count ?? 0
    : 0;
  // M44 (owner, 1 Dec 2026): planned maintenance with a job checklist — every item recorded before physical completion.
  const checklist = await loadWorkOrderChecklist(supabase, id, (order as { pm_occurrence_id?: string | null }).pm_occurrence_id ?? null);
  const checklistLeft = missingCount(checklist.items, checklist.results);
  const canRecordChecklist = ["assigned", "in_progress"].includes(status)
    && (order.assigned_technician_id === identity.userId || ["supervisor", "facility_manager", "approver", "administrator"].includes(identity.role));
  const costConfirmedBy = (order as { actual_costs_confirmed_by?: string | null }).actual_costs_confirmed_by ?? null;
  const costConfirmedByOther = Boolean((order as { actual_costs_confirmed_at?: string | null }).actual_costs_confirmed_at) && Boolean(order.assigned_technician_id) && costConfirmedBy !== order.assigned_technician_id;
  const completionMissing = [
    checklistLeft > 0 ? `Job checklist: ${checklistLeft} item${checklistLeft === 1 ? "" : "s"} not yet recorded.` : null,
    !hasActiveAfterEvidence ? "At least one active After photo or PDF is required." : null,
    // Owner, 6 Dec 2026 (F2-43): same order as the Steps box, so the timeline's Do this now points to the same step.
    quotationPackageRequired && approvedBudget !== null && (!savedFinalCost || savedFinalCost.status === "draft") ? "Final Cost Reconciliation has not been saved (price unchanged, or variation order with the revised quotation)." : null,
    quotationPackageRequired && approvedBudget !== null && savedFinalCost?.variation_order === true && revisedQuotationCount === 0 ? "The contractor's revised quotation for the variation order has not been attached." : null,
    // Owner, 5 Dec 2026 (FW-2026-0051 "Failed - retry required"): Submit stays off until the costing is confirmed.
    !(order as { actual_costs_confirmed_at?: string | null }).actual_costs_confirmed_at ? "Actual costing not confirmed: in Cost Summary press Confirm Actual Costing (also when there is no cost)." : null,
    // Owner, 6 Dec 2026 (F2-42): the database accepts the costing only when the Lead Technician who submits confirmed it
    // himself. A confirmation by an earlier Lead (before a take-over or reassignment) no longer counts; say so.
    costConfirmedByOther ? "Actual costing was confirmed by an earlier Lead Technician, not by you: in Cost Summary press Confirm Actual Costing again (the current Lead Technician must confirm it)." : null,
    !String(order.completion_notes ?? "").trim() ? "Work-performed statement has not been recorded." : null,
    order.actual_labour_hours === null || Number(order.actual_labour_hours) < 0 ? "Valid cumulative labour hours have not been recorded." : null,
  ].filter((item): item is string => Boolean(item));
  const completionHref = (item: string) => item.startsWith("Job checklist") ? "#job-checklist" : /After photo/.test(item) ? "#work-order-evidence"
    : /Actual costing/.test(item) ? "#actual-cost-heading" : /Final Cost|revised quotation/.test(item) ? "#final-cost-heading" : "#execution-title";
  if (completionMissing.length > 0) allowedActions = allowedActions.filter((action) => !["complete", "submit_physical_completion"].includes(action));
  const approvalSummary = approvalReadinessResult.error ? null : approvalReadinessResult.data as { ok?: boolean; ready: boolean; missing_requirements: string[]; lowest_authority: string | null; quoted_cost: number | null; can_approve: boolean; approval_blocker?: string | null; approval_blocker_message: string | null } | null;
  const approvalReadiness = approvalSummary?.ok ? {
    ready: approvalSummary.ready,
    missing_requirements: [
      ...approvalSummary.missing_requirements,
      ...(status === "submitted" && approvalSummary.ready && !approvalSummary.can_approve && approvalSummary.approval_blocker_message ? [approvalSummary.approval_blocker_message] : []),
    ],
    required_authority: approvalSummary.lowest_authority ?? "administrator",
    proposed_cost: Number(approvalSummary.quoted_cost ?? 0),
  } : null;
  const verificationReadiness = verificationReadinessResult.error ? null : verificationReadinessResult.data as { verification_ready: boolean; missing_requirements: string[]; completion_event_found: boolean; legacy_completion_record: boolean; self_verification_reason_required: boolean } | null;
  // An Administrator who raised or is assigned to the Work Order may still approve, with an audited reason.
  const approvalReasonRequired = status === "submitted" && approvalSummary?.approval_blocker === "OVERRIDE_REASON_REQUIRED";
  if (status === "submitted" && approvalSummary?.can_approve !== true && !approvalReasonRequired) allowedActions = allowedActions.filter((action) => action !== "approve");
  if (status === "draft" && approvalSummary?.ready !== true) allowedActions = allowedActions.filter((action) => action !== "submit");
  if (status === "completed" && verificationReadiness?.verification_ready !== true) allowedActions = allowedActions.filter((action) => action !== "review");
  const closureReadiness = closureReadinessResult.error ? null : closureReadinessResult.data as { ready?: boolean; missing_requirements?: string[]; resolution?: string | null } | null;
  if (status === "reviewed" && closureReadiness?.ready !== true) allowedActions = allowedActions.filter((action) => action !== "close");
  if (identity.role === "administrator" && order.assigned_technician_id !== identity.userId && ["assigned", "in_progress"].includes(status)) {
    allowedActions = allowedActions.filter((action) => action !== "accept" && action !== "start");
  }
  const relatedIncident = incidentResult.error ? null : incidentResult.data;
  const [finalCostResult, financialControlResult, copiedResult, directoryResult, facilityTechniciansResult, endorsementResult, facilitySettingResult, facilityDrawingsResult] = await Promise.all([
    status === "completed" ? supabase.from("work_order_final_cost_submissions").select("confirmed_actual_cost,status").eq("work_order_id", id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    status === "completed" ? supabase.from("work_order_financial_controls").select("approved_budget,quoted_cost").eq("work_order_id", id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supabase.from("work_order_copied_parties").select("profile_id").eq("work_order_id", id),
    supabase.rpc("work_order_people_directory"),
    canSetTechnician(identity.role, status) || canSetSecondTechnician(identity.role, status) ? supabase.rpc("work_order_facility_technicians", { p_work_order_id: id }) : Promise.resolve({ data: [], error: null }),
    supabase.from("work_order_endorsements").select("id,stage,endorsed_by,statement,endorsed_at,checklist").eq("work_order_id", id).order("endorsed_at", { ascending: true }),
    order.facility_id ? supabase.from("facility_settings").select("endorsement_stage,designated_approver_id").eq("facility_id", order.facility_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    order.facility_id ? supabase.from("facility_drawings").select(FACILITY_DRAWING_COLUMNS).eq("facility_id", order.facility_id).eq("active", true).order("code") : Promise.resolve({ data: [], error: null }),
  ]);
  const facilityDrawings = (facilityDrawingsResult.error ? [] : facilityDrawingsResult.data ?? []) as FacilityDrawingRow[];
  // UAT 18 Nov 2026: Facility One's built-in drawings are shown only for Facility One.
  const { data: drawingFacility } = order.facility_id ? await supabase.from("sites").select("code,name").eq("id", order.facility_id).maybeSingle() : { data: null };
  const markupDrawings = markupDrawingsFor(facilityDrawings, drawingFacility as { code: string | null; name: string | null } | null);
  // Owner, 13 Dec 2026 (F2-84): every Work Order says where the work is: the room, and the drawing that shows it, with a link.
  const areaId = (order as { facility_area_id?: string | null }).facility_area_id ?? null;
  const { data: areaRow } = areaId ? await supabase.from("facility_areas").select("area_code,name,level,drawing_reference").eq("id", areaId).maybeSingle() : { data: null };
  const area = areaRow as { area_code: string; name: string; level: string | null; drawing_reference: string | null } | null;
  const assetLocation = (order as { asset?: { location?: string | null } | null }).asset?.location ?? null;
  const whereDrawing = drawingForPlace({ reference: area?.drawing_reference, level: area?.level, code: area?.area_code, text: (order as { location?: string | null }).location ?? assetLocation },
    facilityDrawings.map((d) => ({ id: d.id, code: d.code, title: d.title, revision: d.revision ?? null })));
  const whereRoom = area ? `${area.area_code.replace(/^([A-Z]?\d+)-/i, "$1.")} ${area.name}` : (order as { location?: string | null }).location ?? assetLocation ?? null;
  const finalCost = finalCostResult.error ? null : (finalCostResult.data as { confirmed_actual_cost: number } | null)?.confirmed_actual_cost ?? null;
  const approvedAmount = financialControlResult.error ? null : (financialControlResult.data as { approved_budget: number | null } | null)?.approved_budget ?? null;
  const copiedIds = (copiedResult.error ? [] : copiedResult.data ?? []).map((row) => String(row.profile_id));
  const people = (directoryResult.error ? [] : (directoryResult.data ?? []) as Array<{ id: string; display_name: string; role: string }>).map((person) => ({ id: person.id, name: person.display_name, role: person.role }));
  const facilityTechnicians = (facilityTechniciansResult.error ? [] : (facilityTechniciansResult.data ?? []) as Array<{ id: string; display_name: string; trade_discipline: string | null; email?: string | null }>).map((item) => ({ id: item.id, name: item.display_name, detail: [item.trade_discipline, item.email].filter(Boolean).join(" · ") || null }));
  const nameById = new Map(people.map((person) => [person.id, person.name]));
  // D-49 (10 Nov 2026): the named Checking Technician (independent checker), if any.
  const secondTechnicianId = (order as { second_technician_id?: string | null }).second_technician_id ?? null;
  // Owner, 6 Dec 2026 (F2-46): name the Checking Technician even before his first sign-in (the staff directory lists only
  // people who have signed in), and say plainly that he has not signed in yet.
  let secondTechnicianName: string | null = null;
  if (secondTechnicianId) {
    secondTechnicianName = nameById.get(secondTechnicianId) ?? null;
    if (!secondTechnicianName && isAdminConfigured()) {
      const { data: checkerProfile } = await createAdminClient().from("profiles").select("display_name").eq("id", secondTechnicianId).maybeSingle();
      const checkerName = (checkerProfile as { display_name?: string | null } | null)?.display_name ?? null;
      secondTechnicianName = checkerName ? `${checkerName} (has not signed in to FMWorks yet)` : null;
    }
    secondTechnicianName ??= "a Technician who has not signed in to FMWorks yet (the Supervisor can name another)";
  }
  const checkerNotSignedIn = Boolean(secondTechnicianId) && !nameById.has(String(secondTechnicianId));
  const isNamedT2 = Boolean(secondTechnicianId) && identity.userId === secondTechnicianId;
  const endorsements: Endorsement[] = (endorsementResult.error ? [] : (endorsementResult.data ?? []) as Array<{ id: string; stage: "submission" | "review"; endorsed_by: string; statement: string; endorsed_at: string; checklist?: { checks?: string[]; award_basis_note?: string | null } | null }>)
    .map((row) => ({ id: row.id, stage: row.stage, endorser: nameById.get(row.endorsed_by) ?? "Technician", statement: row.statement, endorsed_at: row.endorsed_at, checks: row.checklist?.checks ?? [], awardBasis: row.checklist?.award_basis_note ?? null }));
  // D-25: quotations for the independent checker to compare (awarded = approved, else recommended contractor).
  const quotationResult = ["draft", "completed"].includes(status) ? await supabase.rpc("work_order_contractor_quotations", { p_work_order_id: id }) : null;
  const rawQuotations = quotationResult && !quotationResult.error && quotationResult.data && typeof quotationResult.data === "object"
    ? ((quotationResult.data as { quotations?: unknown }).quotations as Array<{ id: string; vendor_id: string; status: string; total_amount: number; quotation_ref: string | null; contractor_legal_name: string | null }> | undefined) ?? [] : [];
  const checkerQuotations: QuotationSummary[] = rawQuotations.filter((quote) => ["submitted", "approved"].includes(quote.status)).map((quote) => ({
    id: quote.id, contractor: quote.contractor_legal_name ?? "Contractor", amount: Number(quote.total_amount), reference: quote.quotation_ref,
    awarded: quote.status === "approved" || (quote.status === "submitted" && quote.vendor_id === order.recommended_vendor_id),
  }));
  // F2-73 (owner, 8 Dec 2026): Siti Rahman could not approve FW-2026-0619 because Hari Nair had only saved the
  // after-the-fact quotation as a Draft. The timeline must point at Hari to submit it before it points at her.
  const quotationDraftNow = !(order as { in_house_work?: boolean }).in_house_work && rawQuotations.some((quote) => ["draft", "returned"].includes(quote.status));
  const quotationAwaitingApprovalNow = !(order as { in_house_work?: boolean }).in_house_work && rawQuotations.some((quote) => quote.status === "submitted");
  const latestEndorsement = {
    submission: endorsements.filter((item) => item.stage === "submission").map((item) => item.endorsed_at).sort().at(-1) ?? null,
    review: endorsements.filter((item) => item.stage === "review").map((item) => item.endorsed_at).sort().at(-1) ?? null,
  };
  const endorsementStageValue = (facilitySettingResult.data as { endorsement_stage?: string } | null)?.endorsement_stage ?? DEFAULT_ENDORSEMENT_STAGE;
  const endorsementStage = endorsementStageLabel(endorsementStageValue);
  // D-34: who is responsible for each timeline step, and which step is next.
  const [paymentRow, dispositionRow] = ["reviewed", "closed"].includes(status)
    ? await Promise.all([
      supabase.from("contractor_payment_assessments").select("id,invoice_uploaded_at").eq("work_order_id", id).maybeSingle(),
      supabase.from("work_order_financial_dispositions").select("status,proposed_by,approved_at").eq("work_order_id", id).maybeSingle(),
    ])
    : [{ data: null, error: null }, { data: null, error: null }];
  // UAT 9 Nov 2026: a non-in-house Work Order approved as Completed without any contractor payment has nothing to invoice.
  const disposition = (dispositionRow.error ? null : dispositionRow.data) as { status: string | null; proposed_by: string | null; approved_at: string | null } | null;
  // F2-66: before the review, a contractor job still expects a payment; the payment
  // assessment is only created by the review. Do not show "No payment required" yet.
  const contractorPayable = contractorPaymentExpected({
    status,
    inHouse: Boolean((order as { in_house_work?: boolean }).in_house_work),
    paymentExists: Boolean(paymentRow.data),
    paymentLookupFailed: Boolean(paymentRow.error),
  });
  const designatedApproverId = (facilitySettingResult.data as { designated_approver_id?: string | null } | null)?.designated_approver_id ?? null;
  const responsibilityContext: ResponsibilityContext = {
    technician1Name: order.assigned_technician_id ? nameById.get(order.assigned_technician_id) ?? resolvedAssignee ?? null : null,
    technician1Id: order.assigned_technician_id ?? null,
    technician2Name: secondTechnicianName,
    technician2Id: secondTechnicianId,
    approverName: designatedApproverId ? nameById.get(designatedApproverId) ?? null : null,
    endorserName: {
      submission: endorsements.filter((item) => item.stage === "submission").at(-1)?.endorser ?? null,
      review: endorsements.filter((item) => item.stage === "review").at(-1)?.endorser ?? null,
    },
    inHouse: Boolean((order as { in_house_work?: boolean }).in_house_work),
    invoiceUploaded: Boolean((paymentRow.data as { invoice_uploaded_at?: string | null } | null)?.invoice_uploaded_at),
    contractorPayable,
    quotationDraft: quotationDraftNow,
    quotationAwaitingApproval: quotationAwaitingApprovalNow,
    preparer: { id: (order as { requested_by?: string | null }).requested_by ?? null, name: (order as { requested_by?: string | null }).requested_by ? nameById.get(String((order as { requested_by?: string | null }).requested_by)) ?? null : null },
    noPayment: { status: disposition?.status ?? null, proposedBy: disposition?.proposed_by ?? null },
    viewer: { id: identity.userId, role: identity.role },
  };
  // D-11/D-20: the database decides whether the review endorsement is due (it must cover the current final cost
  // and any variation order); readable by the second Technician as well as the reviewers.
  const endorsementStatusResult = status === "completed" ? await supabase.rpc("work_order_endorsement_status", { p_work_order_id: id }) : null;
  const endorsementStatus = (endorsementStatusResult && !endorsementStatusResult.error ? endorsementStatusResult.data : null) as
    { ok?: boolean; due?: boolean; superseded?: boolean; blocked?: { code: string; message: string } | null;
      final_cost?: { final_contractor_amount: number; variation_order: boolean | null; variation_justification: string | null; documents: number } | null } | null;
  const reviewEndorsementDue = status === "completed" && endorsementStatus?.ok === true && endorsementStatus.due === true;
  // F2-76 (owner, 8 Dec 2026): Farid endorsed at 7:28 pm; Hari then submitted the after-the-fact quotation, which changed
  // the final cost the endorsement must cover. The old endorsement is not "Done" any more, so the timeline names the
  // Checking Technician — not the Facility Manager — as the next person, and his own page turns red with the checklist.
  const timeline = withReviewEndorsementDue(timelineSteps(order, latestEndorsement, endorsementStageValue, (paymentRow.data as { invoice_uploaded_at?: string | null } | null)?.invoice_uploaded_at ?? null,
    contractorPayable ? null : { approvedAt: disposition?.status === "approved" ? disposition.approved_at : null }), reviewEndorsementDue);
  const nextKey = nextStepKey(timeline, status);
  // UAT 7 Nov 2026: while a Draft is not ready to submit, the submit step points to the first missing item
  // (e.g. Proposal / Quotation), not to the Submit button, which is not there yet.
  const draftOutstanding = status === "draft" && approvalReadiness ? draftNextSteps(approvalReadiness.missing_requirements, id) : [];
  const pointToOutstanding = (key: string, responsibility: Responsibility): Responsibility => {
    // Owner, 5 Dec 2026 (F2-35): "Do this now" on Submit Physical Completion sent the Technician to the Submit button while
    // the checklist, cost and record were still open. It now points to the first open step, the same one Ollie shows.
    if (key === "completed" && completionMissing.length > 0) {
      const first = completionMissing[0];
      const more = completionMissing.length > 1 ? ` (${completionMissing.length} items left)` : "";
      return { ...responsibility, action: `finish the steps first: ${first.replace(/\.$/, "")}${more}; then submit Physical Completion`, href: completionHref(first), section: "the first open step" };
    }
    if (key !== "submitted" || draftOutstanding.length === 0) return responsibility;
    const first = draftOutstanding[0];
    const more = draftOutstanding.length > 1 ? ` (${draftOutstanding.length} items to do)` : "";
    return { ...responsibility, action: `finish the Draft first — ${first.label}${more} — then submit it for approval`, href: first.href ?? "#next-steps", section: "what is missing" };
  };
  const baseResponsibility = nextKey ? pointToOutstanding(nextKey, responsibilityFor(nextKey as TimelineStepKey, responsibilityContext)) : null;
  // UAT 21 Nov 2026: "approve" with no Approve button confused the Approver. When the Work Order is not ready, say what is missing.
  const approvalMissingNow = status === "submitted" && approvalSummary && approvalSummary.can_approve !== true && !approvalReasonRequired ? (approvalSummary.missing_requirements ?? []) : [];
  const nextResponsibility = baseResponsibility && nextKey === "approved" && approvalMissingNow.length > 0
    ? { ...baseResponsibility, action: `not ready to approve yet — ${approvalMissingNow.length} item(s) missing (${approvalMissingNow.slice(0, 2).join("; ")}${approvalMissingNow.length > 2 ? "; …" : ""}). Return it to Draft and say what to add` }
    : baseResponsibility;
  const canEndorse = identity.role === "technician" && identity.userId !== order.assigned_technician_id && identity.userId !== order.requested_by && ["draft", "completed"].includes(status)
    && (!secondTechnicianId || isNamedT2);
  const actualTimes = { started: (order as { actual_work_started_at?: string | null }).actual_work_started_at ?? null, ended: (order as { actual_work_ended_at?: string | null }).actual_work_ended_at ?? null };
  const actualTimesEditable = order.assigned_technician_id === identity.userId && ["assigned", "in_progress", "completed"].includes(status);
  const showActualTimes = actualTimesEditable || Boolean(actualTimes.started) || ["in_progress", "completed", "reviewed", "closed"].includes(status);
  const copiedEditable = !["closed", "cancelled"].includes(status) && (isPreparer(context) || isApprovalAuthority(identity.role));
  // M43: shift handover — the job's handovers, a handover waiting for this person, and the facility's Technicians.
  const { data: handoverRows } = await supabase.from("work_order_handovers").select("id,from_id,to_id,note,kind,status,handed_at,accepted_at").eq("work_order_id", id).order("handed_at");
  const { data: facilityStaff } = order.facility_id ? await supabase.rpc("visible_facility_memberships") : { data: [] };
  const staffNames = new Map(((facilityStaff ?? []) as Array<{ profile_id: string; display_name: string | null }>).map((m) => [m.profile_id, m.display_name ?? "Technician"]));
  const handoverName = (who: string) => staffNames.get(who) ?? (who === identity.userId ? "You" : "Technician");
  const handovers = ((handoverRows ?? []) as Array<{ id: string; from_id: string; to_id: string; note: string | null; kind: string; status: string; handed_at: string; accepted_at: string | null }>)
    .map((h) => ({ id: h.id, from: handoverName(h.from_id), to: handoverName(h.to_id), note: h.note, kind: h.kind, status: h.status, handed_at: h.handed_at, accepted_at: h.accepted_at, to_id: h.to_id }));
  const offeredHandover = handovers.find((h) => h.status === "offered" && h.to_id === identity.userId) ?? null;
  const duty = order.facility_id ? await onDuty(supabase, order.facility_id) : null;
  const nextNames = new Set(duty?.next?.technicians ?? []);
  const handoverTechnicians = ((facilityStaff ?? []) as Array<{ profile_id: string; facility_id: string; membership_role: string; display_name: string | null }>)
    .filter((m) => m.facility_id === order.facility_id && m.membership_role === "technician" && m.profile_id !== order.assigned_technician_id && m.profile_id !== order.second_technician_id)
    .map((m) => ({ id: m.profile_id, name: m.display_name ?? "Technician", next: nextNames.has(m.display_name ?? "") }))
    .sort((a, b) => Number(b.next) - Number(a.next) || a.name.localeCompare(b.name, "en", { numeric: true }));
  const canHandOver = order.assigned_technician_id === identity.userId && ["approved", "assigned", "in_progress"].includes(status) && !order.daily_round_date;
  // M42: a fault reported from the Daily round or weekly checks names its checklist record.
  const raisedFromId = (order as { raised_from_round_id?: string | null }).raised_from_round_id ?? null;
  const { data: raisedFrom } = raisedFromId
    ? await supabase.from("round_records").select("number,kind,period_start").eq("id", raisedFromId).maybeSingle()
    : { data: null as { number: string; kind: string; period_start: string } | null };
  const fieldFacilityPermission = order.facility_id
    ? await supabase.rpc("field_work_facility_permitted", { p_facility_id: order.facility_id })
    : { data: false };
  // M48 (owner, 1 Dec 2026): who holds the job, so a Technician of the facility can take over a job held by a non-Technician.
  // A Technician may not read other people's profiles, so the holder's role comes from the facility's memberships.
  let holder: { role: string; display_name: string | null } | null = null;
  if (order.assigned_technician_id) {
    const { data: members } = await supabase.rpc("visible_facility_memberships");
    const rows = ((members ?? []) as Array<{ profile_id: string; facility_id: string; membership_role: string; display_name: string | null }>)
      .filter((row) => row.profile_id === order.assigned_technician_id);
    const here = rows.find((row) => row.facility_id === order.facility_id);
    holder = here
      ? { role: here.membership_role, display_name: here.display_name }
      : rows.some((row) => row.membership_role === "technician")
        ? { role: "technician", display_name: rows[0].display_name }
        : { role: "administrator", display_name: order.assigned_to ?? null };
  }
  // UAT 3 Dec 2026 (owner): say when the Lead Technician is next on duty, instead of calling him "specially appointed".
  let leadShift: string | null = null;
  if (duty && order.facility_id && order.assigned_technician_id && !duty.technicians.some((t) => t.id === order.assigned_technician_id)) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
    const next = (await rosterPeriod(supabase, order.facility_id, today, 3))
      .find((s) => s.technician_ids.includes(order.assigned_technician_id) && (s.shift_date > duty.shift_date || (s.shift_date === duty.shift_date && s.kind === "night" && duty.shift === "day")));
    leadShift = next ? `on duty ${next.shift_date === today ? (next.kind === "night" ? "tonight" : "today") : dayLabel(next.shift_date)} (${next.kind} shift)` : "not rostered in the next days (specially appointed)";
  }
  // Owner, 4 Dec 2026: Copied parties lists only this facility's staff, by role (supervisors included), never another facility's.
  const readyIds = new Set(people.map((p) => p.id));
  const facilityTeam = copiedEditable && order.facility_id
    ? (await loadFacilityTeams({ userId: identity.userId, role: identity.role })).teams.find((team) => team.id === order.facility_id) ?? null : null;
  // F2-68 (owner, 8 Dec 2026): a facility with no Finance member cannot deliver invoice or payment notices.
  const facilityFinance = facilityTeam ? [...facilityTeam.tiers, ...facilityTeam.side].find((tier) => tier.role === "finance")?.people ?? [] : null;
  const financeCoverageMissing = facilityFinance !== null && facilityFinance.length === 0;
  const copyGroups: CopyGroup[] | null = facilityTeam
    ? [...facilityTeam.tiers, ...facilityTeam.side].filter((tier) => tier.role !== "finance").map((tier) => ({
        title: tier.title, people: tier.people.map((p) => ({ id: p.id, name: p.name, role: tier.role, post: p.post ?? null, ready: readyIds.has(p.id) })) }))
    : null;
  // F2-51: the facility's Technicians who have never signed in (not offered by the database), shown greyed in the pickers.
  const notReadyTechnicians = (facilityTeam?.tiers.find((tier) => tier.role === "technician")?.people ?? [])
    .filter((p) => !facilityTechnicians.some((t) => t.id === p.id)).map((p) => ({ id: p.id, name: p.name }));
  const leadOnDutyNow = Boolean(duty && order.assigned_technician_id && duty.technicians.some((t) => t.id === order.assigned_technician_id));
  const takeOverAllowed = canTakeOver({
    role: identity.role, actorId: identity.userId, status, assignedTechnicianId: order.assigned_technician_id,
    holderRole: holder ? holder.role : "technician", checkingTechnicianId: order.second_technician_id ?? null,
    started: Boolean(order.started_at), actorOnDuty: Boolean(duty?.technicians.some((t) => t.id === identity.userId)),
    holderOnDuty: duty ? duty.technicians.some((t) => t.id === order.assigned_technician_id) : undefined,
    contractorOrTeam: Boolean(order.assigned_vendor_id || order.assigned_team_id), facilityMember: fieldFacilityPermission.data === true,
  });
  const heldByManager = Boolean(holder && holder.role !== "technician" && ["approved", "assigned", "in_progress"].includes(status));
  const { data: openDocumentCorrection } = await supabase
    .from("work_order_document_corrections")
    .select("id,reason")
    .eq("work_order_id", id)
    .eq("status", "open")
    .maybeSingle();
  const evidenceCanMutate = canMutateWorkOrderEvidence({ role: identity.role, userId: identity.userId, assignedTechnicianId: order.assigned_technician_id, status, hasActiveFacilityMembership: fieldFacilityPermission.data === true, correctionOpen: Boolean(openDocumentCorrection), creatorId: order.user_id, requesterId: order.requested_by });
  const assetLabel = assetReferenceLabel(order.asset_id, order.asset as { asset_tag: string; name: string } | null);
  // M34: the O&M manual and other documents filed with the asset, for the Technician to cross-reference.
  const { data: assetDocuments } = order.asset_id ? await supabase.from("asset_documents").select("id,title,kind").eq("asset_id", order.asset_id).eq("active", true).order("uploaded_at", { ascending: false }) : { data: [] as Array<{ id: string; title: string; kind: string }> };
  const assetLinkAllowed = canLinkWorkOrderAsset(identity.role) && !["closed", "cancelled"].includes(status);
  const assetOptionsResult = assetLinkAllowed
    ? await supabase.from("assets").select("id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,system:asset_systems(name,system_code)").neq("lifecycle_status", "decommissioned").order("asset_tag")
    : { data: [], error: null };
  const assetOptions = (assetOptionsResult.error ? [] : assetOptionsResult.data ?? []) as unknown as AssetSummary[];

  const { data: activity, error: activityError } = await supabase
    .from("activity_logs")
    .select("id,action,from_status,to_status,actor,note,created_at")
    .eq("work_order_id", id)
    .order("created_at", { ascending: false });
  const priorReworkCycles = reworkHistory(activity ?? []);
  const firstApproval = [...(activity ?? [])].reverse().find((row) => row.to_status === "approved" && row.from_status !== "approved") ?? null;
  const lastCompletion = (activity ?? []).find((row) => row.to_status === "reviewed" && row.from_status !== "reviewed") ?? null;
  // Owner, 5 Dec 2026 (F2-33): the timeline records what actually happened, by whom; a cancelled Work Order says so plainly.
  const isCancelledJob = status === "cancelled";
  const cancelledAt = (order as { cancelled_at?: string | null }).cancelled_at ?? null;
  const cancellationReason = (order as { cancellation_reason?: string | null }).cancellation_reason ?? null;
  const cancelEntryRaw = (activity ?? []).find((row) => row.to_status === "cancelled") ?? null;
  // Owner, 5 Dec 2026 (F2-34): the 20 Nov trial clean-up (D-68) ran under the Super-Administrator's account; credit the
  // clean-up, not the person.
  const cancelledByCleanUp = /^Trial load reduced/i.test(cancellationReason ?? "");
  const cancelEntry = cancelEntryRaw ? { ...cancelEntryRaw, actor: cancelledByCleanUp ? "the trial clean-up (owner decision D-68, 20 Nov 2026)" : cancelEntryRaw.actor } : null;
  const submitEntry = [...(activity ?? [])].reverse().find((row) => row.to_status === "submitted" && row.from_status !== "submitted") ?? null;
  const doneByFor = (key: string): { label: string; name: string } | null => {
    const requester = (order as { requested_by?: string | null }).requested_by;
    if (key === "raised-by-plan") return { label: "Raised by", name: `Maintenance plan (automatic)${order.source_reference ? ` ${order.source_reference}` : ""}` };
    if (key === "created") return order.pm_occurrence_id ? { label: "Raised by", name: "Maintenance plan (automatic)" } : requester && nameById.get(requester) ? { label: "Raised by", name: nameById.get(requester)! } : null;
    if (key === "submitted") return submitEntry?.actor ? { label: "Submitted by", name: submitEntry.actor } : null;
    if (key === "approved") return firstApproval?.actor ? { label: "Approved by", name: firstApproval.actor } : null;
    if (key === "reviewed") return lastCompletion?.actor ? { label: "Approved as Completed by", name: lastCompletion.actor } : null;
    return null;
  };
  // Done steps first, then the cancellation, then the steps never reached.
  const timelineView = timeline.map((step, index) => ({ step, index }));
  if (isCancelledJob) timelineView.sort((a, b) => {
    const rank = (x: { step: { key: string; at: string | null } }) => x.step.key === "cancelled" ? 1 : x.step.at ? 0 : 2;
    return rank(a) - rank(b) || a.index - b.index;
  });
  const currentRework = activeReworkContext(String(order.status), activity ?? []);
  // A Technician who can check this Work Order is told in advance while the work is still under way (D-25 follow-up, 30 Oct).
  const upcomingCheck = identity.role === "technician" && identity.userId !== order.assigned_technician_id && identity.userId !== order.requested_by
    && (!secondTechnicianId || isNamedT2)
    && ["assigned", "in_progress"].includes(status) && ["before_review", "both"].includes(endorsementStageValue);
  const endorsementRequired = (status === "draft" && Boolean(approvalSummary?.missing_requirements?.includes("Second Technician endorsement")))
    || (status === "completed" && (reviewEndorsementDue || Boolean(verificationReadiness?.missing_requirements?.includes("Second Technician endorsement"))));

  // Shown only for Work Orders raised from condition monitoring or a prediction (not leftover references on reactive work).
  const predictive = ["condition_based", "predictive"].includes(order.source);
  const overviewFields = [
    ["Source", operationalLabel(String(order.source))],
    ["Estimated hours", order.estimated_hours],
    ["Contact number", order.contact_number],
  ].filter(([, value]) => hasValue(value));
  // D-12/D-20: who is responsible and who endorses, by name.
  const assignedTechnicianName = order.assigned_technician_id ? nameById.get(String(order.assigned_technician_id)) ?? resolvedAssignee : null;
  const contractorName = order.assigned_vendor_id
    ? vendors.find((item) => item.id === order.assigned_vendor_id)?.name
      ?? safeHumanLabel((await supabase.from("vendors").select("name").eq("id", order.assigned_vendor_id).maybeSingle()).data?.name)
    : null;
  const endorserNames = (stage: "submission" | "review") => [...new Set(endorsements.filter((item) => item.stage === stage).map((item) => item.endorser))].join(", ");
  const endorsingTechnician = endorserNames("review") || endorserNames("submission")
    ? [endorserNames("submission") && `${endorserNames("submission")} (before submission)`, endorserNames("review") && `${endorserNames("review")} (work and final cost)`].filter(Boolean).join("; ")
    : secondTechnicianName ? `Not yet endorsed — ${secondTechnicianName} (Checking Technician) endorses after the work is submitted` : "Not yet endorsed — any other Technician of this facility";
  const assignmentFields = [
    ["Assigned Technician", assignedTechnicianName ?? resolvedAssignee],
    ["Endorsing Technician", endorsingTechnician],
    ["Contractor", contractorName],
    ["Assigned by", safeHumanLabel(order.assigned_by)],
    ["Assigned at", order.assigned_at ? formatDateTime(order.assigned_at) : null],
  ].filter(([, value]) => hasValue(value));
  const jobInstructionFields = [["Original / imported instructions", order.internal_notes]].filter(([, value]) => hasValue(value));
  const fieldWorkFields = [
    ["Work performed", order.completion_notes],
    ["Actual labour hours", order.actual_labour_hours],
  ].filter(([, value]) => hasValue(value));
  const predictiveFields = [
    ["Source reference", order.source_reference],
    ["Alert reference", order.alert_id],
    ["Prediction reference", order.prediction_reference],
    ["Health score", order.health_score_at_creation],
    ["Failure probability", order.failure_probability],
    ["Predicted failure", order.predicted_failure_date],
    ["Confidence", order.confidence_score],
    ["Recommended action", order.recommended_action],
  ].filter(([, value]) => hasValue(value));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const decisionModel = buildWorkOrderDecisionModel({
    priority: String(order.priority),
    status: String(order.status),
    dueDate: order.due_date,
    today,
    assignedTechnicianId: order.assigned_technician_id,
    assignedVendorId: order.assigned_vendor_id,
    assignedTeamId: order.assigned_team_id,
    recordedAssignee: order.assigned_to,
    resolvedAssignee,
    incidentLinked: Boolean(order.incident_id),
    incidentReference: relatedIncident?.incident_number,
    incidentSeverity: relatedIncident?.severity,
    incidentStatus: relatedIncident?.status,
    evidenceCount,
    reworkReason: currentRework?.reason,
    operationalStage: operationalStage.label,
  });
  // UAT 1 Dec 2026 (owner): an approved job with no Technician asks the manager to assign one (the duty Technician is
  // recommended), instead of offering "Accept assignment", which would make the manager the Technician himself.
  const needsTechnician = assignmentAllowed && !order.assigned_technician_id && !order.assigned_vendor_id && !order.assigned_team_id;
  // UAT 1 Dec 2026 (owner): a Facility Manager, Approver or Super-Administrator assigns a Technician; he is not offered
  // "Accept assignment" / "Accept Work" on an unassigned job, which would make him the job's Technician himself.
  if (needsTechnician && ["facility_manager", "approver", "administrator"].includes(identity.role)) {
    allowedActions = allowedActions.filter((action) => action !== "accept" && action !== "accept_responsibility");
  }
  const nextAction = takeOverAllowed
    ? "Take over this job"
    : needsTechnician
    ? "Assign a Technician"
    : identity.role === "administrator" && ["assigned", "in_progress"].includes(status)
    ? operationalStage.nextAction
    : authorizedExecutionActions(String(order.status), allowedActions)[0]?.label ?? null;
  const location = [order.site, order.location].filter(Boolean).join(" · ") || "Location not recorded";

  // Work stage for the assigned Technician: the page follows the order of the tasks (UAT 29 Oct 2026).
  const workStage = ["assigned", "in_progress"].includes(status) && order.assigned_technician_id === identity.userId;
  const contractorPackage = quotationPackageRequired && approvedBudget !== null;
  const completionSteps: CompletionStep[] = [
    { label: "Start the work", done: status === "in_progress" || Boolean(order.started_at), href: "#execution-title" },
    // Owner, 5 Dec 2026 (F2-35): the job checklist is one of the steps, in the same list Ollie walks through.
    ...(checklist.items.length > 0 ? [{ label: "Fill in the job checklist", done: checklistLeft === 0, href: "#job-checklist", note: checklistLeft > 0 ? `${checklistLeft} item${checklistLeft === 1 ? "" : "s"} not yet recorded.` : undefined }] : []),
    { label: "Add After photos of the finished work", done: hasActiveAfterEvidence, href: "#work-order-evidence" },
    { label: "Enter when the work actually started and ended", done: Boolean(actualTimes.started && actualTimes.ended), href: "#actual-work-times" },
    ...(contractorPackage ? [
      { label: "Final Cost Reconciliation: price unchanged, or variation order", done: Boolean(savedFinalCost && savedFinalCost.status !== "draft"), href: "#final-cost-heading" },
      ...(savedFinalCost?.variation_order === true ? [{ label: "Attach the contractor's revised quotation", done: revisedQuotationCount > 0, href: "#final-cost-heading" }] : []),
    ] : []),
    // Owner, 6 Dec 2026 (F2-43): one thing at a time; for contractor work the final charge comes in before the cost is confirmed.
    { label: "Confirm the cost record", done: Boolean(order.actual_costs_confirmed_at) && !costConfirmedByOther, href: "#actual-cost-heading", note: contractorPackage ? "Itemised lines are optional; confirm even if there are none." : undefined },
    { label: "Record the work done (statement and labour hours)", done: Boolean(String(order.completion_notes ?? "").trim()) && order.actual_labour_hours !== null && order.actual_labour_hours !== undefined, href: "#execution-title" },
    { label: "Submit Physical Completion for review", done: false, href: "#execution-title", note: completionMissing.length ? `Still needed: ${completionMissing.length} item${completionMissing.length === 1 ? "" : "s"} above.` : "Everything is ready." },
  ];
  // UAT 2 Nov 2026: while a Draft is missing something, the preparer's sections that need it are outlined in red.
  const draftMissing = status === "draft" && isPreparer(context) ? approvalReadiness?.missing_requirements ?? [] : [];
  const needsBefore = draftMissing.includes("Before photo, video or voice note of the site");
  const needsLocation = draftMissing.includes("Location marked on the layout plan");
  const needsQuotation = draftMissing.some((item) => item === "Recommended contractor quotation" || item.startsWith("Quotations:"));
  const needsEdit = draftMissing.some((item) => item === "Due date has passed — update the due date" || item === "Reason the work is needed");
  // D-37 (6 Nov 2026): Lead Technician can ask for a contractor; a trial contractor's completed job is scored here.
  const showContractorNeeded = order.assigned_technician_id === identity.userId && !order.in_house_work && ["draft", "submitted"].includes(status);
  const contractorRequestResult = showContractorNeeded
    ? await supabase.from("contractor_requests").select("id,service,reason,status,raised_at").eq("work_order_id", id).order("raised_at", { ascending: false })
    : null;
  const contractorRequests = ((contractorRequestResult && !contractorRequestResult.error ? contractorRequestResult.data : []) ?? [])
    .map((row) => { const r = row as { id: string; service: string; reason: string; status: string; raised_at: string }; return { id: r.id, service: r.service, reason: r.reason, status: r.status, raisedAt: r.raised_at }; });
  let trialEl: ReactNode = null;
  if (["reviewed", "closed"].includes(status) && order.assigned_vendor_id && order.facility_id) {
    const { data: trialAdmission } = await supabase.from("contractor_admissions").select("id")
      .eq("facility_id", order.facility_id).eq("vendor_id", order.assigned_vendor_id).eq("status", "on_trial").maybeSingle();
    if (trialAdmission) {
      const [{ data: trialScores }, { data: trialVendor }, { data: trialSettings }] = await Promise.all([
        supabase.from("contractor_trial_evaluations").select("scored_by,scorer_capacity,quality,on_time,safety,documents,price,comments").eq("work_order_id", id),
        supabase.from("vendors").select("name").eq("id", order.assigned_vendor_id).maybeSingle(),
        supabase.rpc("contractor_admission_settings", { p_facility_id: order.facility_id }),
      ]);
      const scored = (trialScores ?? []) as Array<{ scored_by: string; scorer_capacity: string; quality: number; on_time: number; safety: number; documents: number; price: number; comments: string | null }>;
      const evaluators = ((trialSettings as { evaluators?: string[] } | null)?.evaluators ?? ["facility_manager", "approver", "technician_1", "technician_2"]);
      const capacity = order.assigned_technician_id === identity.userId ? "technician_1"
        : identity.role === "technician" && ((endorsementResult.data ?? []) as Array<{ endorsed_by: string }>).some((item) => item.endorsed_by === identity.userId) ? "technician_2"
        : identity.role === "facility_manager" ? "facility_manager"
        : ["approver", "supervisor"].includes(identity.role) ? "approver" : null;
      const canScore = Boolean(capacity && evaluators.includes(capacity)) && !scored.some((item) => item.scored_by === identity.userId);
      trialEl = <TrialEvaluation workOrderId={id} contractor={(trialVendor as { name?: string } | null)?.name ?? "The contractor"} canScore={canScore}
        scores={scored.map((item) => ({ capacity: item.scorer_capacity, quality: item.quality, onTime: item.on_time, safety: item.safety, documents: item.documents, price: item.price, comments: item.comments }))} />;
    }
  }
  // D-39 (7 Nov 2026): Finance and the Administrator see a summary of what Finance needs at the top of the page.
  let financeSummaryEl: ReactNode = null;
  if (["finance", "administrator"].includes(identity.role)) {
    const { data: financeRows, error: financeError } = ["reviewed", "closed"].includes(status)
      ? await supabase.rpc("finance_completed_work_register", { p_work_order_id: id })
      : { data: [], error: null };
    if (!financeError) financeSummaryEl = <FinanceSummary row={((financeRows ?? []) as RegisterRow[])[0] ?? null} status={status} />;
  }
  // D-45 (9 Nov 2026): the SLA countdown, visible to everyone who can see the Work Order.
  const slaClockResult = await supabase.from("work_order_sla_clocks")
    .select("started_at,acknowledgement_deadline,response_deadline,attendance_deadline,make_safe_deadline,rectification_deadline,acknowledged_at,responded_at,attended_at,made_safe_at,rectified_at")
    .eq("work_order_id", id).maybeSingle();
  const slaClock = slaClockResult.error ? null : (slaClockResult.data as SlaClockRow | null);
  const workspaceEl = <>
    <ReleaseOneWorkspace id={id} role={identity.role} status={status} userId={identity.userId} quotationNeeded={needsQuotation} workRecordVersion={`${order.actual_labour_hours ?? ""}|${order.completion_notes ?? ""}`} leadName={order.assigned_technician_id ? resolvedAssignee : null} />
    {showContractorNeeded && <ContractorNeeded workOrderId={id} requests={contractorRequests} />}
    {trialEl}
  </>;
  const actionsEl = (
      <WorkOrderActions
        id={id}
        checkerInfo={{ name: secondTechnicianName, notSignedIn: checkerNotSignedIn, canChange: canSetSecondTechnician(identity.role, status) }}
        canNudge={isApprovalAuthority(identity.role) && !["closed", "cancelled"].includes(status)}
        reference={order.work_order_number}
        title={order.title}
        location={location}
        priority={order.priority}
        dueDate={order.due_date}
        overdue={decisionModel.due.state === "overdue"}
          technician={identity.role === "technician"}
        status={status}
        allowedActions={allowedActions as WorkOrderAction[]}
        approvalReasonRequired={approvalReasonRequired}
        canEdit={canEdit(context)}
        editNeeded={needsEdit}
        canDuplicate={(isApprovalAuthority(identity.role) || canRaiseAgain) && !order.pm_occurrence_id}
        raiseAgain={canRaiseAgain}
        inHouseWork={Boolean(order.in_house_work)}
        waitingFor={nextResponsibility && !nextResponsibility.viewerIsResponsible ? `${nextResponsibility.who} (${nextResponsibility.role}) to ${nextResponsibility.action}` : null}
        selfRaised={isApprovalAuthority(identity.role) && identity.role !== "administrator" && ["submitted", "completed"].includes(status)
          && ((order as { requested_by?: string | null }).requested_by === identity.userId || order.assigned_technician_id === identity.userId)}
        canRecordWork={canRecordWork(context) && !(identity.role === "administrator" && operationalStage.completion.workRecordReceived && operationalStage.completion.labourHoursRecorded)}
        formalCompletionAuthority={identity.role === "administrator" && order.assigned_technician_id !== identity.userId}
        completionReadiness={operationalStage.completion}
        operationalStage={operationalStage.label}
        completionMissing={completionMissing}
        assignedToViewer={order.assigned_technician_id === identity.userId}
        approvalReadiness={approvalReadiness}
        verificationReadiness={verificationReadiness}
        recordedWork={order.completion_notes}
        recordedHours={order.actual_labour_hours}
        currentRework={currentRework}
        reviewContext={status === "completed" ? {
          requestedWork: order.description || "Requested work description unavailable.",
          assignee: resolvedAssignee ?? "Responsible field person unavailable",
          completionNotes: order.completion_notes,
          cumulativeLabourHours: order.actual_labour_hours,
          completedAt: order.completed_at,
          evidence: decisionModel.evidence.label,
          relatedIncident: relatedIncident?.incident_number ?? null,
          priorCycles: priorReworkCycles,
          finalCost,
          inHouse: Boolean((order as { in_house_work?: boolean }).in_house_work),
          approvedAmount,
        } : undefined}
      />
  );
  const evidenceEl = (
      <div id="work-order-evidence" className={needsBefore ? "rounded-xl border-4 border-red-600 p-3" : undefined}>
        {needsBefore && <p className="mb-2 inline-block rounded bg-red-600 px-3 py-1 text-sm font-black uppercase tracking-wide text-white">Action needed — add a Before photo, video or voice note</p>}
        <EvidencePanel parentType="work_order" parentId={id} canMutate={evidenceCanMutate} canDelete={evidenceCanMutate} readOnlyReason={status==="submitted" ? "This Work Order is awaiting approval. The preparer may still add supporting photos, video or voice notes; other users view evidence only." : !order.assigned_technician_id ? "This Work Order has no assigned field owner. Authorized management must record an assignment before field evidence can be added."
          // Owner, 30 Nov 2026: say plainly who adds the photos, and when.
          : ["approved", "assigned", "in_progress"].includes(status) && order.assigned_technician_id !== identity.userId ? `Photos, videos and voice notes are added by Lead Technician of this job, ${resolvedAssignee ?? "the assigned Technician"}, while doing the work. You can view them here.`
          : status === "approved" && order.assigned_technician_id === identity.userId ? "Press Start the work first; then add Before photos of the fault and After photos of the finished work here."
          // Owner, 2 Dec 2026 ("the annual switchroom report cannot be submitted"): evidence is locked once the work is submitted.
          : status === "completed" && !openDocumentCorrection ? (order.assigned_technician_id === identity.userId
            ? "The work is submitted, so evidence is locked. To add a missing document (e.g. the test report as PDF): press Withdraw Completion for Correction in the Supporting-document correction box below, upload it, then submit physical completion again; or ask the Supervisor or Facility Manager to open a correction."
            : isApprovalAuthority(identity.role) ? "The work is submitted, so evidence is locked. To let the Lead Technician add a missing document (e.g. the test report), open a Supporting-document correction below with the reason; close it after checking the document." : undefined)
          : ["reviewed", "closed"].includes(status) && !openDocumentCorrection && isApprovalAuthority(identity.role) ? "The job is approved, so evidence is locked. To add a missing document, open a Supporting-document correction below." : undefined} />
      </div>
  );

  // D-59a: what the team learnt on similar jobs, and what was learnt on this one.
  const [matchResult, learningResult, assistantSettings] = await Promise.all([
    status === "cancelled" ? Promise.resolve({ data: [] as LearningMatch[] }) : supabase.rpc("work_order_learning_matches", { p_work_order_id: id, p_limit: 3 }),
    supabase.from("work_order_learnings").select("id,shared_by,shared_by_name,confirmed_cause,fix_that_worked,tip,ai_suggestion,hidden_at,created_at").eq("work_order_id", id).order("created_at"),
    loadAssistantSettings(supabase),
  ]);
  const learningMatches = ((matchResult as { data: unknown }).data ?? []) as LearningMatch[];
  const sharedLearnings = ((learningResult as { data: unknown }).data ?? []) as SharedLearning[];
  const workDone = ["completed", "reviewed", "closed"].includes(status);
  const onThisJob = [order.assigned_technician_id, (order as { second_technician_id?: string | null }).second_technician_id, order.requested_by].includes(identity.userId)
    || ["approver", "supervisor", "facility_manager", "administrator"].includes(identity.role);
  const canShareLearning = workDone && onThisJob;
  const canHideLearning = ["administrator", "facility_administrator", "facility_manager"].includes(identity.role);

  // Owner, 6 Dec 2026 (F2-57): when the next step is someone else's, the timeline still sends each person to their own part:
  // a Supervisor to the person he must assign or the decision he must make; a Technician to his Lead or Checking duty.
  const approverRole = ["supervisor", "facility_manager", "approver", "administrator"].includes(identity.role);
  // F2-62 (owner, 7 Dec 2026): both are named, so say plainly who acts next, by name.
  const appointedNow = approverRole ? appointedTechniciansNext(status, resolvedAssignee, secondTechnicianName) : null;
  const yourPart: { text: string; href: string } | null = nextResponsibility?.viewerIsResponsible || ["closed", "cancelled"].includes(status) ? null
    : approverRole
      ? (!order.assigned_technician_id && canSetTechnician(identity.role, status) ? { text: "assign the Lead Technician", href: "#lead-technician" }
        : !order.assigned_technician_id && needsTechnician ? { text: "choose who does the work (Lead Technician or contractor)", href: "#primary-assignment" }
        : !secondTechnicianId && canSetSecondTechnician(identity.role, status) ? { text: "name the Checking Technician", href: "#technician-2" }
        : checkerNotSignedIn && canSetSecondTechnician(identity.role, status) ? { text: "the Checking Technician has never signed in: name another", href: "#technician-2" }
        : status === "completed" ? quotationDraftNow ? { text: `wait for ${resolvedAssignee ?? "the Lead Technician"} to submit the after-the-fact quotation; then approve it and Approve as Completed`, href: "#proposal-heading" }
          : order.approved_at ? { text: "after the endorsement, review the work and Approve as Completed", href: "#verification-readiness" }
          : { text: "after the endorsement, approve the quotation, then Approve as Completed", href: "#verification-readiness" }
        : status === "reviewed" ? { text: "check the payment step (contractor invoice or No payment required)", href: "#payment-heading" }
        : appointedNow ? { text: `nothing else to do now — you have appointed ${appointedNow.lead} (Lead) and ${appointedNow.checker} (Checking); next ${appointedNow.lead} ${appointedNow.action}; you will be told when it is your turn (${appointedNow.turn})`, href: "#people-on-this-job" }
        : nextResponsibility ? { text: `nothing to press now; next ${nextResponsibility.who} (${nextResponsibility.role}) to ${nextResponsibility.action}`, href: "#people-on-this-job" }
        : { text: "nothing to press now; check who is on the job", href: "#people-on-this-job" })
    : identity.role === "technician"
      ? (order.assigned_technician_id === identity.userId ? { text: ["assigned", "in_progress"].includes(status) ? "you are the Lead Technician: your steps to submit" : quotationDraftNow ? "you are the Lead Technician: press Submit for Approval on the after-the-fact quotation" : "you are the Lead Technician: see what happens next", href: ["assigned", "in_progress"].includes(status) ? "#work-completion-steps" : quotationDraftNow ? "#proposal-heading" : "#execution-title" }
        : isNamedT2 ? { text: status === "completed"
            ? reviewEndorsementDue ? "you are the Checking Technician: check and endorse now" : "your endorsement is done; the Approver reviews the work next"
            : "you are the Checking Technician: nothing until the work is submitted; see what you will check", href: "#technician-endorsement" }
        : { text: "you are not on this job; see who is", href: "#people-on-this-job" })
    : null;

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/work-orders" className="text-sm font-medium text-blue-700 hover:underline">← All work orders</Link>
        {/* Owner, 3 Dec 2026: "make a good report for management viewing" — one page with people, times, results and sign-offs. */}
        {["completed", "reviewed", "closed"].includes(status) && <Link href={`/work-orders/${id}/report`} className="min-h-11 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800">📄 Job Completion Report</Link>}
      </div>
      <HelpContext id={id} reference={order.work_order_number ?? "Work Order"} status={status} inHouse={Boolean(order.in_house_work)} missing={draftMissing.map(String)} checklist={checklist.items.length > 0}
        part={order.assigned_technician_id === identity.userId ? "lead" : secondTechnicianId && secondTechnicianId === identity.userId ? "checker" : ["supervisor", "facility_manager", "approver", "administrator"].includes(identity.role) ? "approver" : order.requested_by === identity.userId ? "raiser" : "none"}
        lead={resolvedAssignee ?? undefined} checker={secondTechnicianName ?? undefined}
        viewerIsNext={Boolean(nextResponsibility?.viewerIsResponsible)}
        endorsementSuperseded={reviewEndorsementDue && Boolean(endorsementStatus?.superseded)}
        blocker={nextResponsibility && !nextResponsibility.viewerIsResponsible ? `${nextResponsibility.who} (${nextResponsibility.role}) to ${nextResponsibility.action}` : null}
        quotationDraft={quotationDraftNow}
        duplicate={Boolean((order as { duplicated_from_id?: string | null }).duplicated_from_id)}
        people={[
          { part: "Lead Technician (does the work)", name: resolvedAssignee ?? "not assigned yet", id: order.assigned_technician_id ?? null },
          { part: "Checking Technician (checks and endorses)", name: secondTechnicianName ?? "not named yet", id: secondTechnicianId },
          { part: "Raised by", name: order.pm_occurrence_id ? "Maintenance plan (automatic)" : (order.requested_by ? nameById.get(order.requested_by) ?? "not recorded" : "not recorded"), id: order.pm_occurrence_id ? null : order.requested_by ?? null },
          ...(duty?.supervisor?.name ? [{ part: "Duty Supervisor now (approves and reviews)", name: duty.supervisor.name, id: duty.supervisor.id }] : []),
        ]}
        todo={["assigned", "in_progress"].includes(status) && order.assigned_technician_id === identity.userId ? completionSteps.filter((step) => !step.done).map((step) => ({ label: step.label, href: step.href })) : undefined} />

      {/* F2-84: where the work is, and the drawing that shows it. */}
      <section aria-label="Where the work is" data-testid="work-order-where" className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-sky-300 bg-sky-50 p-4 text-sm text-sky-950">
        <span aria-hidden className="text-xl">📍</span>
        <div className="min-w-0 flex-1">
          <p className="font-black">Where: {whereRoom ?? "location not recorded"}{drawingFacility && (drawingFacility as { name?: string | null }).name ? ` · ${(drawingFacility as { name?: string | null }).name}` : ""}</p>
          <p className="mt-0.5">{whereDrawing
            ? <>Shown on drawing <strong>{whereDrawing.code}</strong> — {whereDrawing.title}{whereDrawing.revision ? ` (Rev ${whereDrawing.revision})` : ""}</>
            : "No drawing is linked to this room yet. A Supervisor or the Facility Administrator can set it in Facility set-up (areas)."}</p>
        </div>
        {whereDrawing && <a href={facilityDrawingSrc(whereDrawing.id)} target="_blank" rel="noopener" data-testid="where-open-drawing" className="min-h-11 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-black text-white hover:bg-sky-800">Open the drawing ↗</a>}
        <a href="#drawings-documents-heading" className="min-h-11 rounded-lg border-2 border-sky-600 bg-white px-4 py-2 text-sm font-bold text-sky-900">See the location star ↓</a>
      </section>

      <WorkOrderDecisionHeader
        reference={order.work_order_number}
        title={order.title}
        location={location}
        workType={order.categories?.name ?? operationalLabel(String(order.source))}
        department={order.departments?.name ?? null}
        model={decisionModel}
        incidentHref={relatedIncident ? `/incidents/${relatedIncident.id}` : null}
        nextAction={nextAction}
        nextActionHref={takeOverAllowed ? "#take-over-job" : needsTechnician ? "#primary-assignment" : undefined}
        assignLeadHref={canSetTechnician(identity.role, status) ? "#lead-technician" : needsTechnician ? "#primary-assignment" : null}
        assignCheckerHref={canSetSecondTechnician(identity.role, status) ? "#technician-2" : null}
        responsibility={{
          technician: resolvedAssignee,
          viewer: identity.displayName,
          viewerRole: operationalLabel(identity.role),
          viewerResponsible: isPreparer(context) || order.assigned_technician_id === identity.userId,
          draftToFinish: status === "draft" && isPreparer(context) && approvalReadiness?.ready === false,
          waitingFor: nextResponsibility && !nextResponsibility.viewerIsResponsible ? `${nextResponsibility.who} (${nextResponsibility.role}) to ${nextResponsibility.action}` : null,
          // F2-63 (owner, 7 Dec 2026): every Work Order names who does the next task, by name and role.
          nextBy: nextResponsibility && !nextResponsibility.viewerIsResponsible ? `Next: ${nextResponsibility.who} (${nextResponsibility.role}): ${nextResponsibility.action}.` : null,
          // Owner, 2 Dec 2026: who does and who checks the job, and who is on duty this shift.
          checker: secondTechnicianName,
          workSubmitted: ["completed", "reviewed", "closed"].includes(status),
          leadOnDuty: duty && order.assigned_technician_id ? duty.technicians.some((t) => t.id === order.assigned_technician_id) : null,
          leadShift,
          // Owner, 3 Dec 2026: "there is no info who is the supervisor who started this work order".
          status,
          raisedBy: order.pm_occurrence_id ? `Maintenance plan${order.source_reference ? ` ${order.source_reference}` : ""} (automatic)` : order.requested_by ? nameById.get(order.requested_by) ?? null : null,
          approvedBy: firstApproval ? `${firstApproval.actor ?? "—"}, ${formatDateTime(firstApproval.created_at)}` : null,
          completedBy: lastCompletion ? `${lastCompletion.actor ?? "—"}, ${formatDateTime(lastCompletion.created_at)}` : null,
          onDuty: duty ? { shift: duty.shift, technicians: duty.technicians.map((t) => t.name), supervisor: duty.supervisor?.name ?? null } : null,
        }}
      />

      {!workDone && <FixedBefore matches={learningMatches} />}

      {financeSummaryEl}

      {financeCoverageMissing && !order.in_house_work && ["completed", "reviewed"].includes(status) ? <p role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 p-4 text-sm font-semibold text-red-900">No Finance member at this facility. The contractor invoice and payment notices cannot reach anyone. Ask the Super-Administrator to add Finance staff under Administration → Facilities → Staff.</p> : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 id="workflow-timeline" className="mb-4 font-semibold">Workflow timeline</h2>
        {nextResponsibility && <div role="status" className={`mb-4 flex flex-wrap items-center gap-3 rounded-lg p-4 ${nextResponsibility.viewerIsResponsible ? "border-4 border-red-600 bg-red-50" : "border-2 border-amber-400 bg-amber-50"}`}>
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-black uppercase tracking-wide ${nextResponsibility.viewerIsResponsible ? "text-red-700" : "text-amber-800"}`}>{nextResponsibility.viewerIsResponsible ? "Next step — yours" : "Next step — waiting for"}</p>
            <p className="mt-1 font-bold text-slate-950">{nextResponsibility.viewerIsResponsible ? `You (${nextResponsibility.role}): ${nextResponsibility.action}.` : `${nextResponsibility.who} (${nextResponsibility.role}) to ${nextResponsibility.action}.`}</p>
          </div>
          {nextResponsibility.viewerIsResponsible
            ? <a href={nextResponsibility.href} className="min-h-11 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-black text-white">Go to {nextResponsibility.section} →</a>
            : <div className="max-w-xs text-sm text-amber-900">
                <p>Nothing for you to do on this step. When it is your turn, this box turns red with a link.</p>
                {/* Owner, 6 Dec 2026 (F2-47): the box still takes you to the next stage, even when it is someone else's turn. */}
                <a href={nextResponsibility.href} data-testid="timeline-show-next" className="mt-2 inline-flex min-h-11 items-center rounded-lg border-2 border-amber-500 bg-white px-3 font-bold text-amber-900">Show me this step ↓</a>
              </div>}
          {yourPart && <a href={yourPart.href} data-testid="timeline-your-part" className="basis-full flex min-h-11 items-center justify-between gap-3 rounded-lg border-2 border-blue-500 bg-white px-4 py-2 text-sm font-black text-blue-900 hover:bg-blue-50"><span>Your part: {yourPart.text}</span><span aria-hidden>Go ↓</span></a>}
          {checkerNotSignedIn && nextKey === "endorse-review" && <p role="alert" data-testid="timeline-checker-stuck" className="basis-full rounded-lg border-2 border-red-500 bg-red-50 p-3 text-sm font-semibold text-red-900">
            This job cannot move on yet: the named Checking Technician has not signed in to FMWorks. {canSetSecondTechnician(identity.role, status) ? <a href="#technician-2" className="underline">Change the Checking Technician here ↓</a> : `Ask ${duty?.supervisor?.name ? `the duty Supervisor, ${duty.supervisor.name},` : "a Supervisor"} to name another Checking Technician, or ask the named one to sign in.`}
          </p>}
        </div>}
        {/* Owner, 5 Dec 2026 (F2-33): a cancelled Work Order shows what actually happened: the steps done (and by whom),
            the cancellation (by whom, when, why), and the steps that were never reached, greyed out with no one named. */}
        {isCancelledJob && <p role="note" data-testid="timeline-cancelled-note" className="mb-4 rounded-lg border-2 border-red-300 bg-red-50 p-3 text-sm text-red-950"><span className="font-black">This Work Order was cancelled{cancelledAt ? ` on ${formatDateTime(cancelledAt)}` : ""}{cancelEntry?.actor ? ` by ${cancelEntry.actor}` : ""}.</span> The steps after the cancellation were never reached and nobody is responsible for them.</p>}
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {timelineView.map(({ step, index }) => {
            const passedOver = stepPassedOver(timeline, index, status);
            const coveredByReview = stepCoveredByReview(timeline, index, status);
            const notReached = isCancelledJob && !step.at && step.key !== "cancelled";
            const doneBy = step.at ? doneByFor(step.key) : null;
            const who = step.key === "cancelled" || passedOver || coveredByReview || notReached || doneBy ? null : pointToOutstanding(step.key, responsibilityFor(step.key as TimelineStepKey, responsibilityContext));
            const isNext = step.key === nextKey;
            if (step.key === "cancelled") return (
              <li key={step.key} data-testid="timeline-cancelled" className="rounded-lg border-2 border-red-600 bg-red-50 p-3 text-sm">
                <p className="font-semibold text-red-900">Cancelled</p>
                <p className="mt-1 text-xs text-red-800">{step.at ? formatDateTime(step.at) : "—"}</p>
                <p className="mt-1 text-xs text-slate-700"><span className="font-semibold">Cancelled by:</span> {cancelEntry?.actor ?? "not recorded"}</p>
                <p className="mt-1 text-xs text-slate-700"><span className="font-semibold">Reason:</span> {cancellationReason ?? "not recorded"}</p>
              </li>
            );
            return (
              <li key={step.key} className={`rounded-lg border p-3 text-sm ${step.at ? "border-emerald-200 bg-emerald-50" : notReached ? "border-dashed border-slate-300 bg-white text-slate-400" : isNext ? "border-2 border-red-600 bg-white" : "border-slate-200 bg-slate-50"}`}>
                {isNext && <p className="mb-1 inline-block rounded bg-red-600 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-white">Next</p>}
                <p className="font-semibold">{step.label}</p>
                {/* F2-76 (owner, 8 Dec 2026): an endorsement given before the after-the-fact quotation was submitted no longer counts. */}
                <p className={`mt-1 text-xs ${notReached ? "text-slate-400" : "text-slate-500"}`}>{step.at ? `Done · ${formatDateTime(step.at)}` : notReached ? "Not reached: the Work Order was cancelled" : passedOver ? "Not recorded (passed over before the approval; can no longer be added)" : coveredByReview ? "Approved at the review, after the Checking Technician endorses" : step.key === "endorse-review" && reviewEndorsementDue && endorsementStatus?.superseded ? "Endorsed earlier, but the quotation or final cost changed after that — endorse again" : "Pending"}</p>
                {doneBy && <p className="mt-1 text-xs text-slate-700"><span className="font-semibold">{doneBy.label}:</span> {doneBy.name}</p>}
                {who && who.role !== "System" && <p className="mt-1 text-xs text-slate-700"><span className="font-semibold">{who.role}:</span> {who.who}</p>}
                {isNext && who?.viewerIsResponsible && <a href={who.href} className="mt-2 inline-block text-xs font-bold text-red-700 underline">Do this now →</a>}
              </li>
            );
          })}
        </ol>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 p-3"><dt className="font-semibold">Work duration (actual start → end, entered by the Technician)</dt><dd className="mt-1 text-slate-700">{formatDuration(actualTimes.started, actualTimes.ended) ?? (isCancelledJob ? "None: cancelled before the work was recorded" : ["reviewed", "closed"].includes(status) ? "Not recorded" : "Not yet entered")}</dd></div>
          <div className="rounded-lg border border-slate-200 p-3"><dt className="font-semibold">Labour hours recorded</dt><dd className="mt-1 text-slate-700">{order.actual_labour_hours === null || order.actual_labour_hours === undefined ? (isCancelledJob ? "None: cancelled before any labour was recorded" : "Not yet recorded") : `${order.actual_labour_hours} h`}</dd></div>
          <div className="rounded-lg border border-slate-200 p-3"><dt className="font-semibold">{isCancelledJob ? "Overall (created → cancelled)" : "Overall (created → closed)"}</dt><dd className="mt-1 text-slate-700" data-testid="timeline-overall">{isCancelledJob ? `Cancelled ${formatDuration(order.created_at, cancelledAt) ?? ""} after it was created` : formatDuration(order.created_at, order.closed_at) ?? "Open"}</dd></div>
        </dl>
      </section>

      {/* Owner, 6 Dec 2026 (F2-56): who is on the job (Lead, Who does the work, Checking Technician, Copied parties,
          take-over) sits right under the timeline, so the Supervisor or Approver finds it at once. */}
      <div id="people-on-this-job" className="scroll-mt-24 space-y-8">
      {canSetTechnician(identity.role, status) && (
        <section id="lead-technician" className="scroll-mt-24 rounded-xl border border-violet-200 bg-violet-50 p-5">
          <h2 className="font-semibold text-violet-950">Lead Technician (does and records the work)</h2>
          <p className="mb-4 mt-1 text-sm text-violet-800">Required before submission. The Technician witnesses the contractor&apos;s work, uploads evidence and submits the work for review.</p>
          <TechnicianPicker workOrderId={id} technicians={facilityTechnicians} currentId={order.assigned_technician_id} notReady={notReadyTechnicians} currentName={resolvedAssignee} excludeIds={[secondTechnicianId]} recommendedIds={(duty?.technicians ?? []).map((t) => t.id)} reference={order.work_order_number} title={order.title} />
        </section>
      )}
      {(canSetSecondTechnician(identity.role, status) || secondTechnicianId) && (
        <section id="technician-2" className={`scroll-mt-24 rounded-xl p-5 ${checkerNotSignedIn && canSetSecondTechnician(identity.role, status) ? "border-4 border-red-600 bg-red-50" : !secondTechnicianId && canSetSecondTechnician(identity.role, status) ? "border-2 border-amber-500 bg-amber-50" : "border border-violet-200 bg-violet-50"}`}>
          <h2 className="font-semibold text-violet-950">Checking Technician (independent checker)</h2>
          <p className="mt-1 text-sm text-violet-800">
            {secondTechnicianId
              ? <>Named: <strong>{secondTechnicianName}</strong>. They work with Lead Technician{responsibilityContext.technician1Name ? ` (${responsibilityContext.technician1Name})` : ""}, are copied on this Work Order, and are the only Technician who can check and endorse it.</>
              : <>Not named yet. Name another Technician of this facility now, so they know in advance to work with Lead Technician and are told when the endorsement is due. Until one is named, any other Technician of the facility may endorse.</>}
          </p>
          {canSetSecondTechnician(identity.role, status) && <div className="mt-4"><TechnicianPicker which="second" workOrderId={id} technicians={facilityTechnicians} currentId={secondTechnicianId} notReady={notReadyTechnicians} currentName={secondTechnicianName} excludeIds={[order.assigned_technician_id, (order as { requested_by?: string | null }).requested_by]} /></div>}
        </section>
      )}
      <CopiedParties workOrderId={id} people={people} selected={copiedIds} canEdit={copiedEditable} groups={copyGroups}
        automatic={Object.fromEntries([order.assigned_technician_id ? [order.assigned_technician_id, "Lead Technician"] : null, secondTechnicianId ? [secondTechnicianId, "Checking Technician"] : null].filter((x): x is [string, string] => Boolean(x)))} />

      {["approved", "assigned", "in_progress", "completed"].includes(status) && (order.assigned_technician_id === identity.userId || isNamedT2) && (
        <p data-testid="checking-technician-note" className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-950">
          {order.assigned_technician_id === identity.userId
            ? secondTechnicianName
              ? <>Your Checking Technician on this job: <strong>{secondTechnicianName}</strong>. Work with him; he checks and endorses the work.</>
              : <>No Checking Technician is named on this job yet. The Facility Manager, a Supervisor or the Approver names one.</>
            : <>You are the Checking Technician on this job. Lead Technician: <strong>{order.assigned_to ?? "not assigned"}</strong>. Work with him; you check and endorse the work.</>}
        </p>
      )}
      {takeOverAllowed && holder && (
        <TakeOverJob workOrderId={id} holderName={holder.display_name ?? "someone"} holderRole={holder.role === "technician" ? `Technician, ${leadShift ?? "not on duty now"}; ${status === "in_progress" ? "the work has started" : "the job has not started"}` : roleLabel(holder.role)} notTechnician={holder.role !== "technician"}  draft={status === "draft"} started={status === "in_progress"} />
      )}
      {heldByManager && !takeOverAllowed && identity.role !== "technician" && (
        <p data-testid="held-by-manager" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          This job is held by <strong>{holder?.display_name ?? "someone"}</strong> ({roleLabel(holder?.role ?? "")}), not by a Technician.
          Any Technician of this facility can open it and press <strong>Take over this job</strong> to do the work{assignmentAllowed ? ", or assign a Technician below" : ""}.
        </p>
      )}
      {assignmentAllowed && (
        <section id="primary-assignment" className="scroll-mt-24 rounded-xl border border-violet-200 bg-violet-50 p-5">
          <h2 className="font-semibold text-violet-950">Who does the work</h2>
          <p className="mb-4 mt-1 text-sm text-violet-800">The Technician on duty now is recommended; you may choose another Technician of this facility, a contractor or a team. The assigned Technician is told (notice and email) to carry out the Work Order. A new assignment replaces the previous one.</p>
          {assigneeLoadFailed
            ? <LoadFailure message="Assignable personnel could not be loaded. Assignment is temporarily unavailable." />
            : <WorkOrderAssignment workOrderId={id} technicians={facilityTechnicians.length ? facilityTechnicians : technicians} vendors={vendors} teams={teams} recommendedIds={(duty?.technicians ?? []).map((t) => t.id)} currentTechnicianId={order.assigned_technician_id} reference={order.work_order_number} title={order.title}
                // Owner, 4 Dec 2026: name the Lead and the Checking Technician, and each recommended Technician's partner.
                current={{ lead: order.assigned_technician_id ? resolvedAssignee : null, leadNote: order.assigned_technician_id ? (leadOnDutyNow ? "on duty now" : leadShift) : null,
                  checker: secondTechnicianName, contractor: !order.assigned_technician_id && (order.assigned_vendor_id || order.assigned_team_id) ? resolvedAssignee : null }}
                partnerOf={Object.fromEntries((duty?.technicians ?? []).flatMap((t) => { const other = (duty?.technicians ?? []).find((x) => x.id !== t.id); return other ? [[t.id, other.name]] : []; }))} />}
        </section>
      )}
      </div>

      {/* M38: planned maintenance and the Daily round are measured against their due date, not a reaction SLA. */}
      {!order.pm_occurrence_id && !order.daily_round_date && <SlaCountdown clock={slaClock} status={status} finishedAt={(order as { completed_at?: string | null }).completed_at ?? null} />}

      {upcomingCheck && <div role="note" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
        <span className="block font-black">{isNamedT2 ? `You are Checking Technician (independent checker) — work with Lead Technician${responsibilityContext.technician1Name ? ` (${responsibilityContext.technician1Name})` : ""}` : "You may be the independent checker for this Work Order"}</span>
        <span className="mt-1 block text-sm">No action yet. Your endorsement will be needed after the assigned Technician submits Physical Completion; a flashing banner will then appear here, and the endorsement panel at the end of the page will turn red with your checklist.</span>
      </div>}

      {endorsementRequired && canEndorse && <a href="#technician-endorsement" className="block rounded-xl border-4 border-red-600 bg-amber-100 p-4 text-amber-950 shadow-sm motion-safe:animate-pulse">
        {/* F2-76 (owner, 8 Dec 2026): Farid must be told his earlier endorsement did not stick, not left to assume it was accepted. */}
        <span className="block text-lg font-black">{reviewEndorsementDue && latestEndorsement.review ? "Your earlier endorsement no longer counts — endorse again" : "You are the independent checker for this Work Order"}</span>
        <span className="mt-1 block text-sm">{reviewEndorsementDue && latestEndorsement.review
          ? `You endorsed on ${formatDateTime(latestEndorsement.review)}, but the quotation or final cost changed after that, so your endorsement was not accepted for the current figures and the Approver cannot use it. Check the changes, then press Endorse as authentic again.`
          : <>Your endorsement is needed. Go to your checklist: {status === "draft" ? "site evidence and quotations" : "verify on site the work done and the materials installed against the contractor's final quotation, and the site evidence"}{checkerQuotations.length > 1 ? ", and the basis of the award against the competing quotations" : ""}.</>}</span>
      </a>}

      {status === "draft" && isPreparer(context) && approvalReadiness && (
        <DraftNextSteps steps={draftNextSteps(approvalReadiness.missing_requirements, id)} justCreated={justCreated} />
      )}

      {workStage ? <>
        <WorkCompletionSteps steps={completionSteps} />
        {evidenceEl}
        {showActualTimes && <ActualWorkTimes workOrderId={id} startedAt={actualTimes.started} endedAt={actualTimes.ended} canEdit={actualTimesEditable} />}
        {workspaceEl}
        {actionsEl}
      </> : workspaceEl}

      {!workStage && showActualTimes && <ActualWorkTimes workOrderId={id} startedAt={actualTimes.started} endedAt={actualTimes.ended} canEdit={actualTimesEditable} />}

      <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-widest text-emerald-800">Physical Asset</p>{assetLabel ? order.asset ? <Link href={`/assets/${order.asset_id}`} className="mt-1 inline-block text-lg font-black text-emerald-950 hover:underline">{assetLabel}</Link> : <p className="mt-1 text-lg font-black text-amber-900">Asset unavailable</p> : <p className="mt-1 text-lg font-black text-slate-700">No Asset linked</p>}<p className="mt-1 text-sm text-emerald-800">The Work Order location remains its historical operational snapshot.</p>
          {/* Owner, 5 Dec 2026: "how to open it to see its history and the O&M manual" — a clear button, not just the name. */}
          {order.asset && <Link href={`/assets/${order.asset_id}`} target="_blank" rel="noopener" data-testid="open-equipment" className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-emerald-700 bg-white px-4 text-sm font-bold text-emerald-900 hover:bg-emerald-100">Open the equipment record: past Work Orders and history (new tab) ↗</Link>}</div>{order.asset && <div className="text-right text-sm"><p className="font-bold">{order.asset.system?.name ?? "Engineering System: Not configured"}</p><p>{order.asset.location}</p><p>{operationalLabel(order.asset.lifecycle_status)} · {operationalLabel(order.asset.criticality)}</p></div>}</div>
        {order.asset && (assetDocuments ?? []).length === 0 && <p className="mt-4 border-t border-emerald-200 pt-4 text-sm text-emerald-900" data-testid="no-om-manual">No O&amp;M manual is filed for this equipment yet. A Supervisor or the Facility Manager uploads it: Maintenance plan › the task › Upload O&amp;M manual (PDF).</p>}
        {(assetDocuments ?? []).length > 0 && <div className="mt-4 border-t border-emerald-200 pt-4"><p className="text-xs font-black uppercase tracking-widest text-emerald-800">O&amp;M manual and documents</p><ul className="mt-1 space-y-1">{(assetDocuments ?? []).map(d => <li key={d.id}><a href={`/api/asset-documents/${d.id}/file`} target="_blank" rel="noopener" className="text-sm font-bold text-emerald-950 underline">{d.title}</a></li>)}</ul></div>}
        {assetLinkAllowed && <div className="mt-4 border-t border-emerald-200 pt-4"><AssetLinkControl parent="work-orders" parentId={id} assets={assetOptions} currentAssetId={order.asset_id} unavailable={Boolean(order.asset_id && !order.asset)} /></div>}
      </section>

      {overviewFields.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Work details</h2>
          {overviewFields.length > 0 && (
            <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {overviewFields.map(([label, value]) => <div key={String(label)}><dt className="text-slate-400">{label}</dt><dd className="mt-1 font-medium text-slate-800">{display(value)}</dd></div>)}
            </dl>
          )}
        </section>
      )}

      {assignmentFields.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Assignment details</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {assignmentFields.map(([label, value]) => <div key={String(label)}><dt className="text-slate-400">{label}</dt><dd className="mt-1 font-medium text-slate-800">{display(value)}</dd></div>)}
          </dl>
        </section>
      )}

      {(order.description || jobInstructionFields.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Original Work Order / Job Instructions</h2>
          {order.description && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800">{order.description}</p>}
          <dl className="mt-4 space-y-4">
            {jobInstructionFields.map(([label, value]) => <div key={String(label)}><dt className="text-sm font-medium text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{display(value)}</dd></div>)}
          </dl>
        </section>
      )}

      {fieldWorkFields.length > 0 && (
        <section className="rounded-xl border border-blue-200 bg-blue-50 p-5">
          <h2 className="font-semibold text-blue-950">Field Work Record</h2>
          <dl className="mt-4 space-y-4">
            {fieldWorkFields.map(([label, value]) => <div key={String(label)}><dt className="text-sm font-medium text-blue-700">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-blue-950">{display(value)}</dd></div>)}
          </dl>
        </section>
      )}

      {predictive && predictiveFields.length > 0 && (
        <section className="rounded-xl border border-purple-200 bg-purple-50 p-5">
          <h2 className="font-semibold text-purple-950">Condition and predictive source context</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {predictiveFields.map(([label, value]) => <div key={String(label)}><dt className="text-purple-600">{label}</dt><dd className="mt-1 text-purple-950">{display(value)}</dd></div>)}
          </dl>
        </section>
      )}

      <DocumentCorrectionControl workOrderId={id} role={identity.role} status={status} openReason={openDocumentCorrection?.reason ?? null} />

      {!workStage && evidenceEl}


      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <details>
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Audit history</h2>
            <span className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-blue-700">Show audit history{activity?.length ? ` (${activity.length} entries)` : ""}</span>
          </summary>
          {activityError
            ? <LoadFailure message="Audit history could not be loaded. Please try again." />
            : !activity?.length
              ? <p className="mt-3 text-sm text-slate-500">No audit activity.</p>
              : <>
                <p className="mb-3 mt-3 text-xs text-slate-500">Newest first. Scroll inside the box to see older entries; open “Details” for the full record of an entry.</p>
                <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100 px-3" tabIndex={0} aria-label="Audit history entries">{activity.map((entry) => <li key={entry.id} className="py-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2"><strong>{entry.actor || "System"} · {operationalLabel(entry.action)}</strong><time className="text-slate-400">{formatDateTime(entry.created_at)}</time></div>
                  {(entry.from_status || entry.to_status) && entry.from_status !== entry.to_status && <p className="mt-1 text-slate-500">{entry.from_status ? workOrderStatusLabel(entry.from_status) : "Not recorded"} → {entry.to_status ? workOrderStatusLabel(entry.to_status) : "Not recorded"}</p>}
                  {entry.note && <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-blue-700">Details</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs text-slate-600">{auditNote(entry.note)}</pre></details>}
                </li>)}</ul>
              </>}
        </details>
      </section>

      {checklist.items.length > 0 && <JobChecklist workOrderId={id} items={checklist.items} results={checklist.results} canRecord={canRecordChecklist} names={Object.fromEntries(nameById)} />}
      <HandoverPanel workOrderId={id} canHandOver={canHandOver} offered={offeredHandover ? { id: offeredHandover.id, from: offeredHandover.from, note: offeredHandover.note } : null}
        technicians={handoverTechnicians} history={handovers} />
      {raisedFrom && <section className="rounded-xl border-2 border-amber-300 bg-amber-50 p-5 shadow-sm" data-testid="raised-from-round">
        <h2 className="text-lg font-black text-amber-950">Raised from {raisedFrom.kind === "weekly" ? "the weekly checks" : "the Daily round"}</h2>
        <p className="mt-1 text-sm text-amber-900">This fault was found on {raisedFrom.number}. The checklist is kept separately as its own record.</p>
        <Link href={`/daily-round?facility=${order.facility_id}&date=${raisedFrom.period_start}`} className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-amber-700 px-4 text-sm font-black text-white">Open {raisedFrom.number}</Link>
      </section>}
      {order.daily_round_date && <section className="rounded-xl border-2 border-blue-300 bg-blue-50 p-5 shadow-sm">
        {/* Until 1 Dec 2026 the Daily round was a Work Order; it is now its own checklist record (M42). */}
        <h2 className="text-lg font-black text-blue-950">Daily round</h2>
        <p className="mt-1 text-sm text-blue-900">Routine daily checks: no permit, method statement, risk assessment or quotation. Record each item on the Daily round page; the round closes when every item is recorded.</p>
        <Link href={`/daily-round?facility=${order.facility_id}&date=${order.daily_round_date}`} className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 text-sm font-black text-white">Open the checklist</Link>
      </section>}
      {facilityDrawings.length > 0 && <section aria-labelledby="facility-drawing-files-heading" className="rounded-xl border bg-white p-5 shadow-sm">
        <h2 id="facility-drawing-files-heading" className="text-lg font-bold">Facility drawings</h2>
        <p className="mt-1 text-sm text-slate-600">Layout drawings uploaded by the Administrator for this facility.</p>
        <ul className="mt-3 divide-y rounded-lg border">{facilityDrawings.map((drawing) => <li key={drawing.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
          <span className="min-w-0 flex-1"><strong>{drawing.code}</strong> — {drawing.title} <span className="text-slate-500">· {drawing.revision ?? "No revision"} · {drawing.content_type === "application/pdf" ? "PDF" : "Image"}</span></span>
          <a href={facilityDrawingSrc(drawing.id)} target="_blank" rel="noopener" className="min-h-11 rounded border px-3 py-2 font-semibold text-blue-700">View</a>
          <a href={facilityDrawingSrc(drawing.id, true)} className="min-h-11 rounded border px-3 py-2 font-semibold text-blue-700">Download</a>
        </li>)}</ul>
      </section>}

      <div className={needsLocation ? "rounded-xl border-4 border-red-600 p-3" : undefined}>{needsLocation && <p className="mb-2 inline-block rounded bg-red-600 px-3 py-1 text-sm font-black uppercase tracking-wide text-white">Action needed — mark the location on the layout plan</p>}
      <WorkOrderDrawings drawings={markupDrawings} canMutateMarkup={canMutateWorkOrderEvidence({ role: identity.role, userId: identity.userId, assignedTechnicianId: order.assigned_technician_id, status, hasActiveFacilityMembership: fieldFacilityPermission.data === true, creatorId: order.user_id, requesterId: order.requested_by }) || (status === "completed" && order.assigned_technician_id === identity.userId)} />
      </div>

      {/* The reviewer's decision comes last, after the costs, evidence and records above. */}
      {(endorsementRequired || endorsements.length > 0 || (Boolean(secondTechnicianId) && ["assigned", "in_progress", "completed"].includes(status))) && <TechnicianEndorsement workOrderId={id} required={endorsementRequired} canEndorse={canEndorse} endorsements={endorsements} stageSetting={endorsementStage} blocked={status === "completed" ? endorsementStatus?.blocked ?? null : null} superseded={Boolean(endorsementStatus?.superseded)} finalCost={status === "completed" ? endorsementStatus?.final_cost ?? null : null} stage={status === "draft" ? "submission" : "review"} inHouse={Boolean(order.in_house_work)} quotations={checkerQuotations} checker={secondTechnicianName} />}
      <ShareLearning workOrderId={id} canShare={canShareLearning} canHide={canHideLearning} userId={identity.userId} learnings={sharedLearnings} assistantName={assistantSettings.name} />
      {!workStage && actionsEl}
    </main>
  );
}
