"use client";

import { useState } from "react";

/**
 * M42 (owner, 30 Nov 2026): report a fault from inside the checklist. A short form opens under the item, already filled
 * in; Save fault creates a Draft Work Order (linked to the check, duty staff copied) and the Technician carries on.
 */
export default function FaultReport({ recordId, itemId, occurrenceId, defaultTitle, defaultDescription, reported, onReported }: {
  recordId: string; itemId?: string; occurrenceId?: string; defaultTitle: string; defaultDescription: string;
  reported: { id: string; number: string | null } | null; onReported: (wo: { id: string; number: string | null }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [description, setDescription] = useState(defaultDescription);
  const [priority, setPriority] = useState("high");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (reported) {
    return <p className="mt-2 rounded-md bg-red-50 p-2 text-sm font-bold text-red-900" data-testid="fault-reported">Fault reported: <a href={`/work-orders/${reported.id}`} target="_blank" rel="noopener" className="underline">{reported.number ?? "Work Order"}</a> (Draft — add a photo and the location star, then submit)</p>;
  }
  async function save() {
    setBusy(true); setError("");
    const response = await fetch("/api/daily-round/fault", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ record_id: recordId, item_id: itemId ?? null, occurrence_id: occurrenceId ?? null, title, description, priority }) });
    const body = (await response.json().catch(() => ({}))) as { error?: string; work_order_id?: string; work_order_number?: string };
    setBusy(false);
    if (!response.ok || !body.work_order_id) { setError(body.error ?? "Not saved."); return; }
    setOpen(false);
    onReported({ id: body.work_order_id, number: body.work_order_number ?? null });
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 min-h-11 rounded-lg bg-red-700 px-4 text-sm font-black text-white print:hidden">⚠ Report this fault</button>;
  return (
    <div className="mt-2 space-y-2 rounded-lg border-2 border-red-300 bg-red-50 p-3 print:hidden" role="group" aria-label="Report this fault">
      <label className="block text-sm font-bold">Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border bg-white p-2" /></label>
      <label className="block text-sm font-bold">What was found<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label className="block text-sm font-bold">Priority
        <select value={priority} onChange={(e) => setPriority(e.target.value)} className="mt-1 block min-h-11 rounded-lg border bg-white p-2">
          <option value="critical">Critical — danger, or a key service stopped</option>
          <option value="high">High — fix within the day</option>
          <option value="medium">Medium — fix within a few days</option>
          <option value="low">Low — can wait</option>
        </select>
      </label>
      <p className="text-xs text-slate-700">Saved as a Draft Work Order for this facility; the duty Supervisor and Technicians are copied. Add a photo and the location star afterwards, then submit it.</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || title.trim().length < 3} onClick={() => void save()} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-black text-white disabled:opacity-50">{busy ? "Saving…" : "Save fault"}</button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg px-4 text-sm font-bold text-slate-700">Not now</button>
      </div>
    </div>
  );
}
