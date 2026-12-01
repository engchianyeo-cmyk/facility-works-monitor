import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadWorkOrderChecklist } from "@/lib/job-checklist-data";
import { normalText, sections } from "@/lib/job-checklist";
import PrintButton from "@/components/print-button";

export const dynamic = "force-dynamic";
const when = (at: string) => new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });

/**
 * M45 (owner, 1 Dec 2026: "a checklist to respond to the inspection to be carried out for the annual PM"): the Work Order's
 * job checklist as a response form to print and fill in on site — Reading, OK / Not OK and Remarks for every item, with
 * sign-off by the Technician, the LEW and the Checking Technician. Anything already recorded in FMWorks is printed in.
 * The results are then entered in FMWorks (Work Order > Job checklist) the same day.
 */
export default async function ChecklistFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const identity = await getCurrentIdentity();
  if (!identity) redirect(`/login?next=/work-orders/${id}/checklist`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: order } = await supabase.from("work_orders")
    .select("id,work_order_number,title,site,location,due_date,pm_occurrence_id,assigned_to,asset:assets(asset_tag,name)").eq("id", id).maybeSingle();
  if (!order) notFound();
  const o = order as unknown as { work_order_number: string | null; title: string; site: string | null; location: string | null; due_date: string | null; pm_occurrence_id: string | null; assigned_to: string | null; asset: { asset_tag: string; name: string } | null };
  const checklist = await loadWorkOrderChecklist(supabase, id, o.pm_occurrence_id);
  const results = new Map(checklist.results.map((r) => [r.item_id, r]));
  let n = 0;
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/work-orders/${id}`} className="text-sm font-medium text-blue-700 hover:underline">← Back to the Work Order</Link>
        <PrintButton label="Print the checklist form" />
      </div>
      <h1 className="mt-3 text-2xl font-black">Job checklist — inspection record</h1>
      <table className="mt-3 w-full border-collapse text-sm">
        <tbody>
          <tr><th className="w-40 border border-slate-400 bg-slate-100 p-1 text-left">Work Order</th><td className="border border-slate-400 p-1">{o.work_order_number ?? "—"} · {o.title}</td></tr>
          <tr><th className="border border-slate-400 bg-slate-100 p-1 text-left">Equipment</th><td className="border border-slate-400 p-1">{o.asset ? `${o.asset.asset_tag} · ${o.asset.name}` : "—"}</td></tr>
          <tr><th className="border border-slate-400 bg-slate-100 p-1 text-left">Location</th><td className="border border-slate-400 p-1">{[o.site, o.location].filter(Boolean).join(" · ") || "—"}</td></tr>
          <tr><th className="border border-slate-400 bg-slate-100 p-1 text-left">Due</th><td className="border border-slate-400 p-1">{o.due_date ?? "—"} · Date done: ____________ · Time: ______ to ______</td></tr>
        </tbody>
      </table>
      {checklist.items.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">This Work Order has no job checklist. A Facility Manager or Supervisor adds one on the planned maintenance task (Maintenance › task › Job checklist).</p>
      ) : sections(checklist.items).map((section) => (
        <table key={section.title} className="mt-4 w-full break-inside-avoid border-collapse text-xs">
          <thead>
            <tr><th colSpan={6} className="border border-slate-400 bg-slate-200 p-1 text-left text-sm">{section.title}</th></tr>
            <tr className="bg-slate-50">
              <th className="w-8 border border-slate-400 p-1">No.</th>
              <th className="border border-slate-400 p-1 text-left">Item to check</th>
              <th className="w-28 border border-slate-400 p-1 text-left">Normal</th>
              <th className="w-24 border border-slate-400 p-1">Reading</th>
              <th className="w-24 border border-slate-400 p-1">OK / Not OK</th>
              <th className="w-48 border border-slate-400 p-1 text-left">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {section.items.map((item) => {
              const r = results.get(item.id);
              n += 1;
              return (
                <tr key={item.id} className="break-inside-avoid">
                  <td className="border border-slate-400 p-1 text-center">{n}</td>
                  <td className="border border-slate-400 p-1"><span className="font-semibold">{item.label}</span>{item.guide && <span className="block text-[10px] text-slate-600">{item.guide}</span>}</td>
                  <td className="border border-slate-400 p-1">{normalText(item) ?? "—"}</td>
                  <td className="border border-slate-400 p-1 text-right">{r?.reading != null ? r.reading : ""} {item.reading_unit ?? ""}</td>
                  <td className="border border-slate-400 p-1 text-center">{r ? (r.ok ? "☑ OK ☐ Not OK" : "☐ OK ☑ Not OK") : "☐ OK ☐ Not OK"}</td>
                  <td className="border border-slate-400 p-1">{r?.note ?? ""}{r && <span className="block text-[10px] text-slate-500">Recorded {when(r.recorded_at)}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
      <table className="mt-5 w-full break-inside-avoid border-collapse text-sm">
        <thead><tr className="bg-slate-100"><th className="border border-slate-400 p-1 text-left">Sign-off</th><th className="border border-slate-400 p-1 text-left">Name</th><th className="border border-slate-400 p-1 text-left">Signature</th><th className="w-32 border border-slate-400 p-1 text-left">Date</th></tr></thead>
        <tbody>
          {["Lead Technician (did the work)", "Licensed Electrical Worker (LEW)", "Checking Technician", "Facility Manager / Supervisor"].map((role) => (
            <tr key={role}><td className="border border-slate-400 p-2">{role}</td><td className="border border-slate-400 p-2">{role.startsWith("Lead") ? o.assigned_to ?? "" : ""}</td><td className="border border-slate-400 p-2" /><td className="border border-slate-400 p-2" /></tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-slate-600">Anything Not OK: write what is wrong, and raise a separate Work Order for work still needed. Enter every result in FMWorks (Work Order › Job checklist) the same day, and attach this signed form, the test report and the oil lab report to the Work Order.</p>
    </main>
  );
}
