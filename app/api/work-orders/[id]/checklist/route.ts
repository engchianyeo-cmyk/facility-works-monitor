import { rosterRpc } from "@/lib/roster-rpc";

/** M44 (owner, 1 Dec 2026): record one job checklist item (OK / Not OK, reading, note) on a planned maintenance Work Order. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reading = b.reading === null || b.reading === undefined || b.reading === "" ? null : Number(b.reading);
  if (reading !== null && !Number.isFinite(reading)) return Response.json({ error: "Enter the reading as a number." }, { status: 400 });
  return rosterRpc("record_checklist_item", {
    p_work_order_id: id, p_item_id: String(b.item_id ?? ""), p_ok: typeof b.ok === "boolean" ? b.ok : null, p_reading: reading, p_note: b.note ? String(b.note) : null,
  }, "The checklist item could not be saved.");
}
