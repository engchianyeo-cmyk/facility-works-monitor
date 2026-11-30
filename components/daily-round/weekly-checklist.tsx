"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import FaultReport from "@/components/daily-round/fault-report";
import type { WeeklyResult, WeeklyTask } from "@/lib/daily-round";

/**
 * M42 (owner, 30 Nov 2026): this week's weekly tasks as a checklist — OK, or Not OK with what is wrong; a Not OK task
 * can be reported as a fault right under it. No Work Order unless something is wrong. Each answer is saved at once.
 */
export default function WeeklyChecklist({ recordId, recordNumber, tasks, results, canRecord, closed }: {
  recordId: string; recordNumber: string; tasks: WeeklyTask[]; results: WeeklyResult[]; canRecord: boolean; closed: boolean;
}) {
  const router = useRouter();
  const byTask = Object.fromEntries(results.map((r) => [r.occurrence_id, r]));
  const [state, setState] = useState<Record<string, { ok: boolean | null; note: string; saved: boolean }>>(
    Object.fromEntries(tasks.map((t) => [t.occurrence_id, { ok: byTask[t.occurrence_id]?.ok ?? null, note: byTask[t.occurrence_id]?.note ?? "", saved: Boolean(byTask[t.occurrence_id]) }])));
  const [faults, setFaults] = useState<Record<string, { id: string; number: string | null }>>(
    Object.fromEntries(results.filter((r) => r.fault_work_order_id).map((r) => [r.occurrence_id, { id: r.fault_work_order_id as string, number: r.fault_number ?? null }])));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  const editable = canRecord && !closed;
  const recorded = tasks.filter((t) => state[t.occurrence_id]?.saved).length;
  const set = (id: string, patch: Partial<{ ok: boolean | null; note: string; saved: boolean }>) => setState((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  async function save(id: string, ok: boolean) {
    const note = state[id]?.note ?? "";
    set(id, { ok }); setBusy(id); setError((e) => ({ ...e, [id]: "" }));
    const response = await fetch("/api/daily-round/weekly", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record_id: recordId, occurrence_id: id, ok, note }) });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy("");
    if (!response.ok) { setError((e) => ({ ...e, [id]: body.error ?? "Not saved." })); set(id, { saved: false }); return; }
    set(id, { saved: true });
  }
  async function complete() {
    setBusy("complete");
    const response = await fetch("/api/daily-round/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record_id: recordId }) });
    const body = (await response.json().catch(() => ({}))) as { error?: string; faults?: number };
    setBusy("");
    setDone(response.ok ? (body.faults ? `Weekly checks completed with ${body.faults} task(s) Not OK.` : "Weekly checks completed. Everything was OK.") : body.error ?? "Not completed.");
    if (response.ok) router.refresh();
  }

  if (tasks.length === 0) return <p className="text-sm text-slate-600">No weekly tasks this week.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-slate-700">{recorded} of {tasks.length} recorded</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {tasks.map((t) => {
          const s = state[t.occurrence_id] ?? { ok: null, note: "", saved: false };
          return (
            <li key={t.occurrence_id} className="grid gap-2 p-4 sm:grid-cols-[1fr_auto] sm:items-start print:break-inside-avoid">
              <div>
                <p className="font-mono text-xs font-black text-blue-700">{t.asset_tag} · due {new Date(`${t.due}T12:00:00+08:00`).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Singapore" })}</p>
                <p className="font-semibold text-slate-900">{t.title}</p>
                <p className="text-sm text-slate-600">{t.asset_name}{t.location ? ` · ${t.location}` : ""}</p>
                {t.scope && <p className="mt-1 text-sm text-slate-700">{t.scope}</p>}
                {s.ok === false && <label className="mt-1 block text-sm">What is wrong *<input value={s.note} disabled={!editable} onChange={(e) => set(t.occurrence_id, { note: e.target.value, saved: false })} className="mt-1 min-h-11 w-full rounded-lg border p-2" /></label>}
                {error[t.occurrence_id] && <p role="alert" className="mt-1 text-sm font-semibold text-red-700">{error[t.occurrence_id]}</p>}
                {s.saved && s.ok === false && (canRecord || faults[t.occurrence_id]) && (
                  <FaultReport recordId={recordId} occurrenceId={t.occurrence_id} reported={faults[t.occurrence_id] ?? null}
                    defaultTitle={`${t.asset_tag} ${t.title}: ${s.note}`.slice(0, 200)}
                    defaultDescription={`Found on ${recordNumber}: ${t.title} (${t.asset_name}${t.location ? `, ${t.location}` : ""}). ${s.note}`}
                    onReported={(wo) => setFaults((f) => ({ ...f, [t.occurrence_id]: wo }))} />
                )}
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button type="button" disabled={!editable || busy === t.occurrence_id} onClick={() => void save(t.occurrence_id, true)} className={`min-h-11 rounded-lg px-4 text-sm font-black ${s.ok === true && s.saved ? "bg-emerald-700 text-white" : "border border-emerald-600 text-emerald-800"} disabled:opacity-60`}>OK</button>
                <button type="button" disabled={!editable || busy === t.occurrence_id} onClick={() => s.ok === false && s.note.trim() ? void save(t.occurrence_id, false) : set(t.occurrence_id, { ok: false, saved: false })} className={`min-h-11 rounded-lg px-4 text-sm font-black ${s.ok === false && s.saved ? "bg-red-700 text-white" : "border border-red-600 text-red-800"} disabled:opacity-60`}>{s.ok === false && !s.saved ? "Save Not OK" : "Not OK"}</button>
                <span className="w-14 text-xs text-slate-500">{busy === t.occurrence_id ? "Saving…" : s.saved ? "Saved" : ""}</span>
              </div>
            </li>
          );
        })}
      </ul>
      {editable && <button type="button" disabled={recorded < tasks.length || busy === "complete"} onClick={() => void complete()} className="min-h-11 rounded-lg bg-blue-700 px-5 font-black text-white disabled:opacity-50 print:hidden">{busy === "complete" ? "Completing…" : recorded < tasks.length ? `Record all tasks to complete (${tasks.length - recorded} left)` : "Complete the weekly checks"}</button>}
      {done && <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm font-semibold">{done}</p>}
    </div>
  );
}
