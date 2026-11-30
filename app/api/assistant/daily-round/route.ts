import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { facilityScope } from "@/lib/facility-scope-server";
import { facilitiesNamed } from "@/lib/help/people";
import { asksAboutDailyRound } from "@/lib/help/daily-round-answer";
import { roundProgress, type RoundResult } from "@/lib/daily-round";
import { loadChecklist, loadDailyResults, loadRecord } from "@/lib/daily-round-data";
import { singaporeToday } from "@/lib/roster";

/**
 * Ollie (owner, 30 Nov 2026): today's Daily round for each of the reader's facilities — a link straight to it and how
 * many items are recorded, so a round left halfway can be picked up. Read as the signed-in person.
 */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ asked: false, rounds: [] }, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 300);
  if (!asksAboutDailyRound(query)) return NextResponse.json({ asked: false, rounds: [] });
  try {
    const supabase = await createClient();
    const scope = await facilityScope(supabase, identity);
    const chosen = facilitiesNamed(query, scope.facilities);
    const today = singaporeToday();
    const rounds = await Promise.all(chosen.map(async (facility) => {
      const [round, checks] = await Promise.all([loadRecord(supabase, facility.id, "daily", today), loadChecklist(supabase, facility.id)]);
      const results: RoundResult[] = round ? await loadDailyResults(supabase, round.id) : [];
      const progress = roundProgress(checks, results);
      const finished = Boolean(round && round.status !== "open");
      // Faults raised from today's round, with where each Work Order stands (owner, 30 Nov 2026: Ollie coordinates the workflow).
      const faultIds = results.map((r) => r.fault_work_order_id).filter((x): x is string => Boolean(x));
      const { data: faultRows } = faultIds.length ? await supabase.from("work_orders").select("id,work_order_number,title,status").in("id", faultIds) : { data: [] };
      const faults = ((faultRows ?? []) as Array<{ id: string; work_order_number: string | null; title: string; status: string }>)
        .map((w) => ({ id: w.id, number: w.work_order_number, title: w.title, status: w.status }));
      const unreported = results.filter((r) => (!r.ok || r.out_of_range) && !r.fault_work_order_id).length;
      return { facility: facility.name, href: `/daily-round?facility=${facility.id}`, number: round?.number ?? null, faultList: faults, unreported,
        started: Boolean(round), finished, done: progress.done, total: progress.total, faults: progress.faults };
    }));
    return NextResponse.json({ asked: true, rounds });
  } catch {
    return NextResponse.json({ asked: true, rounds: [] });
  }
}
