"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string };

/** M41: set up a facility's duty roster — the cycle start, a Supervisor per crew (A-D) and the Technicians to pair. */
export default function RosterSetup({ facilityId, supervisors, technicians, current }: {
  facilityId: string; supervisors: Person[]; technicians: Person[];
  current: { start: string; crewSupervisors: string[]; technicians: string[] } | null;
}) {
  const router = useRouter();
  const [start, setStart] = useState(current?.start ?? "");
  const [crew, setCrew] = useState<string[]>(current?.crewSupervisors ?? supervisors.slice(0, 4).map((s) => s.id));
  const [chosen, setChosen] = useState<string[]>(current?.technicians ?? technicians.map((t) => t.id));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function save() {
    setBusy(true); setNote(null);
    const response = await fetch("/api/roster/setup", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ facility_id: facilityId, start, supervisors: crew, technicians: chosen, reason }) });
    const body = await response.json().catch(() => ({})) as { error?: string };
    setBusy(false);
    setNote(response.ok ? { ok: true, text: "Roster saved. The duty list below now follows it." } : { ok: false, text: body.error ?? "Not saved." });
    if (response.ok) { setReason(""); router.refresh(); }
  }
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5" aria-label="Set up the duty roster">
      <h2 className="text-lg font-black">{current ? "Change the roster" : "Set up the roster"}</h2>
      <p className="mt-1 text-sm text-slate-600">Four crews, each a Supervisor and two Technicians; 12-hour shifts (day 07:00–19:00, night 19:00–07:00); each crew works 2 days, 2 nights, then 4 off. The Technicians are paired afresh each month so everyone works with everyone.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-sm font-bold">Cycle starts (crew A&apos;s first day)<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2" /></label>
        {["A", "B", "C", "D"].map((code, index) => (
          <label key={code} className="text-sm font-bold">Crew {code} Supervisor
            <select value={crew[index] ?? ""} onChange={(e) => setCrew((list) => { const next = [...list]; next[index] = e.target.value; return next; })} className="mt-1 block min-h-11 w-full rounded-lg border p-2">
              <option value="">Choose…</option>{supervisors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      <fieldset className="mt-3">
        <legend className="text-sm font-bold">Technicians to pair ({chosen.length}; two per shift needs eight)</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {technicians.map((t) => <label key={t.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={chosen.includes(t.id)} onChange={(e) => setChosen((list) => e.target.checked ? [...list, t.id] : list.filter((x) => x !== t.id))} className="h-5 w-5" />{t.name}</label>)}
        </div>
      </fieldset>
      <label className="mt-3 block text-sm font-bold">Reason *<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. trial roster" className="mt-1 block min-h-11 w-full max-w-md rounded-lg border p-2" /></label>
      {note && <p role="status" className={`mt-3 rounded p-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>{note.text}</p>}
      <button type="button" disabled={busy || !start || reason.trim().length < 3} onClick={() => void save()} className="mt-3 min-h-11 rounded-lg bg-blue-700 px-5 font-black text-white disabled:opacity-50">{busy ? "Saving…" : "Save roster"}</button>
    </section>
  );
}
