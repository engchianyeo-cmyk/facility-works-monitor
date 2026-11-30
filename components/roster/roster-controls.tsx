"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string };

async function post(url: string, body: unknown): Promise<{ ok: boolean; text: string; data: Record<string, unknown> }> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, text: String(data.error ?? ""), data };
}

/** M41: switch a facility's roster between Automatic and Manual. */
export function RosterMode({ facilityId, mode, hasCrews }: { facilityId: string; mode: "automatic" | "manual" | null; hasCrews: boolean }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const target = mode === "manual" ? "automatic" : "manual";
  async function change() {
    setBusy(true); setNote(null);
    const r = await post("/api/roster/mode", { facility_id: facilityId, mode: target, reason });
    setBusy(false);
    if (!r.ok) { setNote({ ok: false, text: r.text || "Not changed." }); return; }
    setNote({ ok: true, text: target === "manual" ? `Manual now. ${Number(r.data.shifts ?? 0)} coming shifts were copied from the automatic roster for you to change.` : "Automatic now. FMWorks makes the roster from the next shift." });
    setReason(""); router.refresh();
  }
  return (
    <section aria-label="Roster mode" className="rounded-xl border border-slate-200 bg-white p-4" data-testid="roster-mode">
      <h2 className="text-lg font-black">Roster: {mode === "manual" ? "Manual (assigned by hand)" : mode === "automatic" ? "Automatic (made by FMWorks)" : "not started"}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {mode === "manual"
          ? "You assign the Supervisor and Technicians of each shift (Change, in the week below). Shifts not yet assigned are marked in red. Switch back to Automatic and FMWorks takes over from the next shift."
          : mode === "automatic"
            ? "FMWorks makes every shift from the crews. You can still change a single shift (Change, in the week below), or switch to Manual and assign the shifts yourself; the next eight weeks are copied for you as a start."
            : "Either set up the crews below and FMWorks makes the roster (Automatic), or roster this facility by hand (Manual) — for example while it has fewer than four Supervisors."}
      </p>
      {(target === "manual" || hasCrews) && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-bold">Reason *<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={target === "manual" ? "e.g. I will plan the shifts myself" : "e.g. back to the normal crews"} className="mt-1 block min-h-11 w-72 max-w-full rounded-lg border p-2" /></label>
          <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void change()} className="min-h-11 rounded-lg border-2 border-blue-700 px-4 font-black text-blue-800 disabled:opacity-50">
            {busy ? "Changing…" : target === "manual" ? (mode ? "Stop automatic roster — assign shifts myself" : "Roster this facility by hand") : "Let FMWorks make the roster (Automatic)"}
          </button>
        </div>
      )}
      {note && <p role="status" className={`mt-3 rounded p-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>{note.text}</p>}
    </section>
  );
}

/** M41: change one shift by hand — Supervisor and one or two Technicians — or clear it. */
export function ShiftEditor({ facilityId, date, kind, label, supervisors, technicians, current, byHand, mode }: {
  facilityId: string; date: string; kind: "day" | "night"; label: string; supervisors: Person[]; technicians: Person[];
  current: { supervisor: string | null; technicians: string[] }; byHand: boolean; mode: "automatic" | "manual";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sup, setSup] = useState(current.supervisor ?? "");
  const [t1, setT1] = useState(current.technicians[0] ?? "");
  const [t2, setT2] = useState(current.technicians[1] ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(clear: boolean) {
    setBusy(true); setError("");
    const r = await post("/api/roster/shift", clear
      ? { facility_id: facilityId, date, kind, supervisor_id: null, technicians: [], reason }
      : { facility_id: facilityId, date, kind, supervisor_id: sup, technicians: [t1, t2].filter(Boolean), reason });
    setBusy(false);
    if (!r.ok) { setError(r.text || "Not saved."); return; }
    setOpen(false); setReason(""); router.refresh();
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-1 min-h-9 rounded border px-2 text-xs font-bold text-blue-800 print:hidden" aria-label={`Change ${label}`}>Change</button>;
  const select = "mt-1 block min-h-11 w-full rounded border p-1 text-sm";
  return (
    <div className="mt-2 space-y-2 rounded-lg border-2 border-blue-300 bg-blue-50 p-2 print:hidden" role="group" aria-label={`Change ${label}`}>
      <p className="text-xs font-black">{label}</p>
      <label className="block text-xs font-bold">Supervisor<select value={sup} onChange={(e) => setSup(e.target.value)} className={select}><option value="">Choose…</option>{supervisors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block text-xs font-bold">Technician<select value={t1} onChange={(e) => setT1(e.target.value)} className={select}><option value="">Choose…</option>{technicians.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block text-xs font-bold">Second Technician<select value={t2} onChange={(e) => setT2(e.target.value)} className={select}><option value="">None</option>{technicians.filter((p) => p.id !== t1).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block text-xs font-bold">Reason *<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. swap for training" className={select} /></label>
      {error && <p role="alert" className="rounded bg-red-50 p-1 text-xs text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !sup || !t1 || reason.trim().length < 3} onClick={() => void save(false)} className="min-h-9 rounded bg-blue-700 px-3 text-xs font-black text-white disabled:opacity-50">Save shift</button>
        {byHand && <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void save(true)} className="min-h-9 rounded border px-3 text-xs font-bold disabled:opacity-50">{mode === "automatic" ? "Back to the automatic crew" : "Clear this shift"}</button>}
        <button type="button" onClick={() => setOpen(false)} className="min-h-9 rounded px-3 text-xs font-bold text-slate-600">Cancel</button>
      </div>
    </div>
  );
}
