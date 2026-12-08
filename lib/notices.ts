/**
 * D-38 (7 Nov 2026): what each notice means in plain words, where it leads on the Work Order, and whether it is
 * still waiting for the person reading it.
 */
export type NoticeEvent =
  | "work_order_submitted_for_approval" | "work_order_approved" | "work_order_technician_assigned" | "work_order_emergency_started"
  | "work_order_returned_to_draft" | "work_order_completed" | "work_order_endorsed" | "work_order_invoice_uploaded" | "work_order_closed"
  | "work_order_second_technician_named" | "work_order_endorsement_due" | "work_order_nudge";

const TEXT: Record<string, { text: string; href: string }> = {
  work_order_submitted_for_approval: { text: "submitted for approval", href: "#execution-title" },
  work_order_approved: { text: "approved — the work can start", href: "#execution-title" },
  work_order_technician_assigned: { text: "assigned — the Lead Technician does the work, the Checking Technician checks and endorses it", href: "#execution-title" },
  work_order_emergency_started: { text: "emergency work started without prior approval — to be reviewed afterwards", href: "#execution-title" },
  work_order_returned_to_draft: { text: "returned to Draft for changes", href: "#next-steps" },
  work_order_completed: { text: "approved as Completed", href: "#payment-heading" },
  work_order_endorsed: { text: "endorsed by the second Technician", href: "#technician-endorsement" },
  work_order_invoice_uploaded: { text: "contractor invoice uploaded — confirm receipt and record the payment", href: "#payment-heading" },
  work_order_closed: { text: "closed", href: "#execution-title" },
  // D-49 (10 Nov 2026): Checking Technician is named on the Work Order and told when the endorsement is due.
  work_order_second_technician_named: { text: "you are Checking Technician (independent checker) — work with Lead Technician; you will check and endorse the work", href: "#technician-endorsement" },
  work_order_endorsement_due: { text: "your endorsement as Checking Technician is due — check the work and endorse it", href: "#technician-endorsement" },
  // F2-77 (owner, 8 Dec 2026): an Approver or Supervisor pressed "Tell him to do his part now".
  work_order_nudge: { text: "a Supervisor or Approver is waiting for your part on this Work Order — open it and do what it asks now", href: "" },
  // M43 (owner, 30 Nov 2026): shift handover.
  work_order_handover_offered: { text: "handed over to you at the end of a shift — open it, read the note and press Accept the job", href: "" },
  work_order_handed_over: { text: "handed over to the incoming duty Technician at the shift change (the job had not started)", href: "" },
  // M49 (owner, 2 Dec 2026): the Lead Technician is told who checks his work.
  work_order_checking_technician_for_you: { text: "your Checking Technician for this job has been named (your partner on the Duty roster) — see the Checking Technician box", href: "#technician-endorsement" },
  // M48 (owner, 1 Dec 2026): the right Technician can always do the work.
  work_order_taken_over: { text: "taken over by a Technician of the facility, who now does the work as Lead Technician", href: "#primary-assignment" },
  // F2-68 (owner, 8 Dec 2026): a Finance notice was not thrown away — the Super-Administrator is told and asked to act.
  finance_notice_undeliverable: { text: "a Finance notice could not be delivered because this facility has no Finance member — add Finance staff", href: "" },
};

/** Owner, 4 Dec 2026: "specifically inform who is the Lead Technician and who is the Checking Technician". */
export const PEOPLE_EVENTS = ["work_order_technician_assigned", "work_order_second_technician_named", "work_order_checking_technician_for_you",
  "work_order_taken_over", "work_order_handed_over", "work_order_handover_offered", "work_order_approved"];

export function whoLine(people: { leadId: string | null; lead: string | null; checkerId: string | null; checker: string | null }, readerId: string): string | null {
  if (!people.leadId && !people.checkerId) return null;
  const lead = people.leadId === readerId ? "You are the Lead Technician (you do the work)" : `Lead Technician (does the work): ${people.lead ?? "not assigned yet"}`;
  const checker = people.checkerId === readerId ? "you are the Checking Technician (you check and endorse it)" : `Checking Technician (checks and endorses): ${people.checker ?? "not named yet"}`;
  return `${lead}. ${checker.charAt(0).toUpperCase()}${checker.slice(1)}.`;
}

