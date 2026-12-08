import { NextRequest, NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * F2-77 (owner, 8 Dec 2026): an Approver, Supervisor, Facility Manager or Administrator who is blocked presses
 * "Tell him to do his part now"; the database names the person who must act next and sends that person a notice.
 * The rules live in public.nudge_work_order_blocker, so they cannot be bypassed from the page.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ ok: false, message: "Please sign in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ ok: false, message: "Work order not found." }, { status: 404 });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("nudge_work_order_blocker", { p_work_order_id: id });
  if (error) return NextResponse.json({ ok: false, message: "The reminder could not be sent." }, { status: 500 });
  const result = (data ?? {}) as { ok?: boolean; code?: string; message?: string; person?: string | null; already?: boolean };
  if (!result.ok) {
    return NextResponse.json({ ok: false, code: result.code, message: result.message ?? "The reminder could not be sent." },
      { status: result.code === "ACCESS_DENIED" ? 403 : result.code === "NOT_FOUND" ? 404 : 400 });
  }
  return NextResponse.json(result);
}
