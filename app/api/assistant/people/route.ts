import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { facilityScope } from "@/lib/facility-scope-server";
import { facilitiesNamed, peopleIntent, rosterReadiness, ROLE_ORDER, ROLE_TITLES } from "@/lib/help/people";
import { onDuty } from "@/lib/roster";

type Member = { profile_id: string; facility_id: string; membership_role: string; display_name: string | null; trade_discipline: string | null; contact_number: string | null };
type RosterRow = { facility_id: string | null; profile_display_name: string | null; team_name: string | null; escalation_order: number; active: boolean; active_from: string | null; active_to: string | null };

/**
 * Ollie (owner, 23 Nov 2026): who works at a facility, and who is on call — read as the signed-in person, so each
 * person sees only their own facilities (the Super-Administrator sees all). Name, role, trade and work phone only.
 */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ intent: null, facilities: [] }, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 300);
  const intent = peopleIntent(query);
  if (!intent) return NextResponse.json({ intent: null, facilities: [] });
  try {
    const supabase = await createClient();
    const scope = await facilityScope(supabase, identity);
    const chosen = facilitiesNamed(query, scope.facilities);
    const [{ data: members }, roster] = await Promise.all([
      supabase.rpc("visible_facility_memberships"),
      intent.onCall ? supabase.rpc("get_emergency_roster") : Promise.resolve({ data: [] as RosterRow[], error: null }),
    ]);
    const now = Date.now();
    // M41: who is on duty now comes from the duty roster; the roster mode for the readiness check.
    const [duties, { data: rosterRows }] = await Promise.all([
      intent.onCall ? Promise.all(chosen.map((facility) => onDuty(supabase, facility.id))) : Promise.resolve(chosen.map(() => null)),
      intent.rosterHelp ? supabase.from("facility_rosters").select("facility_id, mode") : Promise.resolve({ data: [] as Array<{ facility_id: string; mode: string }> }),
    ]);
    const facilities = chosen.map((facility, index) => {
      const people = ((members ?? []) as Member[])
        .filter((m) => m.facility_id === facility.id && (intent.roles.length === 0 ? !intent.rosterHelp : intent.roles.includes(m.membership_role)))
        .sort((a, b) => ROLE_ORDER.indexOf(a.membership_role) - ROLE_ORDER.indexOf(b.membership_role) || String(a.display_name).localeCompare(String(b.display_name)))
        .map((m) => ({ name: m.display_name ?? "Unnamed", role: ROLE_TITLES[m.membership_role] ?? m.membership_role, trade: m.trade_discipline, phone: m.contact_number }));
      const onCall = ((roster.data ?? []) as RosterRow[])
        .filter((r) => r.facility_id === facility.id && r.active && !(r.active_from && Date.parse(r.active_from) > now) && !(r.active_to && Date.parse(r.active_to) <= now))
        .sort((a, b) => a.escalation_order - b.escalation_order)
        .map((r) => ({ name: r.profile_display_name ?? r.team_name ?? "On-call entry", order: r.escalation_order }));
      const duty = duties[index];
      const all = ((members ?? []) as Member[]).filter((m) => m.facility_id === facility.id);
      const mode = (((rosterRows ?? []) as Array<{ facility_id: string; mode: string }>).find((r) => r.facility_id === facility.id)?.mode ?? null) as "automatic" | "manual" | null;
      return {
        name: facility.name, people, onCall,
        onDuty: duty ? { shift: duty.shift, technicians: duty.technicians.map((t) => t.name), supervisor: duty.supervisor.name, byHand: duty.source === "by_hand",
          next: { technicians: duty.next?.technicians ?? [], supervisor: duty.next?.supervisor ?? null } } : null,
        readiness: intent.rosterHelp ? rosterReadiness(all.filter((m) => m.membership_role === "supervisor").length, all.filter((m) => m.membership_role === "technician").length, mode) : null,
      };
    });
    // The Super-Administrator oversees every facility and is not on any one facility's staff list; name them when
    // the question asks about people generally or about the administrator (owner, 29 Nov 2026).
    let superAdministrators: Array<{ name: string; phone: string | null }> = [];
    if ((intent.roles.length === 0 && !intent.onCall) || intent.roles.includes("administrator")) {
      const { data: admins } = isAdminConfigured()
        ? await createAdminClient().from("profiles").select("display_name,contact_number").eq("role", "administrator").eq("is_active", true).is("deleted_at", null)
        : { data: [] };
      superAdministrators = ((admins ?? []) as Array<{ display_name: string | null; contact_number: string | null }>).map((a) => ({ name: a.display_name ?? "Super-Administrator", phone: a.contact_number }));
    }
    return NextResponse.json({ intent, facilities: intent.roles.length === 1 && intent.roles[0] === "administrator" ? [] : facilities, superAdministrators });
  } catch {
    return NextResponse.json({ intent, facilities: [] });
  }
}
