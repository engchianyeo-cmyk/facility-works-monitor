import { list, rosterRpc, text } from "@/lib/roster-rpc";

/** M41 (owner, 29 Nov 2026): assign one shift by hand, or clear it (no one chosen). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return rosterRpc("assign_roster_shift", {
    p_facility_id: String(b.facility_id ?? ""), p_date: text(b.date), p_kind: String(b.kind ?? ""),
    p_supervisor_id: text(b.supervisor_id), p_technicians: list(b.technicians), p_reason: String(b.reason ?? ""),
  }, "The shift could not be saved.");
}
