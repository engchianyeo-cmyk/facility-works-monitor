import type { ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadWorkOrderChecklist } from "@/lib/job-checklist-data";
import { normalText, outOfRange, sections } from "@/lib/job-checklist";
import { CHECK_SHORT, checklistSummary, durationText, eventLabel, financeNoticeLines, firstEvent, lastEvent, outcomeLine, plainNote, statusWord, type FinanceNotice, type ReportEvent } from "@/lib/work-orders/job-report";
import PrintButton from "@/components/print-button";

export const dynamic = "force-dynamic";

const when = (at: string | null | undefined) => at ? new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(at)) : "—";
const day = (at: string | null | undefined) => at ? new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", day: "numeric", month: "short", year: "numeric" }).format(new Date(at.length === 10 ? `${at}T12:00:00+08:00` : at)) : "—";
const sgd = (n: number) => `S$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type Order = {
  id: string; work_order_number: string | null; title: string; description: string | null; location: string | null; site: string | null; status: string;
  priority: string | null; source: string | null; source_reference: string | null; due_date: string | null; in_house_work: boolean | null; emergency_work: boolean | null;
  assigned_to: string | null; assigned_technician_id: string | null; second_technician_id: string | null; requested_by: string | null; facility_id: string | null;
  assigned_vendor_id: string | null; pm_occurrence_id: string | null; created_at: string; submitted_at: string | null; approved_at: string | null; started_at: string | null;
  completed_at: string | null; reviewed_at: string | null; closed_at: string | null; actual_work_started_at: string | null; actual_work_ended_at: string | null;
  actual_labour_hours: number | null; completion_notes: string | null; internal_notes: string | null; recommended_action: string | null;
  asset: { asset_tag: string; name: string; criticality: string | null; location: string | null } | null;
};

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return <section className="break-inside-avoid border-t border-slate-200 pt-5 print:pt-3">
    <h2 className="flex items-baseline gap-2 text-lg font-black text-slate-900"><span className="text-sm font-bold text-teal-700">{n}</span>{title}</h2>
    <div className="mt-2">{children}</div>
  </section>;
}
function Field({ label, value }: { label: string; value: ReactNode }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900">{value || "—"}</dd></div>;
}
function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-lg font-black text-slate-900">{value}</p>{sub && <p className="text-xs text-slate-600">{sub}</p>}</div>;
}

export default async function JobReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const identity = await getCurrentIdentity();
  if (!identity) redirect(`/login?next=/work-orders/${id}/report`);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("work_orders")
    .select("id,work_order_number,title,description,location,site,status,priority,source,source_reference,due_date,in_house_work,emergency_work,assigned_to,assigned_technician_id,second_technician_id,requested_by,facility_id,assigned_vendor_id,pm_occurrence_id,created_at,submitted_at,approved_at,started_at,completed_at,reviewed_at,closed_at,actual_work_started_at,actual_work_ended_at,actual_labour_hours,completion_notes,internal_notes,recommended_action,asset:assets(asset_tag,name,criticality,location)")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  const o = data as unknown as Order;

  const [people, eventsResult, endorsementsResult, evidenceResult, handoversResult, costsResult, finalCostResult, followUps, facilityResult, markupResult, vendorResult] = await Promise.all([
    supabase.rpc("work_order_people_directory"),
    supabase.from("activity_logs").select("action,from_status,to_status,actor,user_id,note,created_at").eq("work_order_id", id).order("created_at"),
    supabase.from("work_order_endorsements").select("stage,endorsed_by,statement,endorsed_at,checklist").eq("work_order_id", id).order("endorsed_at"),
    supabase.from("evidence_items").select("id,category,original_filename,content_type,description,uploaded_by,uploaded_at,storage_path").eq("work_order_id", id).is("deleted_at", null).order("uploaded_at"),
    supabase.from("work_order_handovers").select("from_id,to_id,note,kind,status,handed_at").eq("work_order_id", id).order("handed_at"),
    supabase.from("work_order_cost_lines").select("cost_phase,cost_type,description,quantity,unit,unit_rate,amount").eq("work_order_id", id),
    supabase.from("work_order_final_cost_submissions").select("final_contractor_amount,variation_order,variation_justification").eq("work_order_id", id).maybeSingle(),
    supabase.from("work_orders").select("id,work_order_number,title,status").eq("duplicated_from_id", id).order("created_at"),
    o.facility_id ? supabase.from("sites").select("name").eq("id", o.facility_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("work_order_markups").select("id").eq("work_order_id", id).limit(1),
    o.assigned_vendor_id ? supabase.from("vendors").select("name").eq("id", o.assigned_vendor_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const names = new Map(((people.data ?? []) as Array<{ id: string; display_name: string }>).map((p) => [p.id, p.display_name]));
  const who = (pid: string | null | undefined, fallback = "—") => (pid && names.get(pid)) || fallback;
  // Owner, 6 Dec 2026 (F2-50): the report says plainly whether the Checking Technician has endorsed, and names him even
  // before his first sign-in (the staff directory lists only people who have signed in).
  let checkerName: string | null = o.second_technician_id ? names.get(o.second_technician_id) ?? null : null;
  if (o.second_technician_id && !checkerName) {
    const { data: cp } = await createAdminClient().from("profiles").select("display_name").eq("id", o.second_technician_id).maybeSingle();
    const n = (cp as { display_name?: string | null } | null)?.display_name;
    checkerName = n ? `${n} (has not signed in to FMWorks yet)` : "named, but has not signed in to FMWorks yet";
  }
  const events = (eventsResult.data ?? []) as ReportEvent[];
  const byWhom = (e: ReportEvent | null) => e ? (e.user_id && names.get(e.user_id)) || e.actor || "—" : "—";
  const approvedEvent = firstEvent(events, { to: "approved" }) ?? firstEvent(events, { action: "work_order_approved" });
  const submittedEvent = lastEvent(events, { to: "completed" });
  const reviewedEvent = lastEvent(events, { to: "reviewed" });
  const closedEvent = lastEvent(events, { to: "closed" });
  const raisedEvent = firstEvent(events, { action: "work_order_created" });

  const checklist = await loadWorkOrderChecklist(supabase, id, o.pm_occurrence_id);
  const results = new Map(checklist.results.map((r) => [r.item_id, r]));
  const summary = checklistSummary(checklist.items, checklist.results);
  const outcome = outcomeLine(o.status, summary);

  const workStart = o.actual_work_started_at ?? o.started_at;
  const workEnd = o.actual_work_ended_at ?? o.completed_at;
  const dutyResult = o.facility_id && workStart ? await supabase.rpc("roster_on_duty", { p_facility_id: o.facility_id, p_at: workStart }) : null;
  const duty = (dutyResult && !dutyResult.error ? dutyResult.data : null) as { shift?: string; shift_date?: string; crew?: string | null; supervisor?: { name?: string | null } } | null;

  const endorsements = (endorsementsResult.data ?? []) as Array<{ stage: string; endorsed_by: string; statement: string; endorsed_at: string; checklist: { checks?: string[] } | null }>;
  const reviewEndorsed = endorsements.some((e) => e.stage === "review");
  // F2-50: what is still open, in order, so the report never reads as finished when it is not.
  const outstanding: string[] = [
    ...(o.status === "completed" && !reviewEndorsed ? [`Checking Technician's endorsement${checkerName ? ` (${checkerName})` : " (none named yet)"}`] : []),
    ...(o.status === "completed" ? ["Approval as Completed by the Approver"] : []),
    ...(["assigned", "in_progress"].includes(o.status) ? ["Physical Completion by the Lead Technician", "Checking Technician's endorsement", "Approval as Completed by the Approver"] : []),
  ];
  const evidence = (evidenceResult.data ?? []) as Array<{ id: string; category: string | null; original_filename: string; content_type: string | null; description: string | null; uploaded_by: string; uploaded_at: string; storage_path: string }>;
  // Pictures are shown small; the signed links are made only for files this person can already see (read above under their own access).
  const pictures = new Map<string, string>();
  const images = evidence.filter((e) => (e.content_type ?? "").startsWith("image/")).slice(0, 12);
  if (images.length) {
    try {
      const { data: signed } = await createAdminClient().storage.from("field-evidence").createSignedUrls(images.map((e) => e.storage_path), 900);
      for (const [i, s] of (signed ?? []).entries()) if (s.signedUrl) pictures.set(images[i].id, s.signedUrl);
    } catch { /* the list below still names every file */ }
  }
  const handovers = (handoversResult.data ?? []) as Array<{ from_id: string; to_id: string; note: string | null; kind: string; status: string; handed_at: string }>;
  const takeOvers = events.filter((e) => e.action === "work_order_taken_over");
  // F2-87 (owner, 13 Dec 2026): whether Finance was told that the job was approved as Completed (D-83), and how.
  let financeLines: string[] = [];
  if (["reviewed", "closed"].includes(o.status)) {
    try {
      const admin = createAdminClient();
      const { data: sent } = await admin.from("notification_outbox").select("recipient_profile_id,recipient_email,delivery_status,result_code,sent_at,created_at")
        .eq("work_order_id", id).eq("event_type", "work_order_completed");
      const ids = Array.from(new Set(((sent ?? []) as Array<{ recipient_profile_id: string | null }>).map((r) => r.recipient_profile_id).filter(Boolean))) as string[];
      const { data: who } = ids.length ? await admin.from("profiles").select("id,display_name,role").in("id", ids) : { data: [] };
      const finance = new Map(((who ?? []) as Array<{ id: string; display_name: string | null; role: string }>).filter((p) => p.role === "finance").map((p) => [p.id, p.display_name]));
      financeLines = financeNoticeLines(((sent ?? []) as Array<{ recipient_profile_id: string | null; recipient_email: string | null; delivery_status: string; result_code: string | null; sent_at: string | null; created_at: string }>)
        .filter((r) => r.recipient_profile_id && finance.has(r.recipient_profile_id))
        .map((r): FinanceNotice => ({ name: finance.get(r.recipient_profile_id as string) ?? null, email: r.recipient_email, delivery_status: r.delivery_status, result_code: r.result_code, sent_at: r.sent_at, created_at: r.created_at })), when);
      if (financeLines.length === 0) financeLines = ["Finance has not been told yet"];
    } catch { financeLines = []; }
  }
  const actualLines = ((costsResult.data ?? []) as Array<{ cost_phase: string | null; cost_type: string; description: string; quantity: number; unit: string; unit_rate: number; amount: number }>).filter((c) => c.cost_phase === "actual");
  const actualTotal = actualLines.reduce((s, c) => s + Number(c.amount), 0);
  const finalCost = finalCostResult.data as { final_contractor_amount: number | null; variation_order: boolean | null; variation_justification: string | null } | null;
  const vendorName = (vendorResult.data as { name?: string } | null)?.name ?? null;
  const facilityName = (facilityResult.data as { name?: string } | null)?.name ?? o.site;
  const followUpOrders = (followUps.data ?? []) as Array<{ id: string; work_order_number: string | null; title: string; status: string }>;
  const leadName = o.assigned_technician_id ? who(o.assigned_technician_id, o.assigned_to ?? "—") : vendorName ?? o.assigned_to ?? "—";
  const costText = o.in_house_work ? (actualTotal > 0 ? `${sgd(actualTotal)} (parts and materials)` : "No cost — in-house work") : finalCost?.final_contractor_amount != null ? sgd(Number(finalCost.final_contractor_amount)) : actualTotal > 0 ? sgd(actualTotal) : "Not recorded";
  const timeline = events.map((e) => ({ e, label: eventLabel(e) })).filter((x): x is { e: ReportEvent; label: string } => Boolean(x.label));
  const tone = outcome.tone === "good" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : outcome.tone === "attention" ? "border-amber-400 bg-amber-50 text-amber-950" : "border-slate-300 bg-slate-50 text-slate-800";
  let itemNo = 0;

  return (
    <main className="mx-auto max-w-4xl space-y-6 bg-white px-4 py-6 print:max-w-none print:space-y-4 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/work-orders/${id}`} className="text-sm font-medium text-blue-700 hover:underline">← Back to the Work Order</Link>
        <PrintButton label="Print or save as PDF" />
      </div>

      <header className="rounded-xl bg-slate-950 p-6 text-white print:rounded-none">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-300">FMWorks · Job Completion Report</p>
        <h1 className="mt-2 text-2xl font-black leading-tight">{o.title}</h1>
        <p className="mt-2 text-sm text-slate-300">{o.work_order_number ?? "Work Order"} · {facilityName ?? "—"} · {o.location ?? "—"}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
          <span className="rounded-full bg-white px-3 py-1 text-slate-900">{statusWord(o.status)}</span>
          {o.in_house_work && <span className="rounded-full bg-teal-600 px-3 py-1">In-house</span>}
          {o.emergency_work && <span className="rounded-full bg-red-600 px-3 py-1">Emergency</span>}
          {o.priority && <span className="rounded-full border border-slate-500 px-3 py-1 capitalize">{o.priority} priority</span>}
        </div>
      </header>

      <p role="status" className={`rounded-lg border-2 p-4 text-base font-bold ${tone}`}>{outcome.text}{outstanding.length > 0 && <span className="mt-1 block text-sm font-semibold">Not finished yet: {outstanding.join("; ")}.</span>}</p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Work done" value={workEnd ? day(workEnd) : "—"} sub={o.due_date ? `Due ${day(o.due_date)}` : undefined} />
        <Kpi label="Time on the job" value={durationText(workStart, workEnd) ?? "—"} sub={o.actual_labour_hours != null ? `${o.actual_labour_hours} labour hours` : undefined} />
        <Kpi label="Checklist" value={summary.total ? `${summary.ok} of ${summary.total} OK` : "None"} sub={summary.total ? `${summary.notOk} Not OK · ${summary.outOfRange} out of range` : undefined} />
        <Kpi label="Cost" value={costText} />
      </div>

      <Section n={1} title="The job">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Field label="Equipment" value={o.asset ? `${o.asset.asset_tag} · ${o.asset.name}` : "—"} />
          <Field label="Criticality" value={o.asset?.criticality ?? "—"} />
          <Field label="Location" value={`${o.location ?? "—"}${markupResult.data?.length ? " (marked on the layout)" : ""}`} />
          <Field label="Type of work" value={o.source === "preventive" ? "Planned maintenance" : o.source ? o.source.replaceAll("_", " ") : "—"} />
          <Field label="Plan reference" value={o.source_reference ?? "—"} />
          <Field label="Due" value={day(o.due_date)} />
        </dl>
        {o.description && <p className="mt-3 text-sm text-slate-700"><span className="font-semibold">Reason the work is needed: </span>{o.description}</p>}
      </Section>

      <Section n={2} title="People">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Field label={o.assigned_vendor_id ? "Contractor" : "Lead Technician (did the work)"} value={leadName} />
          <Field label={reviewEndorsed ? "Checking Technician (checked and endorsed)" : "Checking Technician (not yet endorsed)"} value={checkerName ?? "Not named yet"} />
          <Field label="Supervisor on duty during the work" value={duty?.supervisor?.name ? `${duty.supervisor.name}${duty.shift ? ` (${duty.shift} shift${duty.crew ? `, crew ${duty.crew}` : ""})` : ""}` : "Not on the Duty roster"} />
          <Field label="Raised by" value={who(o.requested_by, byWhom(raisedEvent))} />
          <Field label="Approved to proceed by" value={approvedEvent ? `${byWhom(approvedEvent)}, ${when(approvedEvent.created_at)}` : "—"} />
          <Field label="Approved as Completed by" value={reviewedEvent ? `${byWhom(reviewedEvent)}, ${when(reviewedEvent.created_at)}` : "Not yet"} />
        </dl>
        {(takeOvers.length > 0 || handovers.length > 0) && <ul className="mt-3 space-y-1 text-sm text-slate-700">
          {takeOvers.map((e, i) => <li key={`t${i}`}>• {when(e.created_at)}: taken over by {byWhom(e)} (duty Technician).</li>)}
          {handovers.map((h, i) => <li key={`h${i}`}>• {when(h.handed_at)}: handed over from {who(h.from_id)} to {who(h.to_id)}{h.kind === "automatic" ? " at the shift change" : ""}{h.note ? ` — ${h.note}` : ""}.</li>)}
        </ul>}
      </Section>

      <Section n={3} title="Times">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Field label="Work started on site" value={when(workStart)} />
          <Field label="Work ended" value={when(workEnd)} />
          <Field label="Duration · labour hours" value={`${durationText(workStart, workEnd) ?? "—"} · ${o.actual_labour_hours ?? "—"} h`} />
          <Field label="Raised" value={when(o.created_at)} />
          <Field label="Physical Completion submitted" value={when(submittedEvent?.created_at ?? o.completed_at)} />
          <Field label={o.status === "closed" ? "Closed" : "Approved as Completed"} value={when(o.status === "closed" ? closedEvent?.created_at ?? o.closed_at : reviewedEvent?.created_at ?? o.reviewed_at)} />
        </dl>
      </Section>

      <Section n={4} title="Work done">
        <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{o.completion_notes?.trim() || "No work statement recorded."}</p>
        {o.internal_notes?.trim() && <p className="mt-2 text-sm text-slate-700"><span className="font-semibold">Notes: </span>{o.internal_notes}</p>}
      </Section>

      <Section n={5} title="Job checklist results">
        {checklist.items.length === 0 ? <p className="text-sm text-slate-600">This job had no checklist.</p> : <table className="w-full border-collapse text-sm">
          <thead><tr className="bg-slate-100 text-left text-xs uppercase text-slate-600"><th className="p-2">#</th><th className="p-2">Check</th><th className="p-2">Reading</th><th className="p-2">Normal</th><th className="p-2">Result</th></tr></thead>
          <tbody>{sections(checklist.items).map((section) => [
            section.title ? <tr key={`s-${section.title}`}><td colSpan={5} className="bg-slate-50 p-2 text-xs font-bold uppercase text-slate-700">{section.title}</td></tr> : null,
            ...section.items.map((item) => {
              const r = results.get(item.id); itemNo++;
              const out = r?.reading != null && outOfRange(item, r.reading);
              return <tr key={item.id} className="border-b border-slate-100 align-top">
                <td className="p-2 text-slate-500">{itemNo}</td>
                <td className="p-2">{item.label}{r?.note && <span className="block text-xs text-slate-600">Note: {r.note}</span>}</td>
                <td className={`p-2 font-semibold ${out ? "text-amber-800" : ""}`}>{r?.reading != null ? `${r.reading}${item.reading_unit ? ` ${item.reading_unit}` : ""}` : "—"}</td>
                <td className="p-2 text-slate-600">{normalText(item) ?? "—"}</td>
                <td className="p-2 font-bold">{!r ? <span className="text-slate-400">Not recorded</span> : r.ok && !out ? <span className="text-emerald-700">OK</span> : <span className="text-amber-800">{r.ok ? "OK (out of range)" : "Not OK"}</span>}</td>
              </tr>;
            }),
          ])}</tbody>
        </table>}
      </Section>

      <Section n={6} title="Evidence">
        {evidence.length === 0 ? <p className="text-sm text-slate-600">No photos or documents.</p> : <>
          {pictures.size > 0 && <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{images.filter((e) => pictures.has(e.id)).map((e) =>
            // eslint-disable-next-line @next/next/no-img-element
            <figure key={e.id} className="break-inside-avoid"><img src={pictures.get(e.id)} alt={e.description ?? e.original_filename} className="h-28 w-full rounded border object-cover" /><figcaption className="mt-0.5 text-xs text-slate-600 capitalize">{e.category ?? "photo"} · {day(e.uploaded_at)}</figcaption></figure>)}</div>}
          <ul className="mt-3 space-y-1 text-sm">{evidence.map((e) => <li key={e.id}>• <span className="font-semibold capitalize">{e.category ?? "file"}</span>: {e.original_filename} — {who(e.uploaded_by, "recorded user")}, {when(e.uploaded_at)}</li>)}</ul>
        </>}
      </Section>

      <Section n={7} title="Sign-offs">
        {endorsements.length === 0 ? <p className="rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-sm font-semibold text-amber-950" data-testid="report-not-endorsed">Not yet endorsed. {o.status === "completed" ? `Waiting for the Checking Technician${checkerName ? `, ${checkerName}` : " (not named yet)"}, to check and endorse it; then the Approver approves it as Completed.` : "The Checking Technician endorses after the work is submitted."}</p> : endorsements.map((e, i) => <div key={i} className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
          <p className="font-bold text-emerald-900">Endorsed by {who(e.endorsed_by)} (Checking Technician) · {when(e.endorsed_at)}</p>
          <p className="mt-1 text-slate-800">“{e.statement}”</p>
          {(e.checklist?.checks ?? []).length > 0 && <ul className="mt-1 text-slate-700">{(e.checklist?.checks ?? []).map((c) => <li key={c}>✓ {CHECK_SHORT[c] ?? c.replaceAll("_", " ")}</li>)}</ul>}
        </div>)}
        {reviewedEvent && <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
          <p className="font-bold text-blue-900">Approved as Completed by {byWhom(reviewedEvent)} · {when(reviewedEvent.created_at)}</p>
          {plainNote(reviewedEvent.note) && <p className="mt-1 text-slate-800">“{plainNote(reviewedEvent.note)}”</p>}
        </div>}
      </Section>

      <Section n={8} title="Cost">
        <p className="text-sm font-semibold text-slate-900">{costText}</p>
        {!o.in_house_work && finalCost?.variation_order && <p className="mt-1 text-sm text-slate-700">Variation order: {finalCost.variation_justification ?? "—"}</p>}
        {financeLines.length > 0 && <p className="mt-1 text-sm text-slate-700" data-testid="report-finance-notified"><span className="font-semibold">Finance notified:</span> {financeLines.join("; ")}</p>}
        {actualLines.length > 0 && <table className="mt-2 w-full text-sm"><tbody>{actualLines.map((c, i) => <tr key={i} className="border-b border-slate-100"><td className="py-1">{c.description}</td><td className="py-1 text-slate-600">{c.quantity} {c.unit} × {sgd(Number(c.unit_rate))}</td><td className="py-1 text-right font-semibold">{sgd(Number(c.amount))}</td></tr>)}</tbody></table>}
      </Section>

      <Section n={9} title="Follow-up">
        <p className="text-sm text-slate-800"><span className="font-semibold">Recommended action (by the Technician): </span>{o.recommended_action?.trim() || "None recorded."}</p>
        {outstanding.length > 0 && <div className="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-950" data-testid="report-outstanding"><p className="font-bold">Still to be done on this Work Order:</p><ol className="mt-1 list-decimal pl-5">{outstanding.map((item) => <li key={item}>{item}</li>)}</ol></div>}
        {followUpOrders.length > 0 && <ul className="mt-2 space-y-1 text-sm">{followUpOrders.map((f) => <li key={f.id}>• <Link href={`/work-orders/${f.id}`} className="font-semibold text-blue-800 underline print:no-underline">{f.work_order_number ?? "Draft"}</Link> {f.title} — {statusWord(f.status)}</li>)}</ul>}
      </Section>

      <Section n={10} title="History">
        <ol className="space-y-1 text-sm">{timeline.map(({ e, label }, i) => <li key={i} className="grid grid-cols-[10rem_1fr] gap-2"><span className="text-slate-500">{when(e.created_at)}</span><span><span className="font-semibold">{label}</span> — {byWhom(e)}</span></li>)}</ol>
      </Section>

      <footer className="border-t border-slate-200 pt-3 text-xs text-slate-500">Prepared by FMWorks on {when(new Date().toISOString())} for {who(identity.userId, "the viewer")}. Taken from the Work Order record; photos and documents are kept with the Work Order.</footer>
    </main>
  );
}
