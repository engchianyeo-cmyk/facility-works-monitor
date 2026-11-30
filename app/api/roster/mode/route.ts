import { rosterRpc } from "@/lib/roster-rpc";

/** M41 (owner, 29 Nov 2026): Automatic (FMWorks makes the roster) or Manual (the Facility Manager assigns each shift). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return rosterRpc("set_roster_mode", { p_facility_id: String(b.facility_id ?? ""), p_mode: String(b.mode ?? ""), p_reason: String(b.reason ?? "") }, "The roster mode could not be changed.");
}
