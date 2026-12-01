import { rosterRpc } from "@/lib/roster-rpc";

/** M43 (owner, 30 Nov 2026): hand a job over at the end of a shift (with a note), or accept a job handed to you. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.action === "accept") return rosterRpc("accept_work_order_handover", { p_handover_id: String(b.handover_id ?? "") }, "The handover could not be accepted.");
  return rosterRpc("handover_work_order", { p_work_order_id: id, p_to: b.to ? String(b.to) : null, p_note: String(b.note ?? "") }, "The job could not be handed over.");
}
