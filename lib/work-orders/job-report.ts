import type { ChecklistItem, ChecklistResult } from "@/lib/job-checklist";
import { outOfRange } from "@/lib/job-checklist";

/**
 * Owner, 3 Dec 2026 ("Go ahead to make a good report for management viewing"): the Job Completion Report puts on one page
 * who did the job and when, what was found, the evidence, the sign-offs, the cost and the follow-up.
 */

export type ReportEvent = { action: string; from_status: string | null; to_status: string | null; actor: string | null; user_id: string | null; note: string | null; created_at: string };

const EVENT_LABELS: Record<string, string> = {
  work_order_created: "Work Order raised",
  work_order_duplicated: "Raised as a copy of an earlier Work Order",
  work_order_submitted_for_approval: "Submitted for approval",
  work_order_approved: "Approved to proceed",
  work_order_returned_to_draft: "Returned to Draft",
  work_order_in_house_declared: "In-house staff chosen (no pricing)",
  work_order_technician_assigned: "Lead Technician assigned",
  work_order_assigned: "Assigned",
  work_order_reassigned: "Reassigned",
  work_order_responsibility_accepted: "Lead Technician accepted the job",
  work_order_taken_over: "Taken over by the duty Technician",
  work_order_handed_over: "Handed over at the shift change",
  work_order_second_technician_set: "Checking Technician named (Duty roster partner)",
  work_order_second_technician_named: "Checking Technician named",
  work_order_start: "Work started",
  work_order_actual_times_recorded: "Actual start and end times recorded",
  work_order_execution_recorded: "Work record saved",
  work_order_actual_costing_confirmed: "Actual costing confirmed",
  work_order_completion_submitted: "Physical Completion submitted",
  work_order_completion_resubmitted: "Physical Completion resubmitted",
  work_order_completion_returned_for_rework: "Returned for rework",
  work_order_returned_for_rework: "Returned for rework",
  work_order_endorsed: "Endorsed by the Checking Technician",
  work_order_completed: "Approved as Completed",
  work_order_review: "Approved as Completed",
  work_order_no_payment_independently_approved: "No payment required (approved)",
  work_order_invoice_uploaded: "Contractor invoice uploaded",
  work_order_closed: "Closed",
  work_order_closed_settled: "Closed (settled)",
  work_order_title_clarified: "Title clarified (planned maintenance)",
  work_order_lead_name_corrected: "Lead Technician name corrected",
};

const STATUS_WORDS: Record<string, string> = {
  draft: "Draft", submitted: "Awaiting approval", approved: "Approved", assigned: "Assigned", in_progress: "In progress",
  completed: "Submitted for review", reviewed: "Completed", closed: "Closed", cancelled: "Cancelled",
};

export function statusWord(status: string | null | undefined): string {
  return status ? STATUS_WORDS[status] ?? status.replaceAll("_", " ") : "—";
}

/** A plain-English line for a timeline event; null for system noise that management need not see. */
export function eventLabel(event: Pick<ReportEvent, "action" | "from_status" | "to_status">): string | null {
  if (EVENT_LABELS[event.action]) return EVENT_LABELS[event.action];
  if (/(_read|_viewed|_opened|notification|sla_clock|markup_|copied_parties)/.test(event.action)) return null;
  if (event.to_status && event.to_status !== event.from_status) return `Status: ${statusWord(event.from_status)} → ${statusWord(event.to_status)}`;
  const words = event.action.replace(/^work_order_/, "").replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The first event that moved the job into a status (or had the given action). */
export function firstEvent(events: ReportEvent[], match: { to?: string; action?: string }): ReportEvent | null {
  const sorted = [...events].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return sorted.find((e) => (match.to ? e.to_status === match.to && e.from_status !== match.to : true) && (match.action ? e.action === match.action : true)) ?? null;
}
/** The last such event (e.g. the final approval after a rework). */
export function lastEvent(events: ReportEvent[], match: { to?: string; action?: string }): ReportEvent | null {
  const sorted = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return sorted.find((e) => (match.to ? e.to_status === match.to && e.from_status !== match.to : true) && (match.action ? e.action === match.action : true)) ?? null;
}

/** A free-text note (not a JSON audit record), for showing the approver's comment. */
export function plainNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const text = note.trim();
  if (!text) return null;
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      for (const key of ["note", "comment", "comments", "review_note", "reason", "statement"]) {
        const value = parsed?.[key];
        if (typeof value === "string" && value.trim()) return value.trim();
      }
      return null;
    } catch { return text; }
  }
  return text;
}

