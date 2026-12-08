import FacilityButtons from "@/components/facility-buttons";
import { facilityScope } from "@/lib/facility-scope-server";
import { NO_PAYMENT_REASON, noPaymentStatus } from "@/lib/finance-no-payment";
import { loadNoPaymentRows } from "@/lib/finance-no-payment-server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { scheduleEmailDispatch } from "@/lib/notifications/schedule-email";

export const revalidate = 0;

type Row = { work_order_id: string; work_order_number: string; title: string; vendor_name: string | null; approved_amount: number; completed_at: string | null;
  invoice_reference: string | null; invoice_amount: number | null; invoice_uploaded_at: string | null; invoice_received_at: string | null; payment_due_at: string | null;
  paid_at: string | null; paid_amount: number | null; payment_status: string };
/** D-31: completed in-house Work Orders, kept by Finance for reference (no payment). */
type InHouseRow = { work_order_id: string; work_order_number: string; title: string; facility_name: string | null; status: string; reviewed_at: string | null;
  closed_at: string | null; materials: number; labour: number; equipment: number; services: number; total: number; line_count: number };

const STATUS: Record<string, { label: string; tone: string }> = {
  awaiting_invoice: { label: "Awaiting invoice", tone: "bg-slate-100 text-slate-800" },
  invoice_uploaded: { label: "Invoice uploaded — confirm receipt", tone: "bg-amber-100 text-amber-900" },
  invoice_received: { label: "Invoice received — payment due", tone: "bg-blue-100 text-blue-900" },
  overdue: { label: "Overdue", tone: "bg-red-100 text-red-900" },
  paid: { label: "Paid", tone: "bg-emerald-100 text-emerald-900" },
};
const money = (value: number | null) => value === null ? "—" : `S$${new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))}`;
const day = (value: string | null) => value ? new Intl.DateTimeFormat("en-SG", { dateStyle: "medium", timeZone: "Asia/Singapore" }).format(new Date(value)) : "—";

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ status?: string; facility?: string }> }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/finance");
  scheduleEmailDispatch(); // D-42: also sends the daily payment reminder from 8 am
  if (!["finance", "administrator"].includes(identity.role)) return <main className="p-8"><h1 className="text-2xl font-bold">Access denied</h1><p>The payment tracker is available to Finance and the Administrator.</p></main>;
  const { status, facility } = await searchParams;
  const supabase = await createClient();
  // D-82 (22 Nov 2026): the shared facility buttons (Finance sees the facilities it is staff of).
  const scope = await facilityScope(supabase, identity, facility ?? null);
  const [{ data, error }, inHouseResult, noPaymentResult] = await Promise.all([
    supabase.rpc("work_order_finance_tracker"),
    supabase.rpc("work_order_in_house_cost_register"),
    loadNoPaymentRows(supabase),
  ]);
  const chosenName = scope.current === "all" ? null : scope.facilities.find((site) => site.id === scope.current)?.name ?? null;
  const inHouse = (inHouseResult.error ? [] : (inHouseResult.data ?? []) as InHouseRow[]).filter((row) => !chosenName || row.facility_name === chosenName);
  const noPayment = scope.current === "all" ? noPaymentResult.rows : noPaymentResult.rows.filter((row) => row.facility_id === scope.current);
  const allRows = (error ? [] : (data ?? []) as Row[]);
  const payableIds = allRows.map((row) => row.work_order_id);
  const { data: payableFacilities } = scope.current !== "all" && payableIds.length ? await supabase.from("work_orders").select("id,facility_id").in("id", payableIds) : { data: [] };
  const facilityOfPayable = new Map(((payableFacilities ?? []) as Array<{ id: string; facility_id: string | null }>).map((row) => [row.id, row.facility_id]));
  const rows = scope.current === "all" ? allRows : allRows.filter((row) => facilityOfPayable.get(row.work_order_id) === scope.current);
  const shown = status && STATUS[status] ? rows.filter((row) => row.payment_status === status) : rows;
  const counts = Object.fromEntries(Object.keys(STATUS).map((key) => [key, rows.filter((row) => row.payment_status === key).length]));
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
    <div>
      <h1 className="text-3xl font-black">Contractor payments</h1>
      <p className="mt-2 text-slate-600">Completed Work Orders with an approved payable, and Work Orders with an approved No payment required decision. Payment terms run from the date Finance receives the invoice. Open a Work Order to confirm receipt or record payment.</p>
      <p className="mt-3"><Link href="/finance/register" className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800">Completed work register — in-house, contractor and no payment evidence, CSV →</Link></p>
    </div>
    <FacilityButtons facilities={scope.facilities} current={scope.current} />
    {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">The payment tracker could not be loaded.</p>}
    <nav aria-label="Filter by payment status" className="flex flex-wrap gap-2">
      <Link href="/finance" className={`rounded-full px-4 py-2 text-sm font-bold ${!status ? "bg-slate-900 text-white" : "bg-white border"}`}>All ({rows.length})</Link>
      {Object.entries(STATUS).map(([key, value]) => <Link key={key} href={`/finance?status=${key}`} className={`rounded-full px-4 py-2 text-sm font-bold ${status === key ? "bg-slate-900 text-white" : "bg-white border"}`}>{value.label} ({counts[key]})</Link>)}
    </nav>
    {shown.length === 0 ? <p className="rounded border border-dashed p-6 text-slate-600">Nothing to show.</p> : (
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left"><tr>{["Work Order", "Contractor", "Approved", "Invoice", "Received", "Due", "Paid", "Status"].map((heading) => <th key={heading} className="px-4 py-3 font-bold">{heading}</th>)}</tr></thead>
          <tbody className="divide-y">
            {shown.map((row) => <tr key={row.work_order_id}>
              <td className="px-4 py-3"><Link href={`/work-orders/${row.work_order_id}`} className="font-bold text-blue-700 hover:underline">{row.work_order_number}</Link><p className="text-slate-600">{row.title}</p></td>
              <td className="px-4 py-3">{row.vendor_name ?? "—"}</td>
              <td className="px-4 py-3">{money(row.approved_amount)}</td>
              <td className="px-4 py-3">{row.invoice_reference ? `${row.invoice_reference} · ${money(row.invoice_amount)}` : "—"}</td>
              <td className="px-4 py-3">{day(row.invoice_received_at)}</td>
              <td className="px-4 py-3">{day(row.payment_due_at)}</td>
              <td className="px-4 py-3">{row.paid_at ? `${money(row.paid_amount)} on ${day(row.paid_at)}` : "—"}</td>
              <td className="px-4 py-3"><span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS[row.payment_status]?.tone ?? ""}`}>{STATUS[row.payment_status]?.label ?? row.payment_status}</span></td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}

    <section aria-labelledby="no-payment-heading" className="space-y-3">
      <div>
        <h2 id="no-payment-heading" className="text-2xl font-black">No payment required — approved evidence</h2>
        <p className="mt-1 text-slate-600">Work Orders closed without a contractor payment, with the reason and the independent approval. Finance keeps this as evidence that no payment is due.</p>
        <p className="mt-2 text-sm"><Link href="/finance/register?status=no_payment_required" className="font-bold text-emerald-800 underline">Open in the completed work register →</Link></p>
      </div>
      {noPaymentResult.error ? <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-4 text-amber-950">The no-payment evidence could not be loaded. Do not rely on this section until it is available.</p>
        : noPayment.length === 0 ? <p className="rounded border border-dashed p-6 text-slate-600">No approved no-payment Work Orders for this facility.</p> : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left"><tr>{["Work Order", "Facility", "Done by", "Reason", "Proposed by", "Approved by", "Status"].map((heading) => <th key={heading} className="px-4 py-3 font-bold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y">
              {noPayment.map((row) => (
                <tr key={row.work_order_id}>
                  <td className="px-4 py-3"><Link href={`/work-orders/${row.work_order_id}`} className="font-bold text-blue-700 hover:underline">{row.work_order_number}</Link><p className="text-slate-600">{row.title}</p></td>
                  <td className="px-4 py-3">{row.facility_name ?? "—"}</td>
                  <td className="px-4 py-3">{row.in_house_work ? <b>In-house</b> : <><b>Contractor</b><br />{row.contractor_name ?? "—"}</>}</td>
                  <td className="max-w-xs px-4 py-3"><b>{NO_PAYMENT_REASON[row.reason_code] ?? row.reason_code}</b><p className="text-slate-600">{row.reason}</p></td>
                  <td className="px-4 py-3">{row.proposed_by_name}<br /><span className="text-xs text-slate-500">{day(row.proposed_at)}</span></td>
                  <td className="max-w-xs px-4 py-3">{row.approved_by_name}<br /><span className="text-xs text-slate-500">{day(row.approved_at)}</span>{row.approval_note && <p className="mt-1 text-xs text-slate-600">{row.approval_note}</p>}</td>
                  <td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-800">{noPaymentStatus(row.work_order_status)}</span><p className="mt-1 text-xs text-slate-500">{row.closed_at ? `Closed ${day(row.closed_at)}` : "Not closed yet"}</p></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>

    <section aria-labelledby="in-house-heading" className="space-y-3">
      <div>
        <h2 id="in-house-heading" className="text-2xl font-black">In-house work (for reference)</h2>
        <p className="mt-1 text-slate-600">Completed Work Orders carried out by in-house staff. There is no contractor invoice or payment; the actual cost of materials, labour and equipment confirmed by the Technician is shown for Finance&apos;s records.</p>
      </div>
      {inHouseResult.error ? <p role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">The in-house register could not be loaded.</p>
        : inHouse.length === 0 ? <p className="rounded border border-dashed p-6 text-slate-600">No completed in-house Work Orders yet.</p> : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left"><tr>{["Work Order", "Facility", "Completed", "Materials", "Labour", "Equipment", "Services", "Actual cost", "Status"].map((heading) => <th key={heading} className="px-4 py-3 font-bold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y">
              {inHouse.map((row) => <tr key={row.work_order_id}>
                <td className="px-4 py-3"><Link href={`/work-orders/${row.work_order_id}`} className="font-bold text-blue-700 hover:underline">{row.work_order_number}</Link><p className="text-slate-600">{row.title}</p></td>
                <td className="px-4 py-3">{row.facility_name ?? "—"}</td>
                <td className="px-4 py-3">{day(row.reviewed_at)}</td>
                <td className="px-4 py-3">{money(Number(row.materials))}</td>
                <td className="px-4 py-3">{money(Number(row.labour))}</td>
                <td className="px-4 py-3">{money(Number(row.equipment))}</td>
                <td className="px-4 py-3">{money(Number(row.services))}</td>
                <td className="px-4 py-3 font-bold">{money(Number(row.total))}{row.line_count === 0 ? <span className="block text-xs font-normal text-slate-500">Confirmed as no cost</span> : null}</td>
                <td className="px-4 py-3"><span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{row.status === "closed" ? "Closed — no payment" : "Completed"}</span></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  </main>;
}
