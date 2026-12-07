"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AssignmentType } from "@/lib/work-orders/types";
import WhatsAppTell from "@/components/work-orders/whatsapp-tell";

type Assignee = { id: string; name: string; detail?: string | null };
/** On hold (owner, 4 Dec 2026). F2-63: the Technician picker follows the same switch. */
export const WHATSAPP_ON_ASSIGN = false;

export default function WorkOrderAssignment({
  workOrderId,
  technicians,
  vendors,
  teams,
  recommendedIds = [],
  currentTechnicianId = null,
  reference = "",
  title = "",
  current = null,
  partnerOf = {},
  contacts = {},
}: {
  workOrderId: string;
  technicians: Assignee[];
  vendors: Assignee[];
  teams: Assignee[];
  recommendedIds?: string[];
  currentTechnicianId?: string | null;
  reference?: string;
  title?: string;
  /** Owner, 4 Dec 2026: "make the assignment more specific" — who leads and who checks, by name. */
  current?: { lead: string | null; leadNote?: string | null; checker: string | null; contractor?: string | null } | null;
  /** The Duty roster partner of each Technician on duty now (becomes the Checking Technician). */
  partnerOf?: Record<string, string>;
  /** Work mobiles of the facility's Technicians, so WhatsApp opens straight with the one assigned. */
  contacts?: Record<string, string | null>;
}) {
  const router = useRouter();
  const [type, setType] = useState<AssignmentType>("technician");
  const [id, setId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const [toldId, setToldId] = useState<string | null>(null);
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
      setToldId(kind === "technician" ? chosen : null);
      const lead = technicians.find((t) => t.id === chosen)?.name ?? "The Technician";
      setMessage(kind === "technician"
        ? `${lead} is now the Lead Technician (does the work). ${partnerOf[chosen] ? `${partnerOf[chosen]}, his Duty roster partner, becomes the Checking Technician (checks and endorses)` : "His Duty roster partner becomes the Checking Technician (checks and endorses)"}. Both are told (notice and email); change the Checking Technician below if needed.`
        : `${kind === "vendor" ? "Contractor" : "Team"} assigned.`);
      router.refresh();
    } catch { setError("Unable to reach the assignment service."); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {current && <div className="rounded-lg border border-violet-300 bg-white p-3 text-sm" data-testid="assigned-now">
        <p className="text-xs font-bold uppercase tracking-wide text-violet-800">Assigned now</p>
        {current.contractor
          ? <p className="mt-1"><span className="font-bold">Contractor / team:</span> {current.contractor}</p>
          : <>
            <p className="mt-1"><span className="font-bold">Lead Technician (does the work):</span> {current.lead ?? "not assigned yet"}{current.leadNote ? <span className="ml-1 text-slate-600">({current.leadNote})</span> : null}</p>
            <p className="mt-1"><span className="font-bold">Checking Technician (checks and endorses):</span> {current.checker ?? "not named yet"}{" "}
              <a href="#technician-2" className="font-semibold text-blue-800 underline">{current.checker ? "Change" : "Name one"}</a></p>
          </>}
      </div>}
      {recommended.length > 0 && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3" data-testid="recommended-technician">
          <p className="text-sm font-bold text-emerald-900">Recommended: on duty now</p>
          <p className="text-xs text-emerald-900">The one you assign becomes the Lead Technician; his Duty roster partner becomes the Checking Technician.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recommended.map((t) => (
              <button key={t.id} type="button" disabled={saving} onClick={() => void assign("technician", t.id)}
                className="min-h-11 rounded-lg bg-emerald-700 px-4 text-left text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">Assign {t.name} as Lead Technician{partnerOf[t.id] ? <span className="block text-xs font-normal">Checking Technician: {partnerOf[t.id]}</span> : null}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-emerald-900">Or choose another below.</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <select aria-label="Who does the work" value={type} onChange={(event) => { setType(event.target.value as AssignmentType); setId(""); }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="technician">Lead Technician (in-house)</option><option value="vendor">Contractor</option><option value="team">Team</option></select>
        <select required value={id} onChange={(event) => setId(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="">{type === "technician" ? "Choose the Lead Technician" : type === "vendor" ? "Choose the contractor" : "Choose the team"}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.name}{type === "technician" && recommendedIds.includes(option.id) ? " · on duty now" : ""}{option.detail ? ` — ${option.detail}` : ""}</option>)}</select>
      </div>
      {options.length === 0 && <p className="text-sm text-amber-700">No active {type} records are available.</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      {message && <p className="text-sm text-emerald-700" role="status">{message}</p>}
      {/* Owner, 4 Dec 2026: "hold the whatsapp feature for now" — the notice and email name the Lead and Checking Technician instead. */}
      {WHATSAPP_ON_ASSIGN && message && told && <WhatsAppTell name={told} reference={reference} title={title} contact={toldId ? contacts[toldId] ?? null : null} />}
      <button disabled={saving || !id} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Assigning…" : type === "technician" ? "Assign as Lead Technician" : "Assign work order"}</button>
    </form>
  );
}
