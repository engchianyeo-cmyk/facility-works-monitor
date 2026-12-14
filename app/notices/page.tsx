import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { currentNoticeIds, noticeText, pmModeNoticeText, supersededPart, waitingForReader, PEOPLE_EVENTS, whoLine } from "@/lib/notices";
import { workOrderStatusLabel } from "@/lib/product-terminology";
import NoticesList, { type NoticeItem } from "@/components/notices/notices-list";
import { emailStatusLabel } from "@/lib/notifications/email-rules";
import { scheduleEmailDispatch } from "@/lib/notifications/schedule-email";
import FacilityButtons from "@/components/facility-buttons";
import { facilityScope } from "@/lib/facility-scope-server";

export const revalidate = 0;

const NOTICES_FOR_ROLE: Record<string, string> = {
  facility_manager: "As Facility Manager you are notified when a Work Order needs your approval (within your limit), when work is escalated to you, and about incidents at your facility. Payment matters go to Finance, not here.",
  supervisor: "As Supervisor you are notified of Work Orders to approve or review, Technicians' completed work to check, and incidents at your facility.",
  technician: "As Technician you are notified of Work Orders assigned to you, work returned to you to correct, and Work Orders where you are the second Technician to endorse.",
  approver: "As Approver you are notified of Work Orders and quotations waiting for your approval, and No payment required decisions.",
  finance: "As Finance you are notified of contractor invoices to confirm, payments due or overdue, and a daily payment reminder. You are also emailed when a Work Order is approved as Completed (in-house work: no payment due). Other work progress notices go to the facility team, not to Finance.",
  facility_administrator: "As Facility Administrator you are notified of matters addressed to you; staff and set-up changes are made under Administration.",
  administrator: "As Super-Administrator you see notices addressed to you here. To see every notice in the app and whether it was delivered, open All notices.",
};

