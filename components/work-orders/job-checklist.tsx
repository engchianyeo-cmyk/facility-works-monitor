"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { normalText, outOfRange, sections, type ChecklistItem, type ChecklistResult } from "@/lib/job-checklist";

const when = (at: string) => new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });

/**
 * M44 (owner, 1 Dec 2026): the job checklist of a planned maintenance Work Order (e.g. the annual transformer service).
 * Each item is recorded OK or Not OK, with its reading where there is one; Not OK needs a note. Physical completion
 * waits until every item is recorded.
 */
export default function JobChecklist({ workOrderId, items, results, canRecord, names }: {
  workOrderId: string; items: ChecklistItem[]; results: ChecklistResult[]; canRecord: boolean; names: Record<string, string>;
}) {
  const byItem = new Map(results.map((r) => [r.item_id, r]));
  const done = items.filter((i) => byItem.has(i.id)).length;
  const notOk = results.filter((r) => !r.ok && items.some((i) => i.id === r.item_id)).length;
  return (
    <section id="job-checklist" className="scroll-mt-24 rounded-xl border-2 border-teal-300 bg-white p-5 shadow-sm" aria-labelledby="job-checklist-title" data-testid="job-checklist">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="job-checklist-title" className="text-lg font-black text-teal-950">Job checklist</h2>
        <span className={`rounded-full px-3 py-1 text-sm font-black ${done === items.length ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
          {done} of {items.length} recorded{notOk ? ` · ${notOk} Not OK` : ""}
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Work through each item: type the reading (if asked), then press OK or Not OK. That button saves the item and its reading; there is no other Save button. Compare each reading with its Normal range. Not OK needs a note
        {canRecord ? " — raise a separate Work Order for anything that needs more work." : "."} Physical completion can be submitted once every item is recorded.
      </p>
      {canRecord && done < items.length && (
        <button type="button" data-testid="checklist-next"
          onClick={() => { const next = items.find((i) => !byItem.has(i.id)); if (next) document.getElementById(`checklist-item-${next.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}
          className="mr-2 mt-2 inline-flex min-h-11 items-center rounded-lg bg-amber-500 px-4 text-sm font-black text-amber-950 hover:bg-amber-400">
          Go to the next item not yet recorded ({items.length - done} left)
        </button>
      )}
      <a href={`/work-orders/${workOrderId}/checklist`} className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg border border-teal-600 bg-white px-4 text-sm font-bold text-teal-800 hover:bg-teal-50" data-testid="checklist-form-link">
        <span aria-hidden>🖨</span> Checklist form to print and fill in on site
      </a>
      {sections(items).map((section) => (
        <div key={section.title} className="mt-4">
          <h3 className="text-sm font-black uppercase tracking-wide text-teal-800">{section.title}</h3>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {section.items.map((item) => <Row key={item.id} workOrderId={workOrderId} item={item} result={byItem.get(item.id) ?? null} canRecord={canRecord} names={names} />)}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Row({ workOrderId, item, result, canRecord, names }: { workOrderId: string; item: ChecklistItem; result: ChecklistResult | null; canRecord: boolean; names: Record<string, string> }) {
  const router = useRouter();
  const [reading, setReading] = useState(result?.reading != null ? String(result.reading) : "");
  const [note, setNote] = useState(result?.note ?? "");
  const [askNote, setAskNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const normal = normalText(item);
  const value = reading.trim() === "" ? null : Number(reading);
  const outside = outOfRange(item, value);

  async function save(ok: boolean) {
    if (!ok && note.trim().length < 3) { setAskNote(true); setError("Say what is wrong, then press Not OK again."); return; }
    if (item.reading_unit && value === null) { setError("Enter the reading first."); return; }
    setBusy(true); setError("");
    const response = await fetch(`/api/work-orders/${workOrderId}/checklist`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ item_id: item.id, ok, reading: value, note: note.trim() || null }),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(data.error ?? "Not saved."); return; }
    setAskNote(false); router.refresh();
  }

  return (
    <li id={`checklist-item-${item.id}`} className={`scroll-mt-24 p-3 ${result ? (result.ok ? "bg-emerald-50/60" : "bg-red-50") : ""}`} data-testid="job-checklist-item">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-bold text-slate-900">{item.label}{!result && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-black text-amber-900">Not yet recorded</span>}</p>
          {normal && <p className="text-xs font-semibold text-slate-600">Normal: {normal}</p>}
          {item.guide && <p className="text-xs text-slate-500">{item.guide}</p>}
        </div>
        {result && (
          <p className={`text-xs font-black ${result.ok ? "text-emerald-800" : "text-red-800"}`}>
            {result.ok ? "OK" : "Not OK"}{result.reading != null ? ` · ${result.reading}${item.reading_unit ? ` ${item.reading_unit}` : ""}` : ""}
            <span className="block font-semibold text-slate-500">{names[result.recorded_by] ?? "Recorded"} · {when(result.recorded_at)}</span>
          </p>
        )}
      </div>
      {result?.note && <p className="mt-1 text-sm text-slate-700">Note: {result.note}</p>}
      {canRecord && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {item.reading_unit && (
            <label className="text-xs font-bold text-slate-700">Reading ({item.reading_unit})
              <input inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)}
                className={`mt-1 block min-h-11 w-32 rounded-lg border px-2 text-sm ${outside ? "border-amber-500 bg-amber-50" : value !== null ? "border-emerald-500 bg-emerald-50" : "border-slate-300"}`} />
            </label>
          )}
          <button type="button" disabled={busy} onClick={() => void save(true)} className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-black text-white disabled:opacity-50">OK</button>
          <button type="button" disabled={busy} onClick={() => (askNote || note.trim().length >= 3 ? void save(false) : (setAskNote(true), setError("Say what is wrong, then press Not OK again.")))}
            className="min-h-11 rounded-lg border-2 border-red-600 bg-white px-4 text-sm font-black text-red-700 disabled:opacity-50">Not OK</button>
          {(askNote || outside || result?.note) && (
            <label className="w-full text-xs font-bold text-slate-700">Note{askNote ? " (what is wrong)" : outside ? " (reading outside the Normal range — say why)" : ""}
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" />
            </label>
          )}
        </div>
      )}
      {canRecord && value !== null && (!result || result.reading == null || Number(result.reading) !== value) && (
        <p className="mt-1 text-xs font-bold text-blue-800">Not saved yet: press OK or Not OK to save this reading.</p>
      )}
      {outside && canRecord && <p className="mt-1 text-xs font-bold text-amber-800">Outside the Normal range: check again; if it is real, press Not OK with a note and raise a Work Order.</p>}
      {error && <p className="mt-1 text-xs font-bold text-red-700" role="alert">{error}</p>}
    </li>
  );
}
