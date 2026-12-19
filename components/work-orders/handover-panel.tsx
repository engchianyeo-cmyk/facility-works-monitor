"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string; next?: boolean };
type Handover = { id: string; from: string; to: string; note: string | null; kind: string; status: string; handed_at: string; accepted_at: string | null };

const when = (at: string) => new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });

/**
 * M43 (owner, 30 Nov 2026): shift handover. The Lead Technician hands the job to the next duty Technician with a note;
 * the receiver accepts and becomes its Technician. A job that has not started moves to the incoming duty Technician at
 * the shift change (F2-69); a started job stays with its Lead while he is on duty (M63: the duty Technician may take it over when he is not).
 * Every handover is listed here with its time.
 */
export default function HandoverPanel({ workOrderId, canHandOver, offered, technicians, history }: {
  workOrderId: string; canHandOver: boolean; offered: { id: string; from: string; note: string | null } | null; technicians: Person[]; history: Handover[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function post(body: Record<string, unknown>) {
    setBusy(true); setError("");
    const response = await fetch(`/api/work-orders/${workOrderId}/handover`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(data.error ?? "Not saved."); return; }
    setOpen(false); setNote(""); router.refresh();
  }
  if (!canHandOver && !offered && history.length === 0) return null;
  return (
    <section className="rounded-xl border-2 border-indigo-200 bg-indigo-50 p-5 shadow-sm" aria-label="Shift handover" data-testid="handover-panel">
      <h2 className="text-lg font-black text-indigo-950">Shift handover</h2>
      {offered && (
        <div className="mt-2 rounded-lg border-2 border-red-400 bg-white p-3">
          <p className="text-sm font-bold">{offered.from} handed this job to you.</p>
          {offered.note && <p className="mt-1 text-sm">Note: {offered.note}</p>}
          <button type="button" disabled={busy} onClick={() => void post({ action: "accept", handover_id: offered.id })} className="mt-2 min-h-11 rounded-lg bg-red-700 px-4 text-sm font-black text-white">{busy ? "Accepting…" : "Accept the job"}</button>
        </div>
      )}
      {canHandOver && !open && <button type="button" onClick={() => setOpen(true)} className="mt-2 min-h-11 rounded-lg bg-indigo-700 px-4 text-sm font-black text-white">Hand over to the next shift</button>}
      {canHandOver && open && (
        <div className="mt-2 space-y-2 rounded-lg border border-indigo-300 bg-white p-3">
          <label className="block text-sm font-bold">Hand over to
            <select value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2">
              <option value="">The next duty Technician (automatic)</option>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}{t.next ? " · on the next shift" : ""}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">Handover note *<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What is done, what is left, parts on order, any hazard" className="mt-1 w-full rounded-lg border p-2" /></label>
          <div className="flex gap-2">
            <button type="button" disabled={busy || note.trim().length < 3} onClick={() => void post({ to: to || null, note })} className="min-h-11 rounded-lg bg-indigo-700 px-4 text-sm font-black text-white disabled:opacity-50">{busy ? "Handing over…" : "Hand over"}</button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg px-4 text-sm font-bold text-slate-700">Cancel</button>
          </div>
          <p className="text-xs text-slate-600">The job stays yours until the receiver accepts. If it has not started, it goes to the incoming duty Technician at the shift change; once it has started it stays with you while you are on duty; if you are away without handing it over, the Technician on duty can take it over.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-red-800">{error}</p>}
      {history.length > 0 && (
        <ol className="mt-3 space-y-1 text-sm">
          {history.map((h) => (
            <li key={h.id} className="rounded border border-indigo-100 bg-white p-2">
              <span className="font-semibold">{when(h.handed_at)}</span> · {h.from} → {h.to} · {h.kind === "automatic" ? "automatic at the shift change" : h.status === "accepted" ? `accepted ${h.accepted_at ? when(h.accepted_at) : ""}` : h.status === "offered" ? "waiting to be accepted" : "cancelled"}
              {h.note && h.kind !== "automatic" && <span className="block text-slate-700">“{h.note}”</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
