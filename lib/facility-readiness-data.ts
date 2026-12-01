import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { Readiness } from "@/lib/facility-readiness";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** M45: the readiness counts of one facility (the database checks the person is on its staff). */
export async function loadReadiness(supabase: Supabase, facilityId: string): Promise<Readiness | null> {
  const { data, error } = await supabase.rpc("facility_readiness", { p_facility_id: facilityId });
  const r = data as (Readiness & { ok?: boolean }) | null;
  return error || !r?.ok ? null : r;
}
