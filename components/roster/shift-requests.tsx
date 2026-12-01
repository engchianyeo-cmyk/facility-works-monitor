"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string };
export type ShiftRequest = {
  id: string; shift_date: string; kind: "day" | "night"; request_type: "leave" | "swap"; requester_id: string; requester_role: string; partner_id: string | null;
  note: string; status: string; back_to_back: boolean; partner_note: string | null; decision_reason: string | null; decided_by: string | null; created_at: string;
};

async function send(body: Record<string, unknown>): Promise<string | null> {
  const response = await fetch("/api/roster/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  return response.ok ? null : data.error ?? "Not saved.";
}

const STATUS: Record<string, string> = { awaiting_partner: "waiting for the colleague", awaiting_approval: "waiting for approval", approved: "approved", rejected: "rejected", declined: "declined by the colleague", withdrawn: "withdrawn" };

/** M43 (owner, 30 Nov 2026): ask to change one of your own shifts — leave, or a swap with a named colleague. */
export function RequestChange({ facilityId, date, kind, label, colleagues }: { facilityId: string; date: string; kind: "day" | "night"; label: string; colleagues: Person[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"leave" | "swap">("leave");
  const [partner, setPartner] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function ask() {
    setBusy(true); setError("");
    const failed = await send({ action: "ask", facility_id: facilityId, date, kind, type, partner_id: partner || null, note });
    setBusy(false);
    if (failed) { setError(failed); return; }
    setOpen(false); setNote(""); router.refresh();
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-1 min-h-9 rounded border border-blue-300 px-2 text-xs font-bold text-blue-800 print:hidden">Request a change</button>;
  const field = "mt-1 block min-h-11 w-full rounded border p-1 text-sm";
  return (
    <div className="mt-2 space-y-2 rounded-lg border-2 border-blue-300 bg-blue-50 p-2 print:hidden" role="group" aria-label={`Request a change to ${label}`}>
      <p className="text-xs font-black">{label}</p>
      <fieldset className="flex gap-3 text-sm"><legend className="sr-only">Type</legend>
        <label className="flex items-center gap-1"><input type="radio" checked={type === "leave"} onChange={() => setType("leave")} /> Leave</label>
        <label className="flex items-center gap-1"><input type="radio" checked={type === "swap"} onChange={() => setType("swap")} /> Swap (a colleague takes it)</label>
      </fieldset>
      <label className="block text-xs font-bold">{type === "swap" ? "Colleague who takes the shift *" : "Suggested replacement (optional; they must agree)"}
        <select value={partner} onChange={(e) => setPartner(e.target.value)} className={field}><option value="">{type === "swap" ? "Choose…" : "None"}</option>{colleagues.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>
      <label className="block text-xs font-bold">Reason *<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. medical appointment" className={field} /></label>
      <p className="text-xs text-slate-600">At least 24 hours before the shift. A named colleague must agree; then the Facility Manager (or a Supervisor, for a Technician) approves. Until then your shift stays as it is.</p>
      {error && <p role="alert" className="rounded bg-red-50 p-1 text-xs text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy || note.trim().length < 3 || (type === "swap" && !partner)} onClick={() => void ask()} className="min-h-9 rounded bg-blue-700 px-3 text-xs font-black text-white disabled:opacity-50">{busy ? "Sending…" : "Send request"}</button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-9 rounded px-3 text-xs font-bold text-slate-600">Cancel</button>
      </div>
    </div>
  );
}

/** M43: the requests on this facility's roster — yours, those waiting for you to agree, and those waiting for your decision. */
export function RequestsPanel({ requests, names, me, canApproveSupervisorRequests, canApproveTechnicianRequests }: {
  requests: ShiftRequest[]; names: Record<string, string>; me: string; canApproveSupervisorRequests: boolean; canApproveTechnicianRequests: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [reason, setReason] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});
  async function act(id: string, body: Record<string, unknown>) {
    setBusy(id); setError((e) => ({ ...e, [id]: "" }));
    const failed = await send({ request_id: id, ...body });
    setBusy("");
    if (failed) { setError((e) => ({ ...e, [id]: failed })); return; }
    router.refresh();
  }
  if (requests.length === 0) return <p className="text-sm text-slate-600">No requests yet. To ask for leave or a swap, press Request a change under one of your own shifts.</p>;
  const name = (id: string | null) => (id ? (id === me ? "You" : names[id] ?? "A colleague") : "");
  return (
    <ul className="space-y-2">
      {requests.map((r) => {
        const label = `${new Date(`${r.shift_date}T12:00:00+08:00`).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Singapore" })} ${r.kind} shift`;
        const involved = r.requester_id === me || r.partner_id === me;
        const approver = !involved && (r.requester_role === "technician" ? canApproveTechnicianRequests : canApproveSupervisorRequests);
        return (
          <li key={r.id} className={`rounded-lg border p-3 text-sm ${r.status.startsWith("awaiting") ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
            <p><span className="font-bold">{label}</span> · {name(r.requester_id)} {r.request_type === "swap" ? `swaps with ${name(r.partner_id)}` : `asks for leave${r.partner_id ? `, ${name(r.partner_id)} to cover` : ""}`} — “{r.note}” · <span className="font-semibold">{STATUS[r.status] ?? r.status}</span></p>
            {r.back_to_back && <p className="text-xs font-bold text-red-800">Warning: {name(r.partner_id)} would work two shifts back to back.</p>}
            {r.partner_note && <p className="text-xs text-slate-600">{name(r.partner_id)}: {r.partner_note}</p>}
            {r.decision_reason && <p className="text-xs text-slate-600">Reason: {r.decision_reason}</p>}
            {error[r.id] && <p role="alert" className="text-xs font-semibold text-red-800">{error[r.id]}</p>}
            <div className="mt-2 flex flex-wrap gap-2 print:hidden">
              {r.status === "awaiting_partner" && r.partner_id === me && <>
                <button type="button" disabled={busy === r.id} onClick={() => void act(r.id, { action: "answer", agree: true })} className="min-h-9 rounded bg-emerald-700 px-3 text-xs font-black text-white">I agree</button>
                <button type="button" disabled={busy === r.id} onClick={() => void act(r.id, { action: "answer", agree: false })} className="min-h-9 rounded border border-red-600 px-3 text-xs font-black text-red-800">Decline</button>
              </>}
              {r.status === "awaiting_approval" && approver && <>
                <button type="button" disabled={busy === r.id} onClick={() => void act(r.id, { action: "decide", approve: true })} className="min-h-9 rounded bg-emerald-700 px-3 text-xs font-black text-white">Approve</button>
                <input value={reason[r.id] ?? ""} onChange={(e) => setReason((x) => ({ ...x, [r.id]: e.target.value }))} placeholder="Reason to reject" className="min-h-9 rounded border px-2 text-xs" />
                <button type="button" disabled={busy === r.id || (reason[r.id] ?? "").trim().length < 3} onClick={() => void act(r.id, { action: "decide", approve: false, reason: reason[r.id] })} className="min-h-9 rounded border border-red-600 px-3 text-xs font-black text-red-800 disabled:opacity-50">Reject</button>
              </>}
              {r.status.startsWith("awaiting") && r.requester_id === me && <button type="button" disabled={busy === r.id} onClick={() => void act(r.id, { action: "withdraw" })} className="min-h-9 rounded border px-3 text-xs font-bold">Withdraw</button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
