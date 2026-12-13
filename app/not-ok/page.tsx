import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { memberFacilities } from "@/lib/daily-round-data";
import { workOrderStatusLabel } from "@/lib/product-terminology";
import { notOkFilter, type NotOkRow } from "@/lib/not-ok";

export const dynamic = "force-dynamic";
type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const when = (at: string) => new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });
type Obj = Record<string, unknown>;
const one = (v: unknown): Obj | null => (Array.isArray(v) ? (v[0] as Obj | undefined) ?? null : (v as Obj | null | undefined) ?? null);

/**
 * Owner, 13 Dec 2026 (F2-83): one list of every Not OK found on the Daily round, the weekly checks and the job checklists
 * of planned maintenance, with what was found, who found it and whether a fault Work Order was raised and finished.
 * Read-only: it changes nothing.
 */
export default async function NotOkPage({ searchParams }: { searchParams: Search }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/not-ok");
  const params = await searchParams;
  const supabase = await createClient();
  const facilities = await memberFacilities(supabase);
  const facility = facilities.find((f) => f.id === first(params.facility)) ?? facilities[0];
  const days = first(params.days) === "7" ? 7 : first(params.days) === "90" ? 90 : 30;
  const show = (["no-fault", "open"] as const).find((v) => v === first(params.show)) ?? "all";
  const href = (p: { days?: number; show?: string; facility?: string }) =>
    `/not-ok?facility=${p.facility ?? facility?.id ?? ""}&days=${p.days ?? days}&show=${p.show ?? show}`;
  if (!facility) return <main className="mx-auto max-w-5xl px-4 py-8"><h1 className="text-3xl font-black">Not OK list</h1><p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">You are not on the staff of a facility yet.</p></main>;

  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sinceDate = since.slice(0, 10);
  const [{ data: records }, { data: jobRows }, { data: people }] = await Promise.all([
    supabase.from("round_records").select("id,number,kind,period_start").eq("facility_id", facility.id).gte("period_start", sinceDate),
    supabase.from("work_order_checklist_results")
      .select("ok,reading,note,recorded_at,recorded_by,item:maintenance_checklist_items(label,section,reading_unit,reading_min,reading_max),work_order:work_orders!inner(id,work_order_number,title,facility_id,status,asset:assets(asset_tag,name))")
      .eq("ok", false).eq("work_order.facility_id", facility.id).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(500),
    supabase.rpc("work_order_people_directory"),
  ]);
  const recordList = (records ?? []) as Array<{ id: string; number: string; kind: string; period_start: string }>;
  const recordById = new Map(recordList.map((r) => [r.id, r]));
  const recordIds = recordList.map((r) => r.id);
  const [{ data: dailyRows }, { data: weeklyRows }] = await Promise.all([
    recordIds.length
      ? supabase.from("daily_round_results").select("record_id,reading,note,recorded_at,recorded_by,out_of_range,fault_work_order_id,item:daily_round_items(label,reading_unit,check:daily_round_checks(title,equipment))")
        .in("record_id", recordIds).eq("ok", false).limit(500)
      : Promise.resolve({ data: [] }),
    recordIds.length
      ? supabase.from("weekly_check_results").select("record_id,note,recorded_at,recorded_by,fault_work_order_id,occurrence:pm_occurrences(asset:assets(asset_tag,name),revision:maintenance_requirement_revisions(title))")
        .in("record_id", recordIds).eq("ok", false).limit(500)
      : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((people ?? []) as Array<{ id: string; display_name: string }>).map((p) => [p.id, p.display_name]));
  const who = (id: string | null) => (!id ? "—" : id === identity.userId ? "You" : names.get(id) ?? "a Technician");

  const rows: NotOkRow[] = [];
  for (const r of (dailyRows ?? []) as Array<Record<string, unknown>>) {
    const item = one(r.item);
    const check = one(item?.check as Record<string, unknown> | null);
    const rec = recordById.get(String(r.record_id));
    rows.push({ source: "Daily round", record: rec?.number ?? "Daily round", recordHref: `/daily-round?facility=${facility.id}&date=${rec?.period_start ?? ""}`,
      at: String(r.recorded_at), what: [check?.equipment ?? check?.title, item?.label].filter(Boolean).join(" · ") || "Round item",
      reading: r.reading ? `${r.reading}${item?.reading_unit ? ` ${item.reading_unit}` : ""}` : null, note: (r.note as string | null) ?? null,
      by: who((r.recorded_by as string | null) ?? null), faultId: (r.fault_work_order_id as string | null) ?? null });
  }
  for (const r of (weeklyRows ?? []) as Array<Record<string, unknown>>) {
    const occ = one(r.occurrence);
    const asset = one(occ?.asset as Record<string, unknown> | null);
    const rev = one(occ?.revision as Record<string, unknown> | null);
    const rec = recordById.get(String(r.record_id));
    rows.push({ source: "Weekly checks", record: rec?.number ?? "Weekly checks", recordHref: `/daily-round?facility=${facility.id}&tab=weekly&date=${rec?.period_start ?? ""}`,
      at: String(r.recorded_at), what: [asset ? `${asset.asset_tag} ${asset.name}` : null, rev?.title].filter(Boolean).join(" · ") || "Weekly task",
      reading: null, note: (r.note as string | null) ?? null, by: who((r.recorded_by as string | null) ?? null), faultId: (r.fault_work_order_id as string | null) ?? null });
  }
  for (const r of (jobRows ?? []) as Array<Record<string, unknown>>) {
    const item = one(r.item);
    const wo = one(r.work_order);
    const asset = one(wo?.asset as Record<string, unknown> | null);
    const range = item && (item.reading_min != null || item.reading_max != null)
      ? ` (normal ${item.reading_min ?? "…"} to ${item.reading_max ?? "…"}${item.reading_unit ? ` ${item.reading_unit}` : ""})` : "";
    rows.push({ source: "Job checklist", record: String(wo?.work_order_number ?? "Work Order"), recordHref: `/work-orders/${wo?.id}#job-checklist`,
      at: String(r.recorded_at), what: [asset ? `${asset.asset_tag} ${asset.name}` : null, item?.label].filter(Boolean).join(" · ") || "Checklist item",
      reading: r.reading != null ? `${r.reading}${item?.reading_unit ? ` ${item.reading_unit}` : ""}${range}` : null, note: (r.note as string | null) ?? null,
      by: who((r.recorded_by as string | null) ?? null), faultId: null, jobStatus: wo?.status ? workOrderStatusLabel(String(wo.status)) : null });
  }

  const faultIds = [...new Set(rows.map((r) => r.faultId).filter((id): id is string => Boolean(id)))];
  const { data: faults } = faultIds.length ? await supabase.from("work_orders").select("id,work_order_number,status").in("id", faultIds) : { data: [] };
  const faultById = new Map(((faults ?? []) as Array<{ id: string; work_order_number: string | null; status: string }>).map((f) => [f.id, f]));
  for (const row of rows) {
    const f = row.faultId ? faultById.get(row.faultId) : undefined;
    if (f) { row.faultNumber = f.work_order_number ?? "Draft"; row.faultStatus = f.status; }
  }
  const shown = notOkFilter(rows, show).sort((a, b) => b.at.localeCompare(a.at));
  const counts = { all: rows.length, noFault: notOkFilter(rows, "no-fault").length, open: notOkFilter(rows, "open").length };
  const chip = (active: boolean) => `min-h-11 rounded-full border px-4 py-2 text-sm font-bold ${active ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <p className="text-xs font-black uppercase tracking-widest text-blue-700">Maintenance</p>
      <h1 className="mt-1 text-3xl font-black text-slate-950">Not OK list</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Every item marked Not OK on the Daily round, the weekly checks and the job checklists of planned maintenance at {facility.name}, newest first, with whether a fault Work Order was raised and where it stands.</p>
      {facilities.length > 1 && <nav aria-label="Facilities" className="mt-4 flex flex-wrap gap-2">{facilities.map((f) => <Link key={f.id} href={href({ facility: f.id })} className={chip(f.id === facility.id)}>{f.name}</Link>)}</nav>}
      <nav aria-label="Period" className="mt-4 flex flex-wrap gap-2">
        {[7, 30, 90].map((d) => <Link key={d} href={href({ days: d })} className={chip(d === days)}>Last {d} days</Link>)}
      </nav>
      <nav aria-label="Show" className="mt-2 flex flex-wrap gap-2">
        <Link href={href({ show: "all" })} className={chip(show === "all")}>All ({counts.all})</Link>
        <Link href={href({ show: "no-fault" })} className={chip(show === "no-fault")}>No fault Work Order yet ({counts.noFault})</Link>
        <Link href={href({ show: "open" })} className={chip(show === "open")}>Fault still open ({counts.open})</Link>
      </nav>
      {shown.length === 0
        ? <p className="mt-6 rounded-xl border border-dashed border-emerald-300 bg-emerald-50 p-8 text-center text-sm font-semibold text-emerald-900" data-testid="not-ok-empty">No Not OK items {show === "all" ? "" : "of this kind "}in the last {days} days.</p>
        : <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm" data-testid="not-ok-table">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Found on</th><th className="px-3 py-2">Equipment · item</th><th className="px-3 py-2">Reading</th><th className="px-3 py-2">What was found</th><th className="px-3 py-2">By</th><th className="px-3 py-2">Fault Work Order</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r, i) => (
                <tr key={`${r.record}-${r.at}-${i}`} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2">{when(r.at)}</td>
                  <td className="px-3 py-2"><span className="block text-xs text-slate-500">{r.source}</span><Link href={r.recordHref} className="font-semibold text-blue-800 underline">{r.record}</Link>{r.jobStatus && <span className="block text-xs text-slate-500">{r.jobStatus}</span>}</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">{r.what}</td>
                  <td className="px-3 py-2">{r.reading ?? "—"}</td>
                  <td className="px-3 py-2">{r.note ?? <span className="text-slate-500">No note</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2">{r.by}</td>
                  <td className="px-3 py-2">{r.faultId
                    ? <><Link href={`/work-orders/${r.faultId}`} className="font-semibold text-blue-800 underline">{r.faultNumber ?? "Open it"}</Link><span className="block text-xs text-slate-500">{r.faultStatus ? workOrderStatusLabel(r.faultStatus) : ""}</span></>
                    : r.source === "Job checklist" ? <span className="text-slate-600">On the job itself; raise a separate Work Order if more work is needed</span>
                    : <span className="font-semibold text-amber-800">None raised yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      <p className="mt-4 text-xs text-slate-500">A Not OK on the Daily round or weekly checks is reported with Report this fault under the item (it becomes a Draft Work Order). A Not OK on a job checklist is noted on that Work Order; anything needing more work gets its own Work Order.</p>
    </main>
  );
}
