import { rosterRpc } from "@/lib/roster-rpc";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** M44 (owner, 1 Dec 2026): add or change an item of a planned maintenance task's job checklist. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const min = num(b.min), max = num(b.max), position = num(b.position);
  if ([min, max, position].some((v) => v !== null && !Number.isFinite(v))) return Response.json({ error: "Normal range and order must be numbers." }, { status: 400 });
  return rosterRpc("save_checklist_item", {
    p_requirement_id: id, p_item_id: b.item_id ? String(b.item_id) : null, p_section: b.section ? String(b.section) : null,
    p_label: String(b.label ?? ""), p_unit: b.unit ? String(b.unit) : null, p_min: min, p_max: max, p_guide: b.guide ? String(b.guide) : null,
    p_position: position, p_active: typeof b.active === "boolean" ? b.active : true,
  }, "The checklist item could not be saved.");
}