/**
 * Owner, 6 Dec 2026 (F2-52): Eric Wong's notice still said "you are Checking Technician" after Gary Ng was named in his
 * place. A notice that named the reader Lead or Checking Technician says so when that is no longer true.
 */
export function supersededPart(event: string, people: { leadId: string | null; lead: string | null; checkerId: string | null; checker: string | null }, readerId: string): string | null {
  if (["work_order_second_technician_named", "work_order_checking_technician_for_you"].includes(event) && people.checkerId !== readerId) {
    return `Changed since: you are no longer the Checking Technician on this job; it is now ${people.checker ?? "someone else"}. Nothing for you to do.`;
  }
  if (event === "work_order_technician_assigned" && people.leadId !== readerId && people.checkerId !== readerId) {
    return `Changed since: you are no longer the Lead Technician on this job; it is now ${people.lead ?? "someone else"}. Nothing for you to do.`;
  }
  return null;
}

export function noticeText(event: string): { text: string; href: string } {
  return TEXT[event] ?? { text: event.replace(/^work_order_/, "").replaceAll("_", " "), href: "" };
}

const APPROVERS = ["approver", "supervisor", "facility_manager", "administrator"];

/** Is the Work Order this notice is about still waiting for the reader? Based on its current state, not the notice. */
export function waitingForReader(order: { status: string; assigned_technician_id: string | null; in_house_work: boolean | null; second_technician_id?: string | null } | undefined,
  reader: { id: string; role: string }, endorsedByReader = false): boolean {
  if (!order) return false;
  // D-49: the named Checking Technician is waited for while the work is Submitted for Review and not yet endorsed by them.
  if (reader.role === "technician" && order.second_technician_id === reader.id) return order.status === "completed" && !endorsedByReader;
  if (reader.role === "finance") return order.status === "reviewed" && !order.in_house_work;
  if (APPROVERS.includes(reader.role)) return ["submitted", "completed"].includes(order.status) && order.assigned_technician_id !== reader.id;
  if (reader.role === "technician") return order.assigned_technician_id === reader.id && ["draft", "approved", "assigned", "in_progress"].includes(order.status);
  return false;
}

/**
 * D-43 (9 Nov 2026): only the most current notices are shown first; older ones wait in "Earlier notices".
 * Current = the newest notice of each Work Order, while that Work Order is still open or the notice is under
 * two days old; and today's daily payment reminder. Everything else is earlier, read or not.
 */
export const CURRENT_WINDOW_HOURS = 48;
const FINISHED = ["closed", "cancelled"];

export function currentNoticeIds(
  rows: Array<{ id: string; work_order_id: string | null; event_type: string; created_at: string }>,
  statusOf: (workOrderId: string) => string | undefined,
  now = Date.now(),
): Set<string> {
  const current = new Set<string>();
  const seen = new Set<string>();
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(new Date(now));
  for (const row of sorted) {
    if (row.event_type === "finance_daily_reminder") {
      if (new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(new Date(row.created_at)) === today) current.add(row.id);
      continue;
    }
    if (row.event_type === "pm_mode_changed" || row.event_type.startsWith("roster_change_")) {
      if (now - new Date(row.created_at).getTime() < CURRENT_WINDOW_HOURS * 3_600_000) current.add(row.id);
      continue;
    }
    if (!row.work_order_id || seen.has(row.work_order_id)) continue;
    seen.add(row.work_order_id);
    const status = statusOf(row.work_order_id);
    const recent = now - new Date(row.created_at).getTime() < CURRENT_WINDOW_HOURS * 3_600_000;
    if (recent || (status !== undefined && !FINISHED.includes(status))) current.add(row.id);
  }
  return current;
}

/** M41 (owner, 30 Nov 2026): the copy sent when a facility's planned maintenance setting changes. */
export function pmModeNoticeText(payload: Record<string, unknown> | null): string {
  const label = (id: unknown) => ({ off: "Off", plan_only: "Plan only", full_critical: "Full for critical equipment only", full: "Full" } as Record<string, string>)[String(id)] ?? String(id ?? "");
  const p = payload ?? {};
  return `changed from ${label(p.previous)} to ${label(p.next)} by ${String(p.changed_by ?? "someone")}${p.reason ? ` — reason: ${String(p.reason)}` : ""}`;
}
