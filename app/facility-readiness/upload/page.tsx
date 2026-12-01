import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { memberFacilities } from "@/lib/daily-round-data";
import { SHEETS, specFor } from "@/lib/sheet-import";
import SheetImport from "@/components/readiness/sheet-import";

export const dynamic = "force-dynamic";
type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** Release 3 part 2 / M46 (owner, agreed 30 Nov 2026): upload sheets for rooms, equipment, maintenance tasks and readings. */
export default async function UploadSheetsPage({ searchParams }: { searchParams: Search }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/facility-readiness/upload");
  const params = await searchParams;
  const supabase = await createClient();
  const facilities = await memberFacilities(supabase);
  const facility = facilities.find((f) => f.id === first(params.facility)) ?? facilities[0];
  const spec = specFor(first(params.kind)) ?? SHEETS[0];
  const href = (facilityId: string, kind: string) => `/facility-readiness/upload?facility=${facilityId}&kind=${kind}`;
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link href={facility ? `/facility-readiness?facility=${facility.id}` : "/facility-readiness"} className="text-sm font-medium text-blue-700 hover:underline">← Facility readiness</Link>
      <h1 className="mt-2 text-3xl font-black text-slate-950">Upload sheets</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Add many rooms, equipment, maintenance tasks or Daily round readings at once from a sheet. Fill in the template in Excel, save it as CSV (File › Save As › CSV UTF-8), choose it here — or copy the cells and paste them. Check first: it shows what would happen and keeps nothing.</p>
      {!facility ? <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">You are not on the staff of a facility yet.</p> : (
        <>
          {facilities.length > 1 && <nav aria-label="Facilities" className="mt-4 flex flex-wrap gap-2">{facilities.map((f) => <Link key={f.id} href={href(f.id, spec.kind)} aria-current={f.id === facility.id ? "page" : undefined} className={`min-h-11 rounded-full border px-4 py-2 text-sm font-bold ${f.id === facility.id ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white"}`}>{f.name}</Link>)}</nav>}
          <nav aria-label="Sheets" className="mt-5 flex flex-wrap gap-2 border-b border-slate-200">
            {SHEETS.map((s) => <Link key={s.kind} href={href(facility.id, s.kind)} aria-current={s.kind === spec.kind ? "page" : undefined} className={`min-h-11 rounded-t-lg px-4 py-2 text-sm font-black ${s.kind === spec.kind ? "border border-b-white border-slate-200 bg-white text-blue-800" : "text-slate-600 hover:text-blue-700"}`}>{s.title}</Link>)}
          </nav>
          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-black">{spec.title} · {facility.name}</h2>
            <div className="mt-3"><SheetImport key={`${facility.id}-${spec.kind}`} facilityId={facility.id} spec={spec} /></div>
          </section>
        </>
      )}
    </main>
  );
}
