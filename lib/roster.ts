import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** M41 (owner D-78, D-79): who is on duty now and next, from the facility's duty roster. */
export type RosterSource = "automatic" | "by_hand" | "unassigned";
export type OnDuty = {
  shift: "day" | "night"; shift_date: string; starts_at: string; ends_at: string; crew: string | null;
  source: RosterSource; mode: "automatic" | "manual";
  supervisor: { id: string | null; name: string | null };
  technicians: Array<{ id: string; name: string }>;
  next: { shift: string; starts_at: string; crew: string | null; supervisor: string | null; technicians: string[] | null };
};
export type RosterShift = { shift_date: string; kind: "day" | "night"; crew_code: string | null; supervisor_id: string | null; supervisor_name: string | null; technician_ids: string[]; technician_names: string[]; source: RosterSource };

export async function onDuty(supabase: Supabase, facilityId: string): Promise<OnDuty | null> {
  const { data, error } = await supabase.rpc("roster_on_duty", { p_facility_id: facilityId });
  return error ? null : (data as OnDuty | null);
}

export async function rosterPeriod(supabase: Supabase, facilityId: string, from: string, days: number): Promise<RosterShift[]> {
  const { data, error } = await supabase.rpc("roster_period", { p_facility_id: facilityId, p_from: from, p_days: days });
  return error ? [] : ((data ?? []) as RosterShift[]);
}

/** "Mon 30 Nov" in Singapore. */
export function dayLabel(date: string): string {
  return new Date(`${date}T12:00:00+08:00`).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Singapore" });
}
export function timeLabel(at: string): string {
  return new Date(at).toLocaleTimeString("en-SG", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Singapore" });
}
/** Today in Singapore as YYYY-MM-DD. */
export function singaporeToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00+08:00`); d.setUTCDate(d.getUTCDate() + days);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}
/** The Monday of the week holding a date. */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00+08:00`); const dow = (d.getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}
