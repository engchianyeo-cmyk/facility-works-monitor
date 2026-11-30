import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * M41 (owner, 30 Nov 2026): who may change a facility's planned maintenance setting — the Super-Administrator for
 * every facility, a Facility Manager for the facilities he manages (the database checks it again).
 */
export async function pmModeEditable(supabase: Supabase, identity: { userId: string; role: string }): Promise<(facilityId: string) => boolean> {
  if (identity.role === "administrator") return () => true;
  if (identity.role !== "facility_manager") return () => false;
  const { data } = await supabase.rpc("visible_facility_memberships");
  const mine = new Set(((data ?? []) as Array<{ profile_id: string; facility_id: string; membership_role: string }>)
    .filter((m) => m.profile_id === identity.userId && m.membership_role === "facility_manager").map((m) => m.facility_id));
  return (facilityId) => mine.has(facilityId);
}
