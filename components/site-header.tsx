import Link from "next/link";
import { getCurrentAccountIdentity } from "@/lib/auth";
import { operationalLabel } from "@/lib/product-terminology";
import { createClient } from "@/lib/supabase/server";
import { currentNoticeIds } from "@/lib/notices";
import CollapsibleNav from "@/components/collapsible-nav";
import OllieAlerts from "@/components/help/ollie-alerts";
import { loadAssistantSettings } from "@/lib/assistant/settings";

export default async function SiteHeader() {
  // The global header must reflect the authenticated account even when a
  // protected page applies stricter workflow/profile checks. Using the account
  // identity here prevents an authenticated session from being rendered with
  // the anonymous "Sign in" navigation and no way to sign out.
  const identity = await getCurrentAccountIdentity();
  const management = identity && ["approver", "supervisor", "facility_manager", "administrator"].includes(identity.role);
  const contractorAdmin = identity && ["supervisor", "facility_manager", "administrator"].includes(identity.role);
  // D-38 (7 Nov 2026): unread notices for the bell. Missing before the database update; then shown without a number.
  let unreadNotices = 0;
  let assistantName = "Ollie";
  if (identity) {
    try {
      const supabase = await createClient();
      // D-43 (9 Nov 2026): the bell counts only current notices not yet opened, not superseded or finished ones.
      const { data: notices } = await supabase.from("notification_outbox").select("id,work_order_id,event_type,created_at,read_at")
        .eq("recipient_profile_id", identity.userId).order("created_at", { ascending: false }).limit(300);
      const rows = (notices ?? []) as Array<{ id: string; work_order_id: string | null; event_type: string; created_at: string; read_at: string | null }>;
      const orderIds = Array.from(new Set(rows.filter((row) => !row.read_at && row.work_order_id).map((row) => row.work_order_id as string)));
      const { data: orders } = orderIds.length ? await supabase.from("work_orders").select("id,status").in("id", orderIds) : { data: [] };
      const statusOf = new Map(((orders ?? []) as Array<{ id: string; status: string }>).map((order) => [order.id, order.status]));
      const current = currentNoticeIds(rows, (id) => statusOf.get(id));
      unreadNotices = rows.filter((row) => !row.read_at && current.has(row.id)).length;
      assistantName = (await loadAssistantSettings(supabase)).name;
    } catch {
      unreadNotices = 0;
    }
  }

  return (
    <header className="border-b border-slate-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/" className="text-2xl font-bold tracking-tight text-slate-900">
              <span className="text-blue-600">FM</span>Works
            </Link>
            <p className="mt-1 text-xs text-slate-500">Built with Facility Managers. Designed for Service Teams.</p>
          </div>

          {identity && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="text-right">
                <p className="text-xs font-semibold text-emerald-700">Signed in as</p>
                <p className="text-sm font-black text-slate-900">{identity.displayName}</p>
                {identity.email && <p className="text-xs text-slate-600">{identity.email}</p>}
                <p className="text-xs font-semibold text-slate-500">{operationalLabel(identity.role)}</p>
              </div>
              <form action="/auth/logout" method="post">
                <button
                  type="submit"
                  className="min-h-10 rounded-lg bg-slate-900 px-4 text-sm font-black text-white hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-300"
                >
                  Sign Out
                </button>
              </form>
            </div>
          )}
        </div>

        <CollapsibleNav>
        <nav className="flex flex-col gap-1 md:flex-row md:flex-wrap md:items-center md:gap-2" aria-label="Main navigation">
          <Link href="/" className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Home</Link>
          <Link href="/work-orders" className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Work Orders</Link>
          {identity && <Link href="/notices" aria-label={unreadNotices ? `Notices, ${unreadNotices} new` : "Notices"} className="relative rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
            Notices{unreadNotices > 0 && <span className="ml-1.5 rounded-full bg-red-600 px-2 py-0.5 text-xs font-black text-white">{unreadNotices > 99 ? "99+" : unreadNotices}</span>}
          </Link>}
          {identity && <Link href="/assets" className="rounded-lg px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">Assets</Link>}
          {identity && <Link href="/drawings" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Drawings</Link>}
          {identity && <Link href="/facility-team" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Our team</Link>}
          {identity && <Link href="/roster" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Duty roster</Link>}
          {identity && <Link href="/daily-round" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Daily round</Link>}
          {identity && <Link href="/maintenance-plan" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Maintenance plan</Link>}
          {identity && identity.role !== "technician" && identity.role !== "finance" && <Link href="/facility-readiness" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Readiness</Link>}
          {identity && <Link href="/sla" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Site SLA</Link>}
          {identity && <Link href="/operations" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Operations</Link>}
          {identity && identity.role !== "technician" && <Link href="/maintenance" className="rounded-lg px-4 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50">Maintenance</Link>}
          {identity && <Link href="/incidents" className="rounded-lg px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50">Emergency</Link>}
          {management && <Link href="/administration/emergency-roster" className="rounded-lg px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">On-call Roster</Link>}
          {(contractorAdmin || identity?.role === "finance") && <Link href="/administration/contractor-admission" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Contractor Admission</Link>}
          {identity && ["facility_manager", "administrator"].includes(identity.role) && <Link href="/administration/procurement-policy" className="rounded-lg px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50">Procurement Policy</Link>}
          {identity && ["finance", "administrator"].includes(identity.role) && <Link href="/finance" className="rounded-lg px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Finance</Link>}
          {contractorAdmin && <Link href="/administration/contractors" className="rounded-lg px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50">Contractors & Rates</Link>}
          {management && <Link href="/exports" className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Exports</Link>}
          {management && <Link href="/management/sla" className="rounded-lg px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">SLA</Link>}
          {/* M41b (owner, 23 Nov 2026): the Staffing page is being retired (D-78); its link is hidden. */}
          {identity ? (
            <>
              {identity.role === "facility_administrator" && (
                <>
                  <Link href="/administration/users" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Users</Link>
                  <Link href="/administration/facilities" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">My Facility</Link>
                </>
              )}
              {identity.role === "administrator" && (
                <>
                  <Link href="/administration/users" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Users</Link>
                  <Link href="/administration/departments" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Departments</Link>
                  <Link href="/administration/facilities/overview" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">All Facilities</Link>
                  <Link href="/administration/facilities" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Facilities</Link>
                  <Link href="/administration/facility-locations" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Facility Locations</Link>
                  <Link href="/administration/approval-limits" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Approval Limits</Link>
                  <Link href="/administration/terminology" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">Roles &amp; Stages</Link>
                </>
              )}
              {["technician", "approver", "supervisor", "facility_manager", "administrator"].includes(identity.role) && <Link href="/work-orders/new" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">+ New Work Order</Link>}
              {identity.role === "technician" && <Link href="/work-orders/emergency" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700">Emergency work done</Link>}
              {["technician", "approver", "supervisor", "facility_manager", "administrator"].includes(identity.role) && <Link href="/work-orders?view=drafts" className="rounded-lg px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">My Drafts</Link>}
              <Link href="/account/password" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Password</Link>
            </>
          ) : (
            <>
              <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Sign in</Link>
              <Link href="/first-time" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">First-time access</Link>
            </>
          )}
        </nav>
        </CollapsibleNav>
        {identity && <OllieAlerts unread={unreadNotices} name={assistantName} />}
      </div>
    </header>
  );
}
