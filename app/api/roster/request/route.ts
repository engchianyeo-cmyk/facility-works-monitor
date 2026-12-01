import { rosterRpc } from "@/lib/roster-rpc";

/**
 * M43 (owner, 30 Nov 2026): leave and swap requests on the Duty roster — ask, the colleague agrees or declines, the
 * Facility Manager (or a Supervisor for a Technician) approves or rejects, the person who asked may withdraw.
 */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const text = (value: unknown) => (value == null || value === "" ? null : String(value));
  switch (b.action) {
    case "ask":
      return rosterRpc("request_shift_change", { p_facility_id: text(b.facility_id), p_date: text(b.date), p_kind: String(b.kind ?? ""), p_type: String(b.type ?? ""),
        p_partner_id: text(b.partner_id), p_note: String(b.note ?? "") }, "The request could not be sent.");
    case "answer":
      return rosterRpc("respond_shift_change", { p_request_id: text(b.request_id), p_agree: b.agree === true, p_note: text(b.note) }, "The answer could not be saved.");
    case "decide":
      return rosterRpc("decide_shift_change", { p_request_id: text(b.request_id), p_approve: b.approve === true, p_reason: text(b.reason) }, "The decision could not be saved.");
    case "withdraw":
      return rosterRpc("withdraw_shift_change", { p_request_id: text(b.request_id) }, "The request could not be withdrawn.");
    default:
      return Response.json({ error: "Unknown action." }, { status: 400 });
  }
}
