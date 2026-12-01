import { rosterRpc } from "@/lib/roster-rpc";

/** M45 (owner, Release 3): hide a room from the Area / room lists, or show it again, with a reason (logged; never deleted). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return rosterRpc("set_facility_area_active", { p_area_id: id, p_active: b.active === true, p_reason: String(b.reason ?? "") }, "The room could not be changed.");
}
