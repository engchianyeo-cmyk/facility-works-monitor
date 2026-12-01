"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import WhatsAppTell from "@/components/work-orders/whatsapp-tell";

type Technician = { id: string; name: string; detail?: string | null };

/**
 * Choose Lead Technician (does and records the work) while a Work Order is Draft or Awaiting Approval, or, with
 * which="second" (D-49, 10 Nov 2026), name Checking Technician, the independent checker.
 * UAT 1 Dec 2026 (owner): the Technicians on duty now are recommended first (one tap to assign); any other active
 * Technician of the facility may still be chosen. The assigned Technician is told to carry out the Work Order.
 */
export default function TechnicianPicker({ workOrderId, technicians, currentId, which = "first", excludeIds = [], recommendedIds = [], reference = "", title = "" }: {
  workOrderId: string; technicians: Technician[]; currentId: string | null; which?: "first" | "second"; excludeIds?: Array<string | null | undefined>;
  recommendedIds?: string[]; reference?: string; title?: string;
}) {
  const router = useRouter();
  const recommended = technicians.filter((technician) => recommendedIds.includes(technician.id) && !excludeIds.includes(technician.id) && technician.id !== currentId);
  const [id, setId] = useState(currentId ?? recommended[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const second = which === "second";
  const choices = technicians.filter((technician) => !excludeIds.includes(technician.id))
    .sort((a, b) => Number(recommendedIds.includes(b.id)) - Number(recommendedIds.includes(a.id)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await assign(id);
  }

  async function assign(chosen: string) {
    if (!chosen) return;
    setId(chosen);
    setSaving(true); setError(null); setMessage(null);
    try {
      const response = await fetch(`/api/work-orders/${workOrderId}/${second ? "second-technician" : "technician"}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ technician_id: chosen }),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.message ?? (second ? "Checking Technician could not be named." : "The Technician could not be assigned.")); return; }
      setMessage(second ? "Checking Technician named. They have been notified to work with Lead Technician." : "Technician assigned. They have been told (notice and email) to carry out this Work Order.");
      router.refresh();
    } catch { setError("Unable to reach the Work Order service."); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {recommended.length > 0 && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3" data-testid="recommended-technician">
          <p className="text-sm font-bold text-emerald-900">Recommended: on duty now</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recommended.map((technician) => (
              <button key={technician.id} type="button" disabled={saving} onClick={() => void assign(technician.id)}
                className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                {second ? "Name" : "Assign"} {technician.name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-emerald-900">Or choose another Technician below.</p>
        </div>
      )}
      <label className="block text-sm font-bold text-violet-950">{second ? "Checking Technician (independent checker: checks and endorses the work)" : "Lead Technician (does and records the work)"}
        <select required value={id} onChange={(event) => setId(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
          <option value="">{second ? "Select another active Technician at this facility" : "Select an active Technician at this facility"}</option>
          {choices.map((technician) => <option key={technician.id} value={technician.id}>{technician.name}{recommendedIds.includes(technician.id) ? " · on duty now" : ""}{technician.detail ? ` · ${technician.detail}` : ""}</option>)}
        </select>
      </label>
      {choices.length === 0 && <p className="text-sm text-amber-700">No other active Technicians are available.</p>}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {message && <p className="text-sm text-emerald-700" role="status">{message}</p>}
      {message && !second && technicians.find((t) => t.id === id) && <WhatsAppTell name={technicians.find((t) => t.id === id)!.name} reference={reference} title={title} />}
      <button disabled={saving || !id || id === currentId} className="min-h-11 rounded-lg bg-violet-700 px-4 text-sm font-bold text-white disabled:opacity-50">
        {saving ? (second ? "Naming…" : "Assigning…") : second ? (currentId ? "Change Checking Technician" : "Name Checking Technician") : "Assign Technician"}
      </button>
    </form>
  );
}
