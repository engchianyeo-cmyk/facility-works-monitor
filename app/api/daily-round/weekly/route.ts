import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** M42: record one weekly task on this week's checks (OK / Not OK with what is wrong). The database decides who may. */
export async function POST(request: Request) {
  if (!(await getCurrentIdentity())) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { data, error } = await (await createClient()).rpc("record_weekly_check", { p_record_id: b.record_id, p_occurrence_id: b.occurrence_id, p_ok: b.ok, p_note: b.note ?? null });
  const r = data as { ok?: boolean; message?: string; fault?: boolean } | null;
  if (error) return NextResponse.json({ error: "Not saved right now. Please try again." }, { status: 503 });
  if (!r?.ok) return NextResponse.json({ error: r?.message ?? "The task could not be saved." }, { status: 409 });
  return NextResponse.json({ ok: true, fault: Boolean(r.fault) });
}
