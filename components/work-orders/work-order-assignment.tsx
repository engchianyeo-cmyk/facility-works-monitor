"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AssignmentType } from "@/lib/work-orders/types";
import WhatsAppTell from "@/components/work-orders/whatsapp-tell";

type Assignee = { id: string; name: string; detail?: string | null };

export default function WorkOrderAssignment({
  workOrderId,
  technicians,
  vendors,
  teams,
  recommendedIds = [],
  currentTechnicianId = null,
  reference = "",
  title = "",
}: {
  workOrderId: string;
  technicians: Assignee[];
  vendors: Assignee[];
  teams: Assignee[];
  recommendedIds?: string[];
  currentTechnicianId?: string | null;
  reference?: string;
  title?: string;
}) {
  const router = useRouter();
  const [type, setType] = useState<AssignmentType>("technician");
  const [id, setId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  // UAT 1 Dec 2026 (owner): the Technicians on duty now are recommended (one tap), listed first and marked.
  const recommended = technicians.filter((t) => recommendedIds.includes(t.id) && t.id !== currentTechnicianId);
  const options = type === "technician"
    ? technicians.slice().sort((a, b) => Number(recommendedIds.includes(b.id)) - Number(recommendedIds.includes(a.id)))
    : type === "vendor" ? vendors : teams;

  async function submit(event: React.FormEvent) {
    event.preventDefault(); await assign(type, id);
  }

  async function assign(kind: AssignmentType, chosen: string) {
    if (!chosen) return;
    setSaving(true); setError(null); setMessage(null);
    try {
      const response = await fetch(`/api/work-orders/${workOrderId}/assign`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assignment_type: kind, assignee_id: chosen }) });
      const result = await response.json();
      if (!response.ok) { setError(result.message ?? result.error ?? "Assignment failed."); return; }
      setTold(kind === "technician" ? technicians.find((t) => t.id === chosen)?.name ?? null : null);
      setMessage(kind === "technician"
        ? "Technician assigned. They have been told (notice and email) to carry out this Work Order."
        : `${kind[0].toUpperCase() + kind.slice(1)} assigned.`);
      router.refresh();
    } catch { setError("Unable to reach the assignment service."); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {recommended.length > 0 && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3" data-testid="recommended-technician">
          <p className="text-sm font-bold text-emerald-900">Recommended: on duty now</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recommended.map((t) => (
              <button key={t.id} type="button" disabled={saving} onClick={() => void assign("technician", t.id)}
                className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">Assign {t.name}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-emerald-900">Or choose another below.</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <select value={type} onChange={(event) => { setType(event.target.value as AssignmentType); setId(""); }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="technician">Technician</option><option value="vendor">Vendor</option><option value="team">Team</option></select>
        <select required value={id} onChange={(event) => setId(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="">Select active {type}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.name}{type === "technician" && recommendedIds.includes(option.id) ? " · on duty now" : ""}{option.detail ? ` — ${option.detail}` : ""}</option>)}</select>
      </div>
      {options.length === 0 && <p className="text-sm text-amber-700">No active {type} records are available.</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {message && <p className="text-sm text-emerald-700" role="status">{message}</p>}
      {message && told && <WhatsAppTell name={told} reference={reference} title={title} />}
      <button disabled={saving || !id} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Assigning…" : "Assign work order"}</button>
    </form>
  );
}