// D-38 (7 Nov 2026): every notice sent to the signed-in person, newest first, with what is still waiting for them.
export default async function MyNoticesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/notices");
  scheduleEmailDispatch();
  const supabase = await createClient();
  const requested = (await searchParams).facility;
  // D-82 (22 Nov 2026): notices by facility, with the unread count on each facility button.
  const scope = await facilityScope(supabase, identity, typeof requested === "string" ? requested : null);
  const { data, error } = await supabase.from("notification_outbox")
    .select("id,work_order_id,facility_id,event_type,created_at,read_at,delivery_status,result_code,payload")
    .eq("recipient_profile_id", identity.userId).order("created_at", { ascending: false }).limit(300);
  const all = (data ?? []) as Array<{ id: string; work_order_id: string | null; facility_id: string | null; event_type: string; created_at: string; read_at: string | null; delivery_status: string; result_code: string | null; payload: Record<string, unknown> | null }>;
  // D-42: repeats of the same notice for the same Work Order show once, with the latest time (newest rows come first).
  const groups = new Map<string, { row: (typeof all)[number]; ids: string[]; read: boolean }>();
  for (const row of all) {
    const key = row.event_type === "finance_daily_reminder" || row.event_type === "pm_mode_changed" || row.event_type.startsWith("roster_change_") ? row.id : `${row.work_order_id}|${row.event_type}`;
    const group = groups.get(key);
    if (group) { group.ids.push(row.id); group.read &&= Boolean(row.read_at); } else groups.set(key, { row, ids: [row.id], read: Boolean(row.read_at) });
  }
  const rows = Array.from(groups.values());
  const orderIds = Array.from(new Set(rows.map(({ row }) => row.work_order_id).filter(Boolean))) as string[];
  const { data: orders } = orderIds.length
    ? await supabase.from("work_orders").select("id,work_order_number,title,status,assigned_technician_id,in_house_work,second_technician_id,facility_id").in("id", orderIds)
    : { data: [] };
  // D-49: review endorsements already given by the reader (the named Checking Technician is then no longer waited for).
  const { data: myEndorsements } = orderIds.length && identity.role === "technician"
    ? await supabase.from("work_order_endorsements").select("work_order_id").eq("endorsed_by", identity.userId).eq("stage", "review").in("work_order_id", orderIds)
    : { data: [] };
  // Owner, 4 Dec 2026: name the Lead and the Checking Technician on assignment notices (names only, via the people directory).
  const { data: directory } = orderIds.length ? await supabase.rpc("work_order_people_directory") : { data: [] };
  const nameOf = new Map(((directory ?? []) as Array<{ id: string; display_name: string }>).map((p) => [p.id, p.display_name]));
  const endorsedByMe = new Set((myEndorsements ?? []).map((row) => (row as { work_order_id: string }).work_order_id));
  const orderOf = new Map((orders ?? []).map((row) => [(row as { id: string }).id, row as { id: string; work_order_number: string | null; title: string; status: string; assigned_technician_id: string | null; in_house_work: boolean | null; second_technician_id: string | null; facility_id: string | null }]));
  // D-43 (9 Nov 2026): the most current notices first; superseded and finished ones under Earlier notices.
  const current = currentNoticeIds(all, (workOrderId) => orderOf.get(workOrderId)?.status);
  const facilityOfWorkOrder = (workOrderId: string | null) => (workOrderId ? orderOf.get(workOrderId)?.facility_id ?? null : null);
  const facilityOfNotice = (row: { work_order_id: string | null; facility_id: string | null }) => row.facility_id ?? facilityOfWorkOrder(row.work_order_id);
  const unreadByFacility: Record<string, number> = {};
  for (const { row, read } of rows) {
    const facility = facilityOfNotice(row);
    if (facility && !read && current.has(row.id)) unreadByFacility[facility] = (unreadByFacility[facility] ?? 0) + 1;
  }
  // Notices with no facility (e.g. the daily payment reminder) stay in every view.
  const shown = scope.current === "all" ? rows : rows.filter(({ row }) => { const facility = facilityOfNotice(row); return !facility || facility === scope.current; });
  const items: NoticeItem[] = shown.map(({ row, ids, read }) => {
    const emailStatus = emailStatusLabel(row.delivery_status, row.result_code);
    if (row.event_type === "finance_daily_reminder") {
      return { id: row.id, ids, repeats: 1, createdAt: row.created_at, read, emailStatus, workOrderId: null, workOrderLabel: "Daily payment reminder",
        text: "invoices to confirm and payments due or overdue", href: "/finance/register", waiting: false, current: current.has(row.id), statusLabel: null };
    }
    // M43: leave and swap requests on the Duty roster.
    if (row.event_type.startsWith("roster_change_")) {
      return { id: row.id, ids, repeats: 1, createdAt: row.created_at, read, emailStatus, workOrderId: null, workOrderLabel: "Duty roster request",
        text: String(row.payload?.message ?? "a leave or swap request"), href: "/roster", waiting: row.event_type === "roster_change_requested", current: current.has(row.id), statusLabel: null };
    }
    if (row.event_type === "pm_mode_changed") {
      return { id: row.id, ids, repeats: 1, createdAt: row.created_at, read, emailStatus, workOrderId: null,
        workOrderLabel: `Planned maintenance setting · ${String(row.payload?.facility ?? "facility")}`,
        text: pmModeNoticeText(row.payload), href: "/maintenance-plan", waiting: false, current: current.has(row.id), statusLabel: null };
    }
    // F2-68 (owner, 8 Dec 2026): never throw a Finance notice away; tell the Super-Administrator and ask for Finance staff.
    if (row.event_type === "finance_notice_undeliverable") {
      return { id: row.id, ids, repeats: 1, createdAt: row.created_at, read, emailStatus, workOrderId: row.work_order_id,
        workOrderLabel: `Finance notice not delivered${row.payload?.facility ? ` · ${String(row.payload.facility)}` : ""}`,
        text: "A Finance notice could not be delivered because this facility has no Finance member. Add Finance staff under Administration → Facilities → Staff, then check the invoice.",
        href: "/administration/facilities", waiting: true, current: current.has(row.id), statusLabel: null };
    }
    const order = row.work_order_id ? orderOf.get(row.work_order_id) : undefined;
    const meaning = noticeText(row.event_type);
    const jobPeople = order ? { leadId: order.assigned_technician_id, lead: order.assigned_technician_id ? nameOf.get(order.assigned_technician_id) ?? null : null,
      checkerId: order.second_technician_id ?? null, checker: order.second_technician_id ? nameOf.get(order.second_technician_id) ?? null : null } : null;
    const superseded = jobPeople ? supersededPart(row.event_type, jobPeople, identity.userId) : null;
    return {
      id: row.id, ids, repeats: ids.length, createdAt: row.created_at, read, emailStatus,
      workOrderId: row.work_order_id, workOrderLabel: order ? `${order.work_order_number ?? ""} ${order.title}`.trim() : "Work Order",
      text: superseded ? `${meaning.text.replace(/^you are /, "you were named ")} — ${superseded}` : order && PEOPLE_EVENTS.includes(row.event_type)
        ? [meaning.text, whoLine({ leadId: order.assigned_technician_id, lead: order.assigned_technician_id ? nameOf.get(order.assigned_technician_id) ?? null : null,
            checkerId: order.second_technician_id ?? null, checker: order.second_technician_id ? nameOf.get(order.second_technician_id) ?? null : null }, identity.userId)].filter(Boolean).join(" — ")
        : meaning.text,
      href: row.work_order_id ? `/work-orders/${row.work_order_id}${meaning.href}` : "",
      waiting: waitingForReader(order, { id: identity.userId, role: identity.role }, Boolean(row.work_order_id && endorsedByMe.has(row.work_order_id))),
      current: current.has(row.id),
      statusLabel: order ? workOrderStatusLabel(order.status) : null,
    };
  });
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
      <header>
        <h1 className="text-3xl font-black">My notices</h1>
        <p className="mt-2 text-slate-600">Work Orders waiting for you are at the top, outlined in red; then the latest notice for each open Work Order. Older notices are kept under Earlier notices. Notices that need you to act are also emailed to you (once email is switched on); everything else arrives only here.</p>
        {/* M41b (owner, 23 Nov 2026): what this person receives here, so an empty list is not mistaken for a fault. */}
        <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950" data-testid="notices-for-role">{NOTICES_FOR_ROLE[identity.role] ?? "Notices addressed to you."} Nothing here means nothing is waiting for you.</p>
        <div className="mt-4"><FacilityButtons facilities={scope.facilities} current={scope.current} counts={unreadByFacility} countLabel="unread" /></div>
        {identity.role === "administrator" && <p className="mt-2 text-sm"><Link href="/administration/notices" className="font-semibold text-blue-700 underline">All notices and delivery status</Link></p>}
      </header>
      {error ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">Notices are not available in this environment yet (database update D-38 not applied).</p>
        : <NoticesList items={items} />}
    </main>
  );
}