export function durationText(start: string | null | undefined, end: string | null | undefined): string | null {
  if (!start || !end) return null;
  const minutes = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
  return [d ? `${d} d` : "", h ? `${h} h` : "", `${m} min`].filter(Boolean).join(" ");
}

export type ChecklistSummary = { total: number; recorded: number; ok: number; notOk: number; outOfRange: number; readings: number };
export function checklistSummary(items: ChecklistItem[], results: ChecklistResult[]): ChecklistSummary {
  const byItem = new Map(results.map((r) => [r.item_id, r]));
  let recorded = 0, ok = 0, notOk = 0, out = 0, readings = 0;
  for (const item of items) {
    const r = byItem.get(item.id);
    if (!r) continue;
    recorded++;
    if (r.ok) ok++; else notOk++;
    if (r.reading != null) { readings++; if (outOfRange(item, r.reading)) out++; }
  }
  return { total: items.length, recorded, ok, notOk, outOfRange: out, readings };
}

/** The overall finding in one line for management. */
export function outcomeLine(status: string, summary: ChecklistSummary): { tone: "good" | "attention" | "open"; text: string } {
  const done = ["reviewed", "closed"].includes(status);
  if (summary.notOk > 0 || summary.outOfRange > 0) {
    return { tone: "attention", text: `${done ? "Completed" : statusWord(status)} with findings: ${summary.notOk} item${summary.notOk === 1 ? "" : "s"} Not OK${summary.outOfRange ? `, ${summary.outOfRange} reading${summary.outOfRange === 1 ? "" : "s"} outside the Normal range` : ""}.` };
  }
  if (!done) return { tone: "open", text: `Not finished yet: ${statusWord(status)}.` };
  return { tone: "good", text: summary.total ? `Completed. All ${summary.recorded} checklist items OK${summary.readings ? `, every reading within its Normal range` : ""}.` : "Completed and approved." };
}

/** Short labels for the Checking Technician's confirmed checks (D-25 keys). */
export const CHECK_SHORT: Record<string, string> = {
  supervised_work: "Work done on site matches the record",
  final_quotation: "Final quotation justifies the work and materials",
  field_evidence: "After photos and records reviewed",
  site_evidence: "Before photos and reported condition reviewed",
  quotation_scope: "Quotation covers the work needed",
  award_basis: "Award against competing quotations justified",
};

/** F2-87 (owner, 13 Dec 2026): the report says whether Finance was told that the job was approved as Completed (D-83). */
export type FinanceNotice = { name: string | null; email: string | null; delivery_status: string; result_code: string | null; sent_at: string | null; created_at: string };
export function financeNoticeLines(rows: FinanceNotice[], when: (at: string | null) => string): string[] {
  const latest = new Map<string, FinanceNotice>();
  for (const row of [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const key = row.email ?? row.name ?? "";
    if (!latest.has(key)) latest.set(key, row);
  }
  return [...latest.values()].map((row) => {
    const who = `${row.name ?? "Finance"}${row.email ? ` (${row.email})` : ""}`;
    if (row.delivery_status === "sent" || row.delivery_status === "delivered") return `${who} — emailed ${when(row.sent_at ?? row.created_at)}`;
    if (row.delivery_status === "failed") return `${who} — the email failed; see Administration › Notices`;
    if (row.result_code === "IN_APP_ONLY" || row.delivery_status === "suppressed") return `${who} — told in the app only, no email (${when(row.created_at)})`;
    return `${who} — told in the app ${when(row.created_at)}; email not yet sent`;
  });
}
