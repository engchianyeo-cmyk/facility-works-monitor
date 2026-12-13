import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hhmm, rangeText, roundProgress } from "@/lib/daily-round";
import PrintButton from "@/components/print-button";
import { loadChecklist, loadDailyResults, loadRecord, loadRoundSettings, loadWeekly, memberFacilities, recentRecords, type RoundRecord } from "@/lib/daily-round-data";
import RoundChecklist from "@/components/daily-round/round-checklist";
import WeeklyChecklist from "@/components/daily-round/weekly-checklist";
import StartRound from "@/components/daily-round/start-round";

export const dynamic = "force-dynamic";
type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const dayLabel = (date: string) => new Date(`${date}T00:00:00+08:00`).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
const timeLabel = (at: string) => new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });
function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00+08:00`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}

/**
 * M36 (owner D-67 D-G): today's Daily round, ticked off item by item.
 * M42 (owner, 30 Nov 2026): the round and this week's weekly checks are checklists kept as their own records (DR-…, WC-…),
 * not Work Orders; a fault found is reported from inside the checklist as a separate Draft Work Order.
 */
export default async function DailyRoundPage({ searchParams }: { searchParams: Search }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/daily-round");
  const params = await searchParams;
  const supabase = await createClient();
  const facilities = await memberFacilities(supabase);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(new Date());
  const facility = facilities.find((f) => f.id === first(params.facility)) ?? facilities[0];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(first(params.date)) ? first(params.date) : today;
  if (!facility) return <main className="mx-auto max-w-4xl px-4 py-8"><h1 className="text-3xl font-black">Daily round</h1><p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">You are not on the staff of a facility yet.</p></main>;
  const week = mondayOf(date);
  // UAT 1 Dec 2026 (owner): the weekly checks have their own tab, so the Facility Manager can review a week (any week).
  const tab = first(params.tab) === "weekly" ? "weekly" : "daily";
  const shiftWeek = (days: number) => { const d = new Date(`${week}T12:00:00+08:00`); d.setUTCDate(d.getUTCDate() + days); return d.toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" }); };
  const tabHref = (t: string, d = date) => `/daily-round?facility=${facility.id}&tab=${t}${d !== today ? `&date=${d}` : ""}`;
  const [settings, checks, record, weeklyRecord, history, { data: people }, { data: editor }] = await Promise.all([
    loadRoundSettings(supabase, facility.id),
    loadChecklist(supabase, facility.id),
    loadRecord(supabase, facility.id, "daily", date),
    loadRecord(supabase, facility.id, "weekly", week),
    recentRecords(supabase, facility.id),
    supabase.rpc("work_order_people_directory"),
    supabase.rpc("daily_round_editor", { p_facility_id: facility.id }),
  ]);
  const [results, weekly, { data: recorder }, { data: weeklyRecorder }] = await Promise.all([
    record ? loadDailyResults(supabase, record.id) : Promise.resolve([]),
    loadWeekly(supabase, facility.id, week, weeklyRecord?.id ?? null),
    record ? supabase.rpc("round_recorder", { p_record_id: record.id }) : Promise.resolve({ data: false }),
    weeklyRecord ? supabase.rpc("round_recorder", { p_record_id: weeklyRecord.id }) : Promise.resolve({ data: false }),
  ]);
  const names = new Map(((people ?? []) as Array<{ id: string; display_name: string }>).map((p) => [p.id, p.display_name]));
  const name = (id: string | null | undefined) => (!id ? "Not assigned" : id === identity.userId ? "You" : names.get(id) ?? "Assigned Technician");
  const progress = roundProgress(checks, results);
  const closed = record?.status !== "open";
  const late = Boolean(record && record.status === "open" && new Date(record.due_at).getTime() < Date.now());
  const statusChip = (r: RoundRecord) => r.status === "completed" ? `Completed ${r.completed_at ? timeLabel(r.completed_at) : ""} by ${name(r.completed_by)}` : r.status === "cancelled" ? "Cancelled" : new Date(r.due_at).getTime() < Date.now() ? "Late" : "Open";
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <p className="text-xs font-black uppercase tracking-widest text-blue-700">Maintenance</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="mt-1 text-3xl font-black text-slate-950">Daily round and weekly checks</h1>
        <div className="flex flex-wrap gap-2">{/* Owner, 13 Dec 2026 (F2-83): every Not OK in one list. */}<Link href={`/not-ok?facility=${facility.id}`} data-testid="not-ok-link" className="min-h-11 rounded-lg border border-amber-400 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900 print:hidden">Not OK list</Link>{tab === "daily" && checks.length > 0 && <PrintButton label="Print checklist (paper form)" />}
        {editor === true && <Link href={`/daily-round/setup?facility=${facility.id}`} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold print:hidden">Set up the round and checklist</Link>}</div>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-slate-600 print:hidden">Routine checks, kept as a record when completed. Record each item as you go; it is saved straight away. Anything Not OK can be reported as a fault right under the item (a separate Work Order) — then carry on.</p>
      {facilities.length > 1 && <nav aria-label="Facilities" className="print:hidden mt-4 flex flex-wrap gap-2">{facilities.map((f) => <Link key={f.id} href={`/daily-round?facility=${f.id}`} aria-current={f.id === facility.id ? "page" : undefined} className={`min-h-11 rounded-full px-4 py-2 text-sm font-bold ${f.id === facility.id ? "bg-slate-900 text-white" : "border border-slate-300 bg-white"}`}>{f.name}</Link>)}</nav>}

      <nav aria-label="Checklists" className="mt-5 flex flex-wrap gap-2 border-b border-slate-200 print:hidden">
        <Link href={tabHref("daily")} aria-current={tab === "daily" ? "page" : undefined} className={`min-h-11 rounded-t-lg px-4 py-2 text-sm font-black ${tab === "daily" ? "border border-b-white border-slate-200 bg-white text-blue-800" : "text-slate-600 hover:text-blue-700"}`}>Daily round</Link>
        <Link href={tabHref("weekly")} aria-current={tab === "weekly" ? "page" : undefined} data-testid="weekly-tab" className={`min-h-11 rounded-t-lg px-4 py-2 text-sm font-black ${tab === "weekly" ? "border border-b-white border-slate-200 bg-white text-blue-800" : "text-slate-600 hover:text-blue-700"}`}>Weekly checks</Link>
      </nav>

      {tab === "daily" && <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5" aria-label="Daily round">
        <h2 className="text-lg font-black">Daily round · {facility.name} · {dayLabel(date)}</h2>
        {!settings.enabled && <p className="mt-2 text-sm text-amber-800">The Daily round is not switched on for this facility.</p>}
        {settings.enabled && <p className="mt-1 text-sm text-slate-600">Ready {hhmm(settings.ready)} · due by {hhmm(settings.due)} · done by the duty Technicians{settings.technician_id ? ` (named: ${name(settings.technician_id)})` : ""}</p>}
        {record ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono font-black text-blue-700" data-testid="round-number">{record.number}</span>
            <span className={`rounded-full px-2.5 py-1 font-black ${record.status === "completed" ? "bg-emerald-100 text-emerald-900" : late ? "bg-red-100 text-red-800" : "bg-slate-100"}`}>{statusChip(record)}</span>
            <span>{progress.done} of {progress.total} recorded{progress.faults ? ` · ${progress.faults} Not OK` : ""}</span>
          </div>
        ) : settings.enabled && date === today ? (
          <div className="mt-3 space-y-2 text-sm text-slate-600"><p>Today&apos;s round has not been created yet. The app creates it each morning unless the facility&apos;s planned maintenance is switched Off.</p><StartRound facilityId={facility.id} /></div>
        ) : <p className="mt-3 text-sm text-slate-600">No round on this day.</p>}
        {record && checks.length > 0 && <div className="mt-4 print:hidden"><RoundChecklist recordId={record.id} recordNumber={record.number} checks={checks} results={results} canRecord={recorder === true} closed={closed} /></div>}
        {record && recorder !== true && !closed && <p className="mt-3 text-sm text-slate-600 print:hidden">The facility&apos;s Technicians, Supervisors or managers record the round.</p>}
        <p className="mt-4 text-sm print:hidden"><Link href={tabHref("weekly")} className="font-bold text-blue-700 underline">This week&apos;s weekly checks →</Link></p>
      </section>}

      {tab === "weekly" && <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 print:hidden" aria-label="Weekly checks">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-black">{week === mondayOf(today) ? "This week's checks" : "Weekly checks"} · week of {dayLabel(week)}</h2>
          <div className="flex gap-2 text-sm font-bold"><Link href={tabHref("weekly", shiftWeek(-7))} className="rounded-lg border border-slate-300 px-3 py-2">‹ Previous week</Link>{week !== mondayOf(today) && <Link href={tabHref("weekly", shiftWeek(7))} className="rounded-lg border border-slate-300 px-3 py-2">Next week ›</Link>}</div>
        </div>
        {weekly.tasks.length > 0 && <p className="mt-2 text-sm font-semibold text-slate-800" data-testid="weekly-summary">{weekly.tasks.length} task(s): {weekly.results.filter((r) => r.ok).length} OK · {weekly.results.filter((r) => !r.ok).length} Not OK · {Math.max(0, weekly.tasks.length - weekly.results.length)} not yet checked</p>}
        <p className="mt-1 text-sm text-slate-600">The facility&apos;s weekly maintenance tasks (e.g. run the fire pumps, flush the eyewash). OK needs nothing more; Not OK asks what is wrong and offers Report this fault.</p>
        {weeklyRecord ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="font-mono font-black text-blue-700">{weeklyRecord.number}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 font-black">{statusChip(weeklyRecord)}</span></div>
            <div className="mt-3"><WeeklyChecklist recordId={weeklyRecord.id} recordNumber={weeklyRecord.number} tasks={weekly.tasks} results={weekly.results} canRecord={weeklyRecorder === true} closed={weeklyRecord.status !== "open"} /></div>
          </>
        ) : weekly.tasks.length > 0 && week === mondayOf(today) ? (
          <div className="mt-3 space-y-2 text-sm text-slate-600"><p>{weekly.tasks.length} weekly task(s) this week; the checklist has not been created yet.</p><StartRound facilityId={facility.id} kind="weekly" /></div>
        ) : <p className="mt-3 text-sm text-slate-600">No weekly tasks this week.</p>}
      </section>}

      {tab === "daily" && checks.length > 0 && <PaperForm checks={checks} />}

      <section className="mt-8 print:hidden">
        <h2 className="text-lg font-black">{tab === "weekly" ? "Past weekly checks" : "Past daily rounds"}</h2>
        {history.filter((h) => h.kind === tab).length === 0 ? <p className="mt-2 text-sm text-slate-600">No checks yet.</p> : (
          <ul className="mt-2 divide-y rounded-xl border border-slate-200 bg-white">
            {history.filter((h) => h.kind === tab).map((h) => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><Link href={tabHref(h.kind, h.period_start)} className="font-mono font-bold text-blue-700 underline">{h.number}</Link><span>{h.kind === "daily" ? "Daily round" : "Weekly checks"} · {dayLabel(h.period_start)}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-black">{statusChip(h)}</span></li>)}
          </ul>
        )}
      </section>
    </main>
  );
}

/** Owner, 30 Nov 2026: the day's checklist as a paper form (printed only), with each Normal range and space to write. */
function PaperForm({ checks }: { checks: Awaited<ReturnType<typeof loadChecklist>> }) {
  return (
    <section className="mt-4 hidden print:block" aria-label="Paper form">
      <p className="text-sm">Technician: ______________________ Time started: ________ Time finished: ________ Signature: ______________</p>
      {checks.map((check) => (
        <table key={check.id} className="mt-3 w-full border-collapse break-inside-avoid text-xs">
          <thead>
            <tr><th colSpan={5} className="border border-slate-400 bg-slate-100 p-1 text-left text-sm">{check.title}{check.equipment ? ` · ${check.equipment}` : ""}</th></tr>
            <tr><th className="w-2/5 border border-slate-400 p-1 text-left">Item</th><th className="border border-slate-400 p-1 text-left">Normal</th><th className="w-20 border border-slate-400 p-1">Reading</th><th className="w-16 border border-slate-400 p-1">OK / Not OK</th><th className="w-1/4 border border-slate-400 p-1">Remarks</th></tr>
          </thead>
          <tbody>{check.items.filter((item) => item.active).map((item) => (
            <tr key={item.id}>
              <td className="border border-slate-400 p-1">{item.label}{item.guide ? <span className="block text-[10px] text-slate-600">{item.guide}</span> : null}</td>
              <td className="border border-slate-400 p-1">{rangeText(item) ?? "—"}</td>
              <td className="border border-slate-400 p-1 text-right">{item.unit ?? ""}</td>
              <td className="border border-slate-400 p-1 text-center">☐ OK ☐ Not OK</td>
              <td className="border border-slate-400 p-1" />
            </tr>
          ))}</tbody>
        </table>
      ))}
      <p className="mt-3 text-xs">Enter the results in FMWorks (Daily round) the same day. Anything Not OK is reported as its own Work Order.</p>
    </section>
  );
}
