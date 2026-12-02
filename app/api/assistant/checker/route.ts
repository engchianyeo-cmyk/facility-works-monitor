import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { memberFacilities } from "@/lib/daily-round-data";
import { rosterPeriod, dayLabel } from "@/lib/roster";
import { asksAboutMyChecker, type CheckerAnswer } from "@/lib/help/checker";

type Member = { profile_id: string; display_name: string | null };
type Row = { id: string; work_order_number: string | null; title: string; status: string; assigned_technician_id: string | null; second_technician_id: string | null };
const OPEN = ["draft", "submitted", "approved", "assigned", "in_progress", "completed"];

/** Owner, 2 Dec 2026: Ollie answers "who is my Checking Technician?" from the reader's own Work Orders and the roster. */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  const empty: CheckerAnswer = { asked: false, lead: [], checking: [], partner: null };
  if (!identity) return NextResponse.json(empty, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200);
  if (!asksAboutMyChecker(query)) return NextResponse.json(empty);
  try {
    const supabase = await createClient();
    const me = identity.userId;
    const [{ data: members }, { data: rows }] = await Promise.all([
      supabase.rpc("visible_facility_memberships"),
      supabase.from("work_orders").select("id,work_order_number,title,status,assigned_technician_id,second_technician_id")
        .or(`assigned_technician_id.eq.${me},second_technician_id.eq.${me}`).in("status", OPEN).order("created_at", { ascending: false }).limit(20),
    ]);
    const names = new Map(((members ?? []) as Member[]).map((m) => [m.profile_id, m.display_name ?? "a Technician"]));
    const list = (rows ?? []) as Row[];
    const answer: CheckerAnswer = {
      asked: true,
      lead: list.filter((r) => r.assigned_technician_id === me).slice(0, 8)
        .map((r) => ({ id: r.id, number: r.work_order_number, title: r.title, status: r.status, checker: r.second_technician_id ? names.get(r.second_technician_id) ?? "a Technician" : null })),
      checking: list.filter((r) => r.second_technician_id === me).slice(0, 8)
        .map((r) => ({ id: r.id, number: r.work_order_number, title: r.title, status: r.status, lead: r.assigned_technician_id ? names.get(r.assigned_technician_id) ?? "a Technician" : null })),
      partner: null,
    };
    if (identity.role === "technician") {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
      for (const facility of (await memberFacilities(supabase)).slice(0, 3)) {
        const shift = (await rosterPeriod(supabase, facility.id, today, 8)).find((s) => s.technician_ids.includes(me));
        if (!shift) continue;
        const index = shift.technician_ids.findIndex((id) => id !== me);
        if (index < 0) continue;
        const when = shift.shift_date === today ? `on today's ${shift.kind} shift` : `on your next shift (${dayLabel(shift.shift_date)}, ${shift.kind})`;
        answer.partner = { name: shift.technician_names[index] ?? names.get(shift.technician_ids[index]) ?? "a Technician", when };
        break;
      }
    }
    return NextResponse.json(answer);
  } catch {
    return NextResponse.json({ ...empty, asked: true });
  }
}
