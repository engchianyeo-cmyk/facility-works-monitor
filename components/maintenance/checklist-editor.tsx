"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { normalText, sections, type ChecklistItem } from "@/lib/job-checklist";

type Draft = { item_id?: string; section: string; label: string; unit: string; min: string; max: string; guide: string; position: string; active: boolean };
const blank: Draft = { section: "", label: "", unit: "", min: "", max: "", guide: "", position: "", active: true };
const toDraft = (i: ChecklistItem): Draft => ({ item_id: i.id, section: i.section ?? "", label: i.label, unit: i.reading_unit ?? "", min: i.reading_min?.toString() ?? "", max: i.reading_max?.toString() ?? "", guide: i.guide ?? "", position: String(i.position), active: i.active });

/**
 * M44 (owner, 1 Dec 2026): the job checklist of a planned maintenance task. Every Work Order made for the task shows it,
 * and the Technician records each item. The Facility Manager or a Supervisor of the facility keeps it here.
 */
export default function ChecklistEditor({ requirementId, items, canEdit }: { requirementId: string; items: ChecklistItem[]; canEdit: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = items.filter((i) => i.active);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  async function save(d: Draft) {
    setBusy(true); setError("");
    const response = await fetch(`/api/maintenance/requirements/${requirementId}/checklist`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(data.error ?? "Not saved."); return; }
    setDraft(null); router.refresh();
  }

  return (
    <section id="job-checklist" className="scroll-mt-24 rounded-xl border border-teal-200 bg-white p-5" aria-labelledby="checklist-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="checklist-title" className="font-black">Job checklist ({active.length} item{active.length === 1 ? "" : "s"})</h2>
        {canEdit && !draft && <button type="button" onClick={() => setDraft({ ...blank })} className="min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-black text-white">Add an item</button>}
      </div>
      <p className="mt-1 text-sm text-slate-600">Shown on every Work Order made for this task. The Technician records each item OK or Not OK (with the reading where there is one) before submitting physical completion.</p>
      {active.length === 0 && <p className="mt-3 rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">No checklist yet.{canEdit ? " Add the checks, readings and tests the job needs, from the O&M manual." : ""}</p>}
      {sections(active).map((s) => (
        <div key={s.title} className="mt-3">
          <h3 className="text-xs font-black uppercase tracking-wide text-teal-800">{s.title}</h3>
          <ol className="mt-1 space-y-1 text-sm">
            {s.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 rounded border border-slate-100 p-2">
                <span className="min-w-0 flex-1"><strong>{i.label}</strong>{normalText(i) && <span className="text-slate-600"> · Normal: {normalText(i)}</span>}{i.guide && <span className="block text-xs text-slate-500">{i.guide}</span>}</span>
                {canEdit && <span className="flex gap-2">
                  <button type="button" onClick={() => setDraft(toDraft(i))} className="text-xs font-bold text-blue-700 underline">Change</button>
                  <button type="button" disabled={busy} onClick={() => void save({ ...toDraft(i), active: false })} className="text-xs font-bold text-red-700 underline">Remove</button>
                </span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {draft && (
        <form onSubmit={(e) => { e.preventDefault(); void save(draft); }} className="mt-4 grid gap-3 rounded-lg border border-teal-200 bg-teal-50 p-4 sm:grid-cols-2">
          <label className="text-xs font-bold sm:col-span-2">What to check
            <input required value={draft.label} onChange={(e) => set({ label: e.target.value })} maxLength={300} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold">Section (e.g. D. Electrical tests)
            <input value={draft.section} onChange={(e) => set({ section: e.target.value })} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold">Order (number)
            <input inputMode="numeric" value={draft.position} onChange={(e) => set({ position: e.target.value })} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold">Reading unit (leave empty for OK / Not OK only)
            <input value={draft.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="e.g. kV, MΩ, %" className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold">Normal from
              <input inputMode="decimal" value={draft.min} onChange={(e) => set({ min: e.target.value })} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold">Normal up to
              <input inputMode="decimal" value={draft.max} onChange={(e) => set({ max: e.target.value })} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-2 text-sm font-normal" />
            </label>
          </div>
          <label className="text-xs font-bold sm:col-span-2">Guide (how to check, limits from the O&M manual)
            <textarea value={draft.guide} onChange={(e) => set({ guide: e.target.value })} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button disabled={busy} className="min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-black text-white disabled:opacity-50">{busy ? "Saving…" : "Save item"}</button>
            <button type="button" onClick={() => setDraft(null)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold">Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm font-bold text-red-700" role="alert">{error}</p>}
    </section>
  );
}
