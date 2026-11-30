import { list, rosterRpc, text } from "@/lib/roster-rpc";

/** M41: set up or change a facility's crews for the Automatic roster. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return rosterRpc("set_facility_roster", {
    p_facility_id: String(b.facility_id ?? ""), p_start: text(b.start),
    p_supervisors: list(b.supervisors), p_technicians: list(b.technicians), p_reason: String(b.reason ?? ""),
  }, "The roster could not be saved.");
}
