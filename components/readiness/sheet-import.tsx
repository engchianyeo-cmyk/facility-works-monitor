"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseSheet, sheetRows, templateCsv, type SheetSpec } from "@/lib/sheet-import";

type Result = { rows: number; added: number; updated: number; skipped: number; failed: number; applied: boolean; results: Array<{ row: number; status: string; message: string | null }> };
const TONE: Record<string, string> = { added: "text-emerald-800", updated: "text-blue-800", skipped: "text-slate-600", failed: "text-red-700" };

/**
 * M46 (owner, Release 3 part 2): upload a sheet — choose a CSV file (Excel: File › Save As › CSV UTF-8) or paste cells
 * copied from Excel. Check shows what would happen and keeps nothing; Import keeps the rows that pass.
 */
export default function SheetImport({ facilityId, spec }: { facilityId: string; spec: SheetSpec }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const parsed = text.trim() ? sheetRows(spec, parseSheet(text)) : null;
  const blocking = parsed ? parsed.problems.some((p) => p.startsWith("Missing column") || p.startsWith("At most") || p.startsWith("The sheet needs")) : true;
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(templateCsv(spec))}`;

  async function readFile(file: File | undefined) {
    setResult(null); setError("");
    if (!file) return;
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) { setError("Choose a .csv file. In Excel: File › Save As › CSV UTF-8 (Comma delimited). Or copy the cells and paste them below."); return; }
    setFileName(file.name); setText(await file.text());
  }

  async function run(apply: boolean) {
    if (!parsed) return;
    setBusy(true); setError(""); setResult(null);
    const response = await fetch("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ facility_id: facilityId, kind: spec.kind, rows: parsed.rows, apply }) });
    const data = (await response.json().catch(() => ({}))) as Result & { error?: string };
    setBusy(false);
    if (!response.ok) { setError(data.error ?? "Not imported."); return; }
    setResult(data);
    if (apply) router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
        <p><strong>Who can import:</strong> {spec.who}. {spec.note}</p>
        <p className="mt-1"><a href={template} download={`fmworks-${spec.kind}-template.csv`} className="font-bold text-blue-700 underline" data-testid="sheet-template">Download the {spec.title.toLowerCase()} template (CSV, opens in Excel)</a></p>
        <details className="mt-1"><summary className="cursor-pointer font-semibold">Columns</summary>
          <ul className="mt-1 list-disc pl-5 text-xs">{spec.columns.map((c) => <li key={c.key}><code>{c.label}</code>{c.required ? " (required)" : ""}{c.help ? ` — ${c.help}` : ""}</li>)}</ul>
        </details>
      </div>
      <label className="block text-sm font-bold">1. Choose the filled-in sheet (CSV)
        <input type="file" accept=".csv,.txt,.tsv,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} className="mt-1 block text-sm" />
      </label>
      <label className="block text-sm font-bold">or paste the cells copied from Excel (with the heading row)
        <textarea value={fileName ? "" : text} onChange={(e) => { setFileName(""); setResult(null); setText(e.target.value); }} rows={4} placeholder={spec.columns.map((c) => c.label).join("\t")} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-mono text-xs font-normal" />
      </label>
      {fileName && <p className="text-sm">File: <strong>{fileName}</strong> · <button type="button" className="text-blue-700 underline" onClick={() => { setFileName(""); setText(""); setResult(null); }}>clear</button></p>}
      {parsed && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm" data-testid="sheet-preview">
          <p className="font-bold">{parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} read.</p>
          {parsed.problems.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-amber-800">{parsed.problems.slice(0, 12).map((p) => <li key={p}>{p}</li>)}</ul>}
          {parsed.rows.length > 0 && (
            <div className="mt-2 overflow-x-auto"><table className="min-w-full text-xs"><thead><tr>{spec.columns.map((c) => <th key={c.key} className="border-b px-2 py-1 text-left">{c.label}</th>)}</tr></thead>
              <tbody>{parsed.rows.slice(0, 8).map((r, i) => <tr key={i}>{spec.columns.map((c) => <td key={c.key} className="border-b px-2 py-1">{r[c.key] ?? ""}</td>)}</tr>)}</tbody></table>
              {parsed.rows.length > 8 && <p className="mt-1 text-xs text-slate-500">…and {parsed.rows.length - 8} more.</p>}
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || blocking} onClick={() => void run(false)} className="min-h-11 rounded-lg border-2 border-blue-700 bg-white px-4 text-sm font-black text-blue-800 disabled:opacity-40">2. Check (nothing is kept)</button>
        <button type="button" disabled={busy || blocking || !result || result.applied} onClick={() => void run(true)} className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-black text-white disabled:opacity-40">3. Import</button>
      </div>
      {!result && parsed && !blocking && <p className="text-xs text-slate-600">Press Check first; Import is offered after the check.</p>}
      {error && <p className="text-sm font-bold text-red-700" role="alert">{error}</p>}
      {result && (
        <div className={`rounded-lg border p-3 text-sm ${result.applied ? "border-emerald-300 bg-emerald-50" : "border-blue-300 bg-blue-50"}`} data-testid="sheet-result">
          <p className="font-black">{result.applied ? "Imported" : "Check only — nothing kept yet"}: {result.added} added{result.updated ? `, ${result.updated} updated` : ""}, {result.skipped} skipped, {result.failed} with a problem.</p>
          <ul className="mt-2 max-h-72 space-y-0.5 overflow-y-auto text-xs">{result.results.map((r) => <li key={r.row} className={TONE[r.status] ?? ""}>Row {r.row}: {r.status} — {r.message}</li>)}</ul>
          {!result.applied && <p className="mt-2 text-xs">Fix any row with a problem in the sheet and check again, or press Import to keep the rows that pass.</p>}
        </div>
      )}
    </div>
  );
}
