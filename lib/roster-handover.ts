import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * M43 (owner, 30 Nov 2026), F2-69 (owner, 8 Dec 2026): at the shift change, jobs not yet started with someone no
 * longer on duty go to the incoming duty Technician. A job that has started stays with its Lead Technician until he
 * finishes it or hands it over with a note. There is no timer: this runs whenever the facility's staff open FMWorks
 * (Home, the Duty roster, a Work Order); the database does it once per shift and refuses anyone not on the facility's staff.
 */
export async function runShiftHandover(supabase: Supabase): Promise<void> {
  try {
    const { data } = await supabase.from("facility_rosters").select("facility_id");
    await Promise.all(((data ?? []) as Array<{ facility_id: string }>).map((row) => supabase.rpc("roster_auto_handover", { p_facility_id: row.facility_id })));
  } catch { /* a page never fails because of the handover check */ }
}
