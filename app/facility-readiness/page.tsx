import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { memberFacilities } from "@/lib/daily-round-data";
import { loadReadiness } from "@/lib/facility-readiness-data";
import { readinessChecks, readinessSummary, type Light } from "@/lib/facility-readiness";
import AreaToggle from "@/components/readiness/area-toggle";

export const dynamic = "force-dynamic";
type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const LIGHT: Record<Light, { dot: string; box: string; word: string }> = {
  red: { dot: "bg-red-600", box: "border-red-300 bg-red-50", word: "Must fix" },
  amber: { dot: "bg-amber-500", box: "border-amber-300 bg-amber-50", word: "Should fix" },
  green: { dot: "bg-emerald-600", box: "border-emerald-200 bg-white", word: "Ready" },
};
type Area = { id: string; area_code: string; name: string; level: string | null; active: boolean };

/**
 * Release 3 / M45 (owner, agreed 30 Nov 2026): is the facility ready? Red / amber / green checks for staff, rooms,
 * drawings, equipment, tasks, manuals, reading ranges, roster, SLA and the planned maintenance setting, each with where
 * to fix it; and the facility's rooms with the Hide area button.
 */
export default async function FacilityReadinessPage({ searchParams }: { searchParams: Search }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/facility-readiness");
  const params = await searchParams;
  const supabase = await createClient();
  const facilities = await memberFacilities(supabase);
  const facility = facilities.find((f) => f.id === first(params.facility)) ?? facilities[0];
  if (!facility) return <main className="mx-auto max-w-4xl px-4 py-8"><h1 className="text-3xl font-black">Facility readiness</h1><p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">You are not on the staff of a facility yet.</p></main>;
  const [readiness, { data: areaRows }, { data: editor }] = await Promise.all([
    loadReadiness(supabase, facility.id),
    supabase.from("facility_areas").select("id,area_code,name,level,active").eq("facility_id", facility.id).order("area_code"),
    supabase.rpc("facility_area_editor", { p_facility_id: facility.id }),
  ]);
  const canAdminister = identity.role === "administrator" || identity.role === "facility_administrator";
  const checks = readiness ? readinessChecks(readiness, canAdminister) : [];
  const summary = readinessSummary(checks);
  const areas = (areaRows ?? []) as Area[];
  const levels = [...new Set(areas.map((a) => a.level || "No storey given"))];
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <p className="text-xs font-black uppercase tracking-widest text-blue-700">Set-up</p>
      <h1 className="mt-1 text-3xl font-black text-slate-950">Facility readiness</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">What is set up for this facility and what is still missing. Red must be fixed before go-live; amber should be. Each check says where to fix it.</p>
      <p className="mt-2"><Link href={`/facility-readiness/upload?facility=${facility?.id ?? ""}`} className="inline-flex min-h-11 items-center rounded-lg border border-blue-700 bg-white px-4 text-sm font-bold text-blue-800" data-testid="upload-sheets-link">Upload sheets (rooms, equipment, tasks, readings) →</Link></p>
      {facilities.length > 1 && <nav aria-label="Facilities" className="mt-4 flex flex-wrap gap-2">{facilities.map((f) => <Link key={f.id} href={`/facility-readiness?facility=${f.id}`} aria-current={f.id === facility.id ? "page" : undefined} className={`min-h-11 rounded-full border px-4 py-2 text-sm font-bold ${f.id === facility.id ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white"}`}>{f.name}</Link>)}</nav>}
      {!readiness ? <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">Readiness could not be loaded. Please try again.</p> : (
        <>
          <section className={`mt-5 rounded-2xl border-2 p-5 ${summary.red ? "border-red-300 bg-red-50" : summary.amber ? "border-amber-300 bg-amber-50" : "border-emerald-300 bg-emerald-50"}`} data-testid="readiness-summary">
            <h2 className="text-xl font-black">{facility.name}</h2>
            <p className="mt-1 text-lg font-bold">{summary.text}</p>
            <p className="mt-1 text-sm"><span className="font-black text-red-700">{summary.red} red</span> · <span className="font-black text-amber-700">{summary.amber} amber</span> · <span className="font-black text-emerald-700">{summary.green} green</span></p>
          </section>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {checks.map((c) => (
              <li key={c.key} className={`rounded-xl border p-4 ${LIGHT[c.light].box}`} data-testid={`readiness-${c.key}`}>
                <div className="flex items-center gap-2"><span className={`h-3 w-3 shrink-0 rounded-full ${LIGHT[c.light].dot}`} aria-hidden="true" /><h3 className="font-black">{c.title}</h3><span className="ml-auto text-xs font-bold text-slate-600">{LIGHT[c.light].word}</span></div>
                <p className="mt-1 text-sm text-slate-700">{c.detail}</p>
                {c.fix && c.light !== "green" && <Link href={c.fix.href} className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-blue-700 px-3 text-xs font-bold text-white">Fix it: {c.fix.label} →</Link>}
                {c.fix && c.light === "green" && <Link href={c.fix.href} className="mt-2 inline-block text-xs font-bold text-blue-700 underline">{c.fix.label}</Link>}
              </li>
            ))}
          </ul>
        </>
      )}
      <section id="rooms" className="mt-8 scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-black">Rooms ({areas.filter((a) => a.active).length} shown{areas.some((a) => !a.active) ? `, ${areas.filter((a) => !a.active).length} hidden` : ""})</h2>
        <p className="mt-1 text-sm text-slate-600">These are offered as &quot;Area / room&quot; on Work Orders. {editor === true ? "Hide a room that should not be offered (e.g. a general starter area now covered by the drawing rooms); give a reason. Nothing is deleted, and you can show it again." : "The Facility Manager or Facility Administrator can hide a room that should not be offered."}</p>
        {areas.length === 0 ? <p className="mt-3 text-sm text-slate-600">No rooms yet.</p> : levels.map((level) => (
          <details key={level} className="mt-3 rounded-lg border border-slate-200" open={levels.length <= 2}>
            <summary className="cursor-pointer px-3 py-2 font-bold">{level} ({areas.filter((a) => (a.level || "No storey given") === level).length})</summary>
            <ul className="divide-y divide-slate-100">
              {areas.filter((a) => (a.level || "No storey given") === level).map((a) => (
                <li key={a.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${a.active ? "" : "bg-slate-50 text-slate-500"}`}>
                  <span><span className="font-mono font-bold">{a.area_code}</span> {a.name}{!a.active && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-bold">Hidden</span>}</span>
                  {editor === true && <AreaToggle areaId={a.id} active={a.active} name={a.name} />}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </section>
    </main>
  );
}
