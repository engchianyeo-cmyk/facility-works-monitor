import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { scheduleEmailDispatch } from "@/lib/notifications/schedule-email";

/**
 * M42 (owner, 30 Nov 2026): report a fault found on the Daily round or the weekly checks without leaving the checklist —
 * a Draft Work Order, linked both ways, with the duty Supervisor and Technicians copied. The database decides who may.
 */
export async function POST(request: Request) {
  if (!(await getCurrentIdentity())) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const text = (value: unknown) => (value == null || value === "" ? null : String(value));
  const { data, error } = await (await createClient()).rpc("report_round_fault", {
    p_record_id: text(b.record_id), p_item_id: text(b.item_id), p_occurrence_id: text(b.occurrence_id),
    p_title: String(b.title ?? ""), p_description: String(b.description ?? ""), p_priority: String(b.priority ?? "medium"),
  });
  if (error) return NextResponse.json({ error: "Not saved right now. Please try again." }, { status: 503 });
  const r = data as { ok?: boolean; message?: string; work_order_id?: string; work_order_number?: string } | null;
  if (!r?.ok) return NextResponse.json({ error: r?.message ?? "The fault could not be reported." }, { status: 409 });
  scheduleEmailDispatch();
  return NextResponse.json({ ok: true, work_order_id: r.work_order_id, work_order_number: r.work_order_number });
}
