"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** M45 (owner, Release 3): the "Hide area" button (or Show again), with a reason. Nothing is deleted; the change is logged. */
export default function AreaToggle({ areaId, active, name }: { areaId: string; active: boolean; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true); setError("");
    const response = await fetch(`/api/facility-areas/${areaId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: !active, reason }) });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(data.error ?? "Not saved."); return; }
    setOpen(false); setReason(""); router.refresh();
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`min-h-9 rounded-lg border px-3 text-xs font-bold ${active ? "border-slate-300 text-slate-700" : "border-emerald-600 text-emerald-800"}`} data-testid="area-toggle">{active ? "Hide area" : "Show again"}</button>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={active ? `Why hide ${name}?` : "Why show it again?"} className="min-h-9 w-56 rounded-lg border border-slate-300 px-2 text-xs" />
      <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void save()} className="min-h-9 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white disabled:opacity-40">{active ? "Hide" : "Show"}</button>
      <button type="button" onClick={() => { setOpen(false); setError(""); }} className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-bold">Cancel</button>
      {error && <span className="text-xs font-bold text-red-700" role="alert">{error}</span>}
    </span>
  );
}
